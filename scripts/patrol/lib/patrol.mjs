import { promises as fs } from "node:fs";
import {
  buildSourceList,
  parseSourcePayload,
  SOURCE_CONFIG_VERSION,
} from "./adapters.mjs";
import {
  acquireLock,
  assertCacheDirOutsideRepo,
  clearFailureUpdate,
  computeFailureUpdate,
  defaultCacheDir,
  invalidateEntryIfNeeded,
  loadState,
  writeStateAtomic,
} from "./cache.mjs";
import { createFixtureFetcher, fixtureKey, mapLimit, safeFetch } from "./fetch.mjs";
import { validateUrlSyntax } from "./security.mjs";
import {
  canonicalUrl,
  digestValue,
  isValidSlug,
  parseIsoInstant,
  parseStrictDate,
  parseStrictTime,
  sha256,
  slugifyTitle,
  stableStringify,
  toIso,
  truncateEvidence,
} from "./util.mjs";

export const REPORT_SCHEMA_VERSION = 1;
export const PHASE_KEYS = ["registration", "prelim", "regional", "final", "contest", "workshop"];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export class PatrolInputError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = "PatrolInputError";
    this.code = "invalid_input";
    this.details = details;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value, max = 500) {
  if (typeof value !== "string") return null;
  let cleaned = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code === 0x7f || (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d)) continue;
    cleaned += char;
  }
  const trimmed = cleaned.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function validateInputUrl(raw, field, errors) {
  const check = validateUrlSyntax(raw, { allowHttp: true });
  if (!check.ok) {
    errors.push({ field, error: check.error });
    return null;
  }
  return canonicalUrl(raw);
}

export function sanitizeInput(raw) {
  const errors = [];
  let records;
  if (Array.isArray(raw)) {
    records = raw;
  } else if (isPlainObject(raw) && Array.isArray(raw.contests)) {
    records = raw.contests;
  } else if (isPlainObject(raw) && ("slug" in raw || "name_zh" in raw || "season" in raw)) {
    records = [raw];
  } else {
    throw new PatrolInputError("Input must be a JSON array, { contests: [...] }, or one contest object", [
      { field: "$", error: "unsupported_shape" },
    ]);
  }
  if (records.length === 0) {
    throw new PatrolInputError("Input contains no contest records", [{ field: "$", error: "empty_input" }]);
  }
  if (records.length > 500) {
    throw new PatrolInputError("Input contains too many contest records (max 500)", [
      { field: "$", error: "input_too_large" },
    ]);
  }
  const seenSlugs = new Set();
  const contests = [];
  records.forEach((rawRecord, index) => {
    const prefix = `contests[${index}]`;
    if (!isPlainObject(rawRecord)) {
      errors.push({ field: prefix, error: "not_an_object" });
      return;
    }
    const slug = rawRecord.slug;
    if (!isValidSlug(slug)) {
      errors.push({ field: `${prefix}.slug`, error: "invalid_slug" });
    } else if (seenSlugs.has(slug)) {
      errors.push({ field: `${prefix}.slug`, error: "duplicate_slug" });
    } else {
      seenSlugs.add(slug);
    }
    const nameZh = cleanString(rawRecord.name_zh, 300);
    if (!nameZh) errors.push({ field: `${prefix}.name_zh`, error: "missing_or_invalid_name_zh" });

    let periodic = false;
    if (rawRecord.periodic !== undefined) {
      if (typeof rawRecord.periodic !== "boolean") {
        errors.push({ field: `${prefix}.periodic`, error: "must_be_boolean" });
      } else {
        periodic = rawRecord.periodic;
      }
    }

    let officialUrl = null;
    if (rawRecord.official_url !== undefined && rawRecord.official_url !== null) {
      officialUrl = validateInputUrl(rawRecord.official_url, `${prefix}.official_url`, errors);
    }

    const extraLinks = [];
    if (rawRecord.extra_links !== undefined) {
      if (!Array.isArray(rawRecord.extra_links)) {
        errors.push({ field: `${prefix}.extra_links`, error: "must_be_array" });
      } else if (rawRecord.extra_links.length > 30) {
        errors.push({ field: `${prefix}.extra_links`, error: "too_many_links" });
      } else {
        rawRecord.extra_links.forEach((link, linkIndex) => {
          const href = typeof link === "string" ? link : isPlainObject(link) ? link.href : null;
          const canonical = validateInputUrl(href, `${prefix}.extra_links[${linkIndex}]`, errors);
          if (canonical) extraLinks.push(canonical);
        });
      }
    }

    let prizeUsd = null;
    if (rawRecord.prize_usd !== undefined && rawRecord.prize_usd !== null) {
      if (
        typeof rawRecord.prize_usd !== "number" ||
        !Number.isFinite(rawRecord.prize_usd) ||
        rawRecord.prize_usd < 0
      ) {
        errors.push({ field: `${prefix}.prize_usd`, error: "must_be_non_negative_number" });
      } else {
        prizeUsd = rawRecord.prize_usd;
      }
    }

    const season = [];
    if (rawRecord.season !== undefined) {
      if (!Array.isArray(rawRecord.season)) {
        errors.push({ field: `${prefix}.season`, error: "must_be_array" });
      } else if (rawRecord.season.length > 50) {
        errors.push({ field: `${prefix}.season`, error: "too_many_seasons" });
      } else {
        rawRecord.season.forEach((rawSeason, seasonIndex) => {
          const sp = `${prefix}.season[${seasonIndex}]`;
          if (!isPlainObject(rawSeason)) {
            errors.push({ field: sp, error: "not_an_object" });
            return;
          }
          const phase = rawSeason.phase;
          if (!PHASE_KEYS.includes(phase)) {
            errors.push({ field: `${sp}.phase`, error: "invalid_phase" });
          }
          const start = parseStrictDate(rawSeason.start);
          if (!start) errors.push({ field: `${sp}.start`, error: "invalid_date" });
          const end = parseStrictDate(rawSeason.end);
          if (!end) errors.push({ field: `${sp}.end`, error: "invalid_date" });
          if (start && end && end < start) {
            errors.push({ field: `${sp}.end`, error: "end_before_start" });
          }
          let startTime = null;
          if (rawSeason.start_time !== undefined && rawSeason.start_time !== null) {
            startTime = parseStrictTime(rawSeason.start_time);
            if (!startTime) errors.push({ field: `${sp}.start_time`, error: "invalid_time" });
          }
          let endTime = null;
          if (rawSeason.end_time !== undefined && rawSeason.end_time !== null) {
            endTime = parseStrictTime(rawSeason.end_time);
            if (!endTime) errors.push({ field: `${sp}.end_time`, error: "invalid_time" });
          }
          let eventId = null;
          if (rawSeason.event_id !== undefined && rawSeason.event_id !== null) {
            eventId = cleanString(rawSeason.event_id, 120);
            if (!eventId || !/^[A-Za-z0-9._:-]+$/.test(eventId)) {
              errors.push({ field: `${sp}.event_id`, error: "invalid_event_id" });
              eventId = null;
            }
          }
          let year = null;
          if (rawSeason.year !== undefined && rawSeason.year !== null) {
            if (!Number.isInteger(rawSeason.year) || rawSeason.year < 1990 || rawSeason.year > 2100) {
              errors.push({ field: `${sp}.year`, error: "invalid_year" });
            } else {
              year = rawSeason.year;
            }
          } else if (start) {
            year = Number(start.slice(0, 4));
          }
          const noteZh = rawSeason.note_zh === undefined ? "" : cleanString(rawSeason.note_zh, 500) || "";
          season.push({
            year,
            phase,
            start,
            end,
            start_time: startTime,
            end_time: endTime,
            note_zh: noteZh,
            event_id: eventId,
          });
        });
      }
    }

    if (!errors.some((item) => item.field.startsWith(prefix))) {
      contests.push({
        slug,
        name_zh: nameZh,
        periodic,
        official_url: officialUrl,
        extra_links: extraLinks,
        prize_usd: prizeUsd,
        season,
      });
    }
  });
  if (errors.length > 0) {
    throw new PatrolInputError(
      `Invalid patrol input (${errors.length} issue${errors.length === 1 ? "" : "s"})`,
      errors,
    );
  }
  return contests;
}

function normalizeNow(input) {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) throw new Error("Invalid now date");
    return input.getTime();
  }
  if (typeof input === "string") {
    const parsed = parseIsoInstant(input);
    if (!parsed) throw new Error(`Invalid --now value: ${input}`);
    return parsed.getTime();
  }
  if (typeof input === "number" && Number.isFinite(input)) return input;
  return Date.now();
}

function contestIsUrgentOrPeriodic(contest, nowMs) {
  if (contest.periodic) return true;
  const today = new Date(nowMs + 8 * HOUR_MS).toISOString().slice(0, 10);
  const limit = new Date(nowMs + 8 * HOUR_MS + 7 * DAY_MS).toISOString().slice(0, 10);
  return contest.season.some((item) => item.start && item.end && item.end >= today && item.start <= limit);
}

function sourcePriority(source, contests, nowMs) {
  const officialSlugs = source.kind === "official" ? source.slugs || [source.slug] : [];
  const relevant =
    source.kind === "official"
      ? contests.filter((contest) => officialSlugs.includes(contest.slug))
      : contests;
  const high = relevant.some((contest) => contestIsUrgentOrPeriodic(contest, nowMs));
  return high ? "high" : "normal";
}

function planSources({ sources, contests, state, nowMs, ttlHours, force, maxSources }) {
  const skipped = [];
  const candidates = [];
  const entries = new Map();
  for (const source of sources) {
    const rawEntry = state.sources[source.id] || null;
    const invalidation = invalidateEntryIfNeeded(rawEntry, source);
    const entry = invalidation.entry;
    entries.set(source.id, {
      source,
      entry,
      invalidated: invalidation.invalidated,
      invalidation_reason: invalidation.reason || null,
    });
    const priority = sourcePriority(source, contests, nowMs);
    const ttl = (source.kind === "official" ? ttlHours * 3 : ttlHours) * HOUR_MS;
    if (entry?.stopped_until && Date.parse(entry.stopped_until) > nowMs) {
      skipped.push({
        kind: "source",
        source_id: source.id,
        url: source.url,
        priority,
        reason: entry.last_error?.status ? `stopped_http_${entry.last_error.status}` : "stopped",
        retry_at: entry.stopped_until,
      });
      continue;
    }
    if (!force && entry?.backoff_until && Date.parse(entry.backoff_until) > nowMs) {
      skipped.push({
        kind: "source",
        source_id: source.id,
        url: source.url,
        priority,
        reason: "backoff",
        retry_at: entry.backoff_until,
        failures: entry.failures || 1,
        last_error: entry.last_error || null,
      });
      continue;
    }
    const fetchedMs = entry?.fetchedAt ? Date.parse(entry.fetchedAt) : NaN;
    if (!force && Number.isFinite(fetchedMs) && nowMs - fetchedMs < ttl) {
      skipped.push({
        kind: "source",
        source_id: source.id,
        url: source.url,
        priority,
        reason: "fresh",
        next_due_at: toIso(fetchedMs + ttl),
      });
      continue;
    }
    let reason = "expired";
    if (force) reason = "force";
    else if (!Number.isFinite(fetchedMs)) reason = entry ? "missing_fetched_at" : "first_run";
    candidates.push({ source, entry, priority, reason, invalidated: invalidation.invalidated });
  }
  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
    return a.source.id.localeCompare(b.source.id);
  });
  const due = [];
  candidates.forEach((candidate, index) => {
    if (index < maxSources) {
      due.push(candidate);
    } else {
      skipped.push({
        kind: "source",
        source_id: candidate.source.id,
        url: candidate.source.url,
        priority: candidate.priority,
        reason: "max_sources",
      });
    }
  });
  return { due, skipped, entries };
}

function makeFetchFunction({ fixtureDir, lookup, requestImpl }) {
  if (fixtureDir) {
    const fixtureFetch = createFixtureFetcher(fixtureDir);
    return async function fetchWithFixture(source, opts) {
      const result = await fixtureFetch(source, opts);
      return { ...result, mode: "fixture" };
    };
  }
  return async function fetchWithNetwork(source, opts) {
    const result = await safeFetch(source.url, {
      headers: opts.headers,
      validators: null,
      timeoutMs: opts.timeoutMs,
      maxBytes: opts.maxBytes,
      allowHttp: opts.allowHttp,
      lookup,
      requestImpl,
    });
    return { ...result, mode: "network" };
  };
}

function mergeEventObservations(eventId, items) {
  const sourceIds = [...new Set(items.map((item) => item.source_id))].sort();
  const sourceTimes = [...new Set(items.map((item) => item.source_time).filter(Boolean))].sort();
  const titles = items.map((item) => item.title).filter(Boolean);
  const title = titles.sort((a, b) => b.length - a.length)[0] || null;
  const url = items.map((item) => item.url).find(Boolean) || null;
  const warnings = [...new Set(items.flatMap((item) => item.warnings || []))].sort();
  const fields = {
    name_zh: title,
    official_url: url,
    prize_usd: null,
    season: null,
  };
  const conflicts = [];
  for (const item of items) {
    const f = item.fields || {};
    if (f.official_url && fields.official_url && f.official_url !== fields.official_url) {
      conflicts.push({
        field: "official_url",
        values: [...new Set([fields.official_url, f.official_url])],
      });
    }
    if (f.prize_usd !== null && f.prize_usd !== undefined) {
      if (fields.prize_usd !== null && fields.prize_usd !== f.prize_usd) {
        conflicts.push({
          field: "prize_usd",
          values: [...new Set([fields.prize_usd, f.prize_usd])],
        });
      } else {
        fields.prize_usd = f.prize_usd;
      }
    }
    if (f.season) {
      if (!fields.season) {
        fields.season = { ...f.season };
      } else {
        for (const key of ["phase", "start", "end", "start_time", "end_time"]) {
          const existing = fields.season[key];
          const incoming = f.season[key];
          if (existing !== null && existing !== undefined && incoming !== null && incoming !== undefined && existing !== incoming) {
            conflicts.push({
              field: `season.${key}`,
              values: [...new Set([existing, incoming])],
            });
          } else if ((existing === null || existing === undefined) && incoming !== null && incoming !== undefined) {
            fields.season[key] = incoming;
          }
        }
        if (f.season.date_confidence === "exact") fields.season.date_confidence = "exact";
      }
    }
  }
  return {
    event_id: eventId,
    source_ids: sourceIds,
    source_times: sourceTimes,
    source_time: sourceTimes[sourceTimes.length - 1] || null,
    title,
    url,
    fields,
    warnings,
    evidence: truncateEvidence(
      items
        .map((item) => item.evidence)
        .filter(Boolean)
        .sort((a, b) => b.length - a.length)[0] || "",
      220,
    ),
    conflicts,
    blocked_only: items.every((item) => item.from_blocked_source),
    from_retained_snapshot: items.some((item) => item.from_retained_snapshot),
    raw_items: items,
  };
}

function seasonDateSet(contest) {
  const set = new Set();
  for (const item of contest.season) {
    if (item.start) set.add(item.start);
    if (item.end) set.add(item.end);
  }
  return set;
}

function diffSeason(contest, event) {
  const proposedSeason = event.fields.season;
  if (!proposedSeason) return { diffs: [], targetIndex: null, heuristic: false };
  const diffs = [];
  const byEventId = contest.season
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.event_id && item.event_id === event.event_id);
  let target = byEventId.length > 0 ? byEventId[0] : null;
  let heuristic = false;
  if (!target) {
    const samePhase = contest.season
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.phase === proposedSeason.phase);
    if (samePhase.length === 1) {
      target = samePhase[0];
    } else {
      const sameDates = contest.season
        .map((item, index) => ({ item, index }))
        .filter(
          ({ item }) =>
            (!proposedSeason.start || item.start === proposedSeason.start) &&
            (!proposedSeason.end || item.end === proposedSeason.end),
        );
      if (sameDates.length > 0) {
        target = sameDates[0];
      } else {
        heuristic = true;
      }
    }
  }
  const compareFields = ["start", "end"];
  const timeFields = ["start_time", "end_time"];
  if (target) {
    const season = target.item;
    for (const field of compareFields) {
      const proposed = proposedSeason[field];
      if (proposed && season[field] !== proposed) {
        diffs.push({
          path: `season[${target.index}].${field}`,
          current: season[field],
          proposed,
        });
      }
    }
    if (proposedSeason.date_confidence !== "date_only") {
      for (const field of timeFields) {
        const proposed = proposedSeason[field];
        if (proposed && (season[field] || null) !== proposed) {
          diffs.push({
            path: `season[${target.index}].${field}`,
            current: season[field] || null,
            proposed,
          });
        }
      }
    }
  } else {
    const proposedDate = proposedSeason.start || proposedSeason.end;
    if (proposedDate && !seasonDateSet(contest).has(proposedDate)) {
      heuristic = true;
      diffs.push({
        path: "season[new]",
        current: contest.season.map((item) => ({
          phase: item.phase,
          start: item.start,
          end: item.end,
        })),
        proposed: {
          phase: proposedSeason.phase,
          start: proposedSeason.start,
          end: proposedSeason.end,
          start_time: proposedSeason.start_time || null,
          end_time: proposedSeason.end_time || null,
          event_id: event.event_id,
        },
        note: "no matching season/event_id in catalog record",
      });
    }
  }
  return { diffs, targetIndex: target ? target.index : null, heuristic };
}

function diffEventAgainstContest(contest, event) {
  const diffs = [];
  const seasonDiff = diffSeason(contest, event);
  diffs.push(...seasonDiff.diffs);
  let heuristic = seasonDiff.heuristic;
  const proposedUrl = event.url || event.fields.official_url;
  if (proposedUrl && contest.official_url && proposedUrl !== contest.official_url) {
    diffs.push({
      path: "official_url",
      current: contest.official_url,
      proposed: proposedUrl,
    });
  }
  const proposedPrize = event.fields.prize_usd;
  if (proposedPrize !== null && proposedPrize !== undefined) {
    if (contest.prize_usd === null || contest.prize_usd === undefined) {
      diffs.push({ path: "prize_usd", current: null, proposed: proposedPrize });
    } else if (contest.prize_usd !== proposedPrize) {
      diffs.push({ path: "prize_usd", current: contest.prize_usd, proposed: proposedPrize });
    }
  }
  if (event.warnings?.length) heuristic = true;
  return { diffs, heuristic };
}

function formatDiffCurrent(diff) {
  return diff.current === undefined ? null : diff.current;
}

function newCandidateFromEvent(event, contestSlugSet, nowIso, pendingEntry) {
  let slug = slugifyTitle(event.title, event.event_id);
  while (contestSlugSet.has(slug)) slug = slugifyTitle(`${event.title}-${event.event_id}`, event.event_id);
  const season = event.fields.season
    ? {
        phase: event.fields.season.phase,
        start: event.fields.season.start || null,
        end: event.fields.season.end || null,
        start_time: event.fields.season.start_time || null,
        end_time: event.fields.season.end_time || null,
        event_id: event.event_id,
        date_confidence: event.fields.season.date_confidence || "unknown",
      }
    : null;
  const proposed = {
    slug,
    name_zh: event.title,
    periodic: false,
    official_url: event.url || null,
    prize_usd: event.fields.prize_usd ?? null,
    season: season ? [season] : [],
    event_id: event.event_id,
  };
  const missing = [];
  if (!proposed.official_url) missing.push("official_url");
  if (!season) missing.push("season");
  else {
    if (!season.start) missing.push("season.start");
    if (!season.end) missing.push("season.end");
  }
  return {
    status: "new",
    event_id: event.event_id,
    slug,
    source_ids: event.source_ids,
    source_time: event.source_time,
    evidence: event.evidence,
    proposed,
    missing_fields: missing,
    warnings: event.warnings,
    approval_required: true,
    approval_status: "not_applied",
    needs_ai_review: true,
    from_retained_snapshot: event.from_retained_snapshot,
    source_blocked: event.blocked_only,
    first_seen_at: pendingEntry?.firstSeenAt || nowIso,
    last_seen_at: nowIso,
  };
}

function classifyOfficialSource({ source, entry, outcome, contests, nowMs, output, pendingMeta }) {
  for (const slug of source.slugs || [source.slug]) {
    classifyOfficialContest({ source, slug, entry, outcome, contests, nowMs, output, pendingMeta });
  }
}

function classifyOfficialContest({ source, slug, entry, outcome, contests, nowMs, output, pendingMeta }) {
  const contest = contests.find((item) => item.slug === slug);
  if (!contest) return;
  const official = entry?.snapshot?.official;
  if (!official) return;
  const pendingKey = `official:${contest.slug}`;
  const nowIso = toIso(nowMs);
  const catalogDates = [...seasonDateSet(contest)].sort();
  let existingPending = pendingMeta[pendingKey] || {};
  if (
    existingPending.firstSeenAt &&
    existingPending.catalog_dates &&
    stableStringify(existingPending.catalog_dates) !== stableStringify(catalogDates)
  ) {
    existingPending = {};
  }
  const keyDates = official.key_dates || [];
  const hasOverlap = keyDates.some((date) => catalogDates.includes(date));
  const dateConflict = keyDates.length > 0 && catalogDates.length > 0 && !hasOverlap;
  const pageChanged = Boolean(outcome.pageChanged);
  const previousKeyDates = outcome.previousKeyDates || [];
  const keyDatesChanged =
    pageChanged && stableStringify(keyDates) !== stableStringify(previousKeyDates);
  const retained = outcome.status === "blocked" || outcome.status === "skipped";
  const fromSnapshot = retained || outcome.status === "not_modified";
  let maintainedPending = pageChanged || dateConflict;
  if (!maintainedPending && existingPending.firstSeenAt) {
    const onlyDates = Boolean(existingPending.only_dates);
    if (!onlyDates || dateConflict) maintainedPending = true;
  }
  if (!maintainedPending) {
    if (retained) return;
    output.unchanged.push({
      status: "unchanged",
      kind: "official",
      slug: contest.slug,
      source_ids: [source.id],
      source_time: official.source_time,
      evidence: truncateEvidence(`${official.title} · ${official.excerpt}`, 200),
      readable_digest: official.readable_digest,
      from_retained_snapshot: false,
    });
    return;
  }
  const diffs = [];
  if (dateConflict || keyDatesChanged) {
    diffs.push({
      path: "season.key_dates",
      current: catalogDates,
      proposed: keyDates,
      evidence: truncateEvidence((official.key_lines || []).join(" · ") || official.excerpt, 200),
    });
  }
  if (pageChanged || !diffs.length) {
    diffs.push({
      path: "official_page.readable_text",
      current: pageChanged ? outcome.previousDigest || null : existingPending.digest || null,
      proposed: official.readable_digest,
      evidence: truncateEvidence(official.excerpt, 200),
    });
  }
  output.changed.push({
    status: "changed",
    kind: "official",
    slug: contest.slug,
    event_id: null,
    pending_key: pendingKey,
    source_ids: [source.id],
    source_time: official.source_time,
    evidence: truncateEvidence(`${official.title} · ${official.excerpt}`, 220),
    proposed_diffs: diffs.map((diff) => ({
      path: diff.path,
      current: formatDiffCurrent(diff),
      proposed: diff.proposed,
      evidence: diff.evidence,
    })),
    approval_required: true,
    approval_status: "not_applied",
    needs_ai_review: true,
    from_retained_snapshot: Boolean(fromSnapshot || outcome.fromRetained),
    source_blocked: Boolean(outcome.status === "blocked"),
    first_seen_at: existingPending.firstSeenAt || nowIso,
    last_seen_at: nowIso,
  });
  pendingMeta[pendingKey] = {
    ...existingPending,
    firstSeenAt: existingPending.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    digest: official.readable_digest,
    catalog_dates: catalogDates,
    page_changed: Boolean(existingPending.page_changed || pageChanged),
    only_dates: dateConflict && !pageChanged && !existingPending.page_changed,
  };
}

function classifySnapshot({
  contests,
  sourceEntries,
  outcomes,
  nowMs,
  output,
  directBlocked,
  skippedItems,
  pendingMeta,
}) {
  const nowIso = toIso(nowMs);
  const contestBySlug = new Map(contests.map((contest) => [contest.slug, contest]));
  const urlIndex = new Map();
  const eventIndex = new Map();
  for (const contest of contests) {
    const urls = [contest.official_url, ...contest.extra_links].filter(Boolean);
    for (const url of urls) {
      if (!urlIndex.has(url)) urlIndex.set(url, []);
      urlIndex.get(url).push(contest.slug);
    }
    contest.season.forEach((season) => {
      if (season.event_id) {
        if (!eventIndex.has(season.event_id)) eventIndex.set(season.event_id, []);
        eventIndex.get(season.event_id).push(contest.slug);
      }
    });
  }

  const eventMap = new Map();
  for (const [sourceId, outcome] of outcomes.entries()) {
    const source = outcome.source;
    const entry = sourceEntries[sourceId] || null;
    if (source.kind === "official") continue;
    const usable =
      outcome.status === "ok" || outcome.status === "not_modified" || outcome.status === "skipped" || outcome.status === "blocked";
    if (!usable) continue;
    if (outcome.status === "ok" || outcome.status === "not_modified") {
      for (const item of outcome.uncertain || []) {
        directBlocked.push({
          status: "blocked",
          kind: "observation",
          source_id: sourceId,
          event_id: item.event_id || null,
          native_id: item.native_id || null,
          reason: item.reason || "uncertain_time",
          evidence: truncateEvidence(item.evidence || "", 180),
          source_time: item.source_time || null,
          kept_snapshot: Boolean(item.event_id && entry?.snapshot?.observations?.[item.event_id]),
          no_deletion: true,
          needs_ai_review: item.reason === "uncertain_time",
        });
      }
      for (const skipped of outcome.skipped_items || []) {
        skippedItems.push({
          kind: "observation",
          source_id: sourceId,
          reason: skipped.reason,
          count: skipped.count,
          sample_event_ids: skipped.sample_event_ids || [],
        });
      }
    }
    const observations = entry?.snapshot?.observations || {};
    for (const [eventId, observation] of Object.entries(observations)) {
      if (!eventMap.has(eventId)) eventMap.set(eventId, []);
      const fromBlockedSource = outcome.status === "blocked" || outcome.status === "skipped";
      eventMap.get(eventId).push({
        ...observation,
        source_id: sourceId,
        from_blocked_source: fromBlockedSource,
        from_retained_snapshot: fromBlockedSource || outcome.status === "not_modified",
      });
    }
  }

  const events = new Map();
  for (const [eventId, items] of eventMap.entries()) {
    events.set(eventId, mergeEventObservations(eventId, items));
  }

  const matches = new Map();
  for (const [eventId, event] of events.entries()) {
    const slugs = new Set();
    if (eventIndex.has(eventId)) {
      for (const slug of eventIndex.get(eventId)) slugs.add(slug);
    }
    const urlCandidates = [event.url, event.fields.official_url].filter(Boolean);
    for (const url of urlCandidates) {
      if (urlIndex.has(url)) {
        for (const slug of urlIndex.get(url)) slugs.add(slug);
      }
    }
    matches.set(eventId, [...slugs]);
  }

  const slugTargetGroups = new Map();
  for (const [eventId, slugs] of matches.entries()) {
    if (slugs.length !== 1) continue;
    const slug = slugs[0];
    const contest = contestBySlug.get(slug);
    const event = events.get(eventId);
    const proposed = event.fields.season;
    let targetKey = "unmatched";
    if (proposed) {
      const byId = contest.season.findIndex((item) => item.event_id && item.event_id === eventId);
      if (byId >= 0) targetKey = `season:${byId}`;
      else {
        const byPhase = contest.season
          .map((item, index) => ({ item, index }))
          .filter(({ item }) => item.phase === proposed.phase);
        if (byPhase.length === 1) targetKey = `season:${byPhase[0].index}`;
        else targetKey = `phase:${proposed.phase}`;
      }
    }
    const groupKey = `${slug}\u0000${targetKey}`;
    if (!slugTargetGroups.has(groupKey)) slugTargetGroups.set(groupKey, { slug, events: [] });
    slugTargetGroups.get(groupKey).events.push(event);
  }
  const slugCrossConflicts = new Map();
  for (const group of slugTargetGroups.values()) {
    if (group.events.length <= 1) continue;
    const signatures = new Set(
      group.events.map((event) => {
        const s = event.fields.season || {};
        return stableStringify({
          start: s.start || null,
          end: s.end || null,
          start_time: s.start_time || null,
          end_time: s.end_time || null,
          url: event.url || null,
        });
      }),
    );
    if (signatures.size > 1) {
      if (!slugCrossConflicts.has(group.slug)) slugCrossConflicts.set(group.slug, []);
      slugCrossConflicts.get(group.slug).push(...group.events);
    }
  }

  const contestSlugSet = new Set(contests.map((contest) => contest.slug));

  for (const slug of slugCrossConflicts.keys()) {
    const slugEvents = slugCrossConflicts.get(slug);
    const pendingKey = `conflict:${slug}`;
    const pendingEntry = pendingMeta[pendingKey] || {};
    output.conflict.push({
      status: "conflict",
      field: "season",
      slug,
      event_id: null,
      pending_key: pendingKey,
      source_ids: [...new Set(slugEvents.flatMap((event) => event.source_ids))].sort(),
      source_time: slugEvents.map((event) => event.source_time).filter(Boolean).sort().at(-1) || null,
      evidence: truncateEvidence(
        `Cross-source observations disagree for ${slug}: ` +
          slugEvents
            .map((event) => `${event.event_id}=${event.fields.season?.start || "?"}..${event.fields.season?.end || "?"}`)
            .join("; "),
        220,
      ),
      proposed_diffs: slugEvents.map((event) => ({
        source_ids: event.source_ids,
        event_id: event.event_id,
        season: event.fields.season,
        url: event.url,
      })),
      approval_required: true,
      approval_status: "not_applied",
      needs_ai_review: true,
      from_retained_snapshot: slugEvents.some((event) => event.from_retained_snapshot),
      first_seen_at: pendingEntry.firstSeenAt || nowIso,
      last_seen_at: nowIso,
    });
    pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
  }

  for (const [eventId, event] of events.entries()) {
    if (event.conflicts.length > 0) {
      const slugs = matches.get(eventId) || [];
      const pendingKey = `conflict:${eventId}`;
      const pendingEntry = pendingMeta[pendingKey] || {};
      output.conflict.push({
        status: "conflict",
        field: event.conflicts[0].field,
        slug: slugs.length === 1 ? slugs[0] : null,
        event_id: eventId,
        pending_key: pendingKey,
        source_ids: event.source_ids,
        source_time: event.source_time,
        evidence: truncateEvidence(
          `Conflicting ${event.conflicts.map((item) => item.field).join(", ")} for ${eventId}: ` +
            event.conflicts.map((item) => `${item.field}=${item.values.join(" vs ")}`).join("; "),
          220,
        ),
        proposed_diffs: event.conflicts.map((item) => ({
          path: item.field,
          values: item.values,
        })),
        approval_required: true,
        approval_status: "not_applied",
        needs_ai_review: true,
        from_retained_snapshot: event.from_retained_snapshot,
        first_seen_at: pendingEntry.firstSeenAt || nowIso,
        last_seen_at: nowIso,
      });
      pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
      continue;
    }
    const slugs = matches.get(eventId) || [];
    if (slugs.length > 1) {
      const pendingKey = `conflict:${eventId}`;
      const pendingEntry = pendingMeta[pendingKey] || {};
      output.conflict.push({
        status: "conflict",
        field: "slug",
        slug: null,
        event_id: eventId,
        pending_key: pendingKey,
        source_ids: event.source_ids,
        source_time: event.source_time,
        evidence: truncateEvidence(`${eventId} matches multiple catalog contests: ${slugs.join(", ")}`, 200),
        proposed_diffs: [{ path: "slug", values: slugs }],
        approval_required: true,
        approval_status: "not_applied",
        needs_ai_review: true,
        from_retained_snapshot: event.from_retained_snapshot,
        first_seen_at: pendingEntry.firstSeenAt || nowIso,
        last_seen_at: nowIso,
      });
      pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
      continue;
    }
    if (slugs.length === 1) {
      const slug = slugs[0];
      if (slugCrossConflicts.has(slug)) continue;
      const contest = contestBySlug.get(slug);
      const diff = diffEventAgainstContest(contest, event);
      if (diff.diffs.length > 0) {
        const pendingKey = eventId;
        const pendingEntry = pendingMeta[pendingKey] || {};
        output.changed.push({
          status: "changed",
          slug,
          event_id: eventId,
          pending_key: pendingKey,
          source_ids: event.source_ids,
          source_time: event.source_time,
          evidence: event.evidence,
          proposed_diffs: diff.diffs.map((item) => ({
            path: item.path,
            current: formatDiffCurrent(item),
            proposed: item.proposed,
            note: item.note,
          })),
          approval_required: true,
          approval_status: "not_applied",
          needs_ai_review: Boolean(diff.heuristic || event.from_retained_snapshot || event.source_ids.length > 1),
          from_retained_snapshot: event.from_retained_snapshot,
          source_blocked: event.blocked_only,
          first_seen_at: pendingEntry.firstSeenAt || nowIso,
          last_seen_at: nowIso,
        });
        pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
      } else if (!event.blocked_only && output.fromCachedPreview) {
        output.unchanged.push({
          status: "unchanged",
          slug,
          event_id: eventId,
          source_ids: event.source_ids,
          source_time: event.source_time,
          evidence: event.evidence,
          from_cached_preview: true,
        });
      } else if (!event.blocked_only && !output.fromCachedPreview) {
        output.unchanged.push({
          status: "unchanged",
          slug,
          event_id: eventId,
          source_ids: event.source_ids,
          source_time: event.source_time,
          evidence: event.evidence,
          from_retained_snapshot: event.from_retained_snapshot,
        });
      }
      continue;
    }
    // Unmatched observation -> new candidate.
    const pendingKey = eventId;
    const pendingEntry = pendingMeta[pendingKey] || {};
    const candidate = newCandidateFromEvent(event, contestSlugSet, nowIso, pendingEntry);
    candidate.pending_key = pendingKey;
    output.new.push(candidate);
    pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: candidate.first_seen_at, lastSeenAt: nowIso };
  }
}

function summarize({
  sources,
  sourceStatus,
  output,
  httpRequests,
  retries,
  bytes,
  cacheInfo,
}) {
  const needsAiReview = [
    ...output.changed,
    ...output.new,
    ...output.conflict,
    ...output.blocked,
  ].filter((item) => item.needs_ai_review).length;
  return {
    sources_total: sources.length,
    sources_due: output.due.length,
    sources_fetched: sourceStatus.filter((item) => item.fetched).length,
    sources_ok: sourceStatus.filter((item) => item.status === "ok").length,
    sources_not_modified: sourceStatus.filter((item) => item.status === "not_modified").length,
    sources_blocked: sourceStatus.filter((item) => item.status === "blocked").length,
    sources_skipped: sourceStatus.filter((item) => item.status === "skipped").length,
    http_requests: httpRequests,
    retries,
    bytes_fetched: bytes,
    changed: output.changed.length,
    new: output.new.length,
    conflict: output.conflict.length,
    blocked: output.blocked.length,
    unchanged: output.unchanged.length,
    due: output.due.length,
    skipped: output.skipped.length,
    needs_ai_review: needsAiReview,
    cache_loaded: Boolean(cacheInfo.loaded),
    cache_invalidated: Boolean(cacheInfo.invalidated),
    cache_invalidation_reason: cacheInfo.reason || null,
    cache_written: Boolean(cacheInfo.written),
    full_pages_stored_in_cache: false,
  };
}

export async function runPatrol(options = {}) {
  let contests;
  try {
    contests = sanitizeInput(options.input);
  } catch (error) {
    if (error instanceof PatrolInputError) throw error;
    throw new PatrolInputError(error?.message || "Invalid input");
  }
  const nowMs = normalizeNow(options.now);
  const nowIso = toIso(nowMs);
  const cacheDir = assertCacheDirOutsideRepo(options.cacheDir || defaultCacheDir());
  const ttlHours = options.ttlHours ?? 24;
  const force = Boolean(options.force);
  const official = Boolean(options.official);
  const planOnly = Boolean(options.planOnly);
  const dryRun = Boolean(options.dryRun) || planOnly;
  const maxSources = options.maxSources ?? 8;
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  const concurrency = options.concurrency ?? 2;
  const maxItems = options.maxItems ?? 10;
  const fsImpl = options.fs ?? fs;

  if (!Number.isFinite(ttlHours) || ttlHours < 0) throw new Error("ttlHours must be a non-negative number");
  if (!Number.isInteger(maxSources) || maxSources < 1) throw new Error("maxSources must be a positive integer");
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("concurrency must be a positive integer");
  if (!Number.isInteger(maxItems) || maxItems < 1) throw new Error("maxItems must be a positive integer");

  let allSources = buildSourceList({ nowMs, official, contests });
  if (Array.isArray(options.sources) && options.sources.length > 0) {
    const wanted = new Set(options.sources);
    const known = new Set(allSources.map((source) => source.id));
    const unknown = [...wanted].filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new PatrolInputError(`Unknown source id(s): ${unknown.join(", ")}`, unknown.map((id) => ({
        field: "sources",
        error: "unknown_source",
        source_id: id,
      })));
    }
    allSources = allSources.filter((source) => wanted.has(source.id));
  }

  let lock = null;
  if (!dryRun) {
    lock = await acquireLock(cacheDir, { nowMs, fsImpl });
    if (!lock.ok) {
      const report = {
        schema_version: REPORT_SCHEMA_VERSION,
        generated_at: nowIso,
        now: nowIso,
        dry_run: false,
        error: lock.reason,
        lock: lock.lock || null,
        summary: { cache_locked: true },
      };
      return report;
    }
  }

  try {
    const loaded = await loadState(cacheDir, { fsImpl });
    const state = loaded.state;
    const cacheInfo = {
      loaded: loaded.loaded,
      invalidated: loaded.invalidated,
      reason: loaded.reason || null,
      written: false,
    };
    const plan = planSources({
      sources: allSources,
      contests,
      state,
      nowMs,
      ttlHours,
      force,
      maxSources,
    });
    const output = {
      changed: [],
      new: [],
      conflict: [],
      blocked: [],
      unchanged: [],
      due: plan.due.map((item) => ({
        kind: "source",
        source_id: item.source.id,
        url: item.source.url,
        priority: item.priority,
        reason: item.reason,
        invalidated_cache: item.invalidated,
      })),
      skipped: [...plan.skipped],
    };
    const sourceStatus = [];
    const outcomes = new Map();
    let httpRequests = 0;
    let retries = 0;
    let bytes = 0;
    const fetchImpl =
      options.fetchImpl ||
      makeFetchFunction({
        fixtureDir: options.fixtureDir || null,
        lookup: options.lookup,
        requestImpl: options.requestImpl,
      });

    if (planOnly) {
      for (const item of plan.due) {
        const entry = plan.entries.get(item.source.id)?.entry || null;
        outcomes.set(item.source.id, {
          source: item.source,
          status: "skipped",
          httpStatus: 0,
          error: "plan_only",
          previousSnapshot: entry?.snapshot || null,
          fromRetained: true,
        });
        sourceStatus.push({
          source_id: item.source.id,
          kind: item.source.kind,
          url: item.source.url,
          status: "planned",
          priority: item.priority,
          reason: item.reason,
          fetched: false,
          requests: 0,
          retries: 0,
          bytes: 0,
        });
      }
      for (const item of plan.skipped) {
        if (item.kind !== "source") continue;
        const entry = plan.entries.get(item.source_id)?.entry || null;
        outcomes.set(item.source_id, {
          source: allSources.find((source) => source.id === item.source_id),
          status: "skipped",
          httpStatus: entry?.httpStatus || 0,
          error: item.reason,
          previousSnapshot: entry?.snapshot || null,
          fromRetained: true,
        });
        sourceStatus.push({
          source_id: item.source_id,
          kind: allSources.find((source) => source.id === item.source_id)?.kind || null,
          url: item.url,
          status: "skipped",
          reason: item.reason,
          retry_at: item.retry_at || null,
          next_due_at: item.next_due_at || null,
          fetched: false,
          requests: 0,
          retries: 0,
          bytes: 0,
        });
      }
    } else {
      const fetched = await mapLimit(plan.due, concurrency, async (item) => {
        const source = item.source;
        const existingEntry = plan.entries.get(source.id)?.entry || null;
        const entry = existingEntry ? { ...existingEntry } : null;
        const validators =
          entry && (entry.etag || entry.lastModified)
            ? { etag: entry.etag, lastModified: entry.lastModified }
            : null;
        const requestHeaders = { accept: source.accept || "*/*" };
        if (validators?.etag) requestHeaders["if-none-match"] = validators.etag;
        if (validators?.lastModified) requestHeaders["if-modified-since"] = validators.lastModified;
        let sourceRequests = 0;
        let sourceBytes = 0;
        let sourceRetries = 0;
        const callFetch = async () => {
          const result = await fetchImpl(source, {
            headers: requestHeaders,
            timeoutMs,
            maxBytes,
            allowHttp: true,
          });
          sourceRequests += result.request_count || 1;
          sourceBytes += result.bytes || 0;
          return result;
        };
        let result;
        try {
          result = await callFetch();
          if (!result.ok && result.retryable && sourceRetries < 1) {
            sourceRetries += 1;
            result = await callFetch();
          }
        } catch (error) {
          result = {
            ok: false,
            status: 0,
            reason: "network_error",
            retryable: false,
            stop: false,
            request_count: 0,
            bytes: 0,
            headers: {},
            body: null,
            error: error?.message || String(error),
          };
        }
        let outcome;
        let nextEntry = entry ? { ...entry } : null;
        const previousSnapshot = entry?.snapshot || null;
        if (result.ok && result.notModified) {
          if (!entry?.snapshot) {
            const failure = computeFailureUpdate(
              entry,
              { reason: "not_modified_without_snapshot", status: 304, stop: false },
              nowMs,
            );
            nextEntry = {
              ...(entry || {
                id: source.id,
                url: source.url,
                configVersion: source.configVersion,
              }),
              ...failure,
              checkedAt: nowIso,
              httpStatus: 304,
              lastTrustedAt: entry?.lastTrustedAt || null,
              request_count: sourceRequests,
              bytes: sourceBytes,
            };
            outcome = {
              source,
              status: "blocked",
              httpStatus: 304,
              error: "not_modified_without_snapshot",
              retryAt: failure.backoff_until,
              keptSnapshot: false,
              previousSnapshot,
              entry: nextEntry,
              requests: sourceRequests,
              retries: sourceRetries,
              bytes: sourceBytes,
              mode: result.mode || "network",
            };
          } else {
            nextEntry = {
              ...entry,
              ...clearFailureUpdate(),
              checkedAt: nowIso,
              fetchedAt: nowIso,
              httpStatus: 304,
              request_count: sourceRequests,
              bytes: sourceBytes,
            };
            outcome = {
              source,
              status: "not_modified",
              httpStatus: 304,
              previousSnapshot,
              entry: nextEntry,
              requests: sourceRequests,
              retries: sourceRetries,
              bytes: sourceBytes,
              mode: result.mode || "network",
            };
          }
        } else if (result.ok) {
          const body = result.body;
          const parsed = parseSourcePayload(source, body, {
            headers: result.headers || {},
            contest: source.kind === "official"
              ? contests.find((contest) => contest.slug === source.slug)
              : null,
            maxItems,
          });
          if (!parsed.ok) {
            const failure = computeFailureUpdate(
              entry,
              {
                reason: result.reason || parsed.reason || "parse_failed",
                status: result.status || 200,
                stop: false,
                evidence: parsed.evidence,
              },
              nowMs,
            );
            nextEntry = {
              ...(entry || {
                id: source.id,
                url: source.url,
                configVersion: source.configVersion,
              }),
              ...failure,
              checkedAt: nowIso,
              httpStatus: result.status || 200,
              request_count: sourceRequests,
              bytes: sourceBytes,
            };
            outcome = {
              source,
              status: "blocked",
              httpStatus: result.status || 200,
              error: parsed.reason || "parse_failed",
              evidence: parsed.evidence || null,
              retryAt: failure.backoff_until,
              keptSnapshot: Boolean(entry?.snapshot),
              previousSnapshot,
              entry: nextEntry,
              requests: sourceRequests,
              retries: sourceRetries,
              bytes: sourceBytes,
              mode: result.mode || "network",
            };
          } else if (
            source.kind !== "official" &&
            parsed.observations.length === 0 &&
            parsed.uncertain.length === 0 &&
            (entry?.snapshot?.observations && Object.keys(entry.snapshot.observations).length > 0)
          ) {
            const failure = computeFailureUpdate(
              entry,
              { reason: "empty_snapshot_guard", status: result.status || 200, stop: false },
              nowMs,
            );
            nextEntry = {
              ...entry,
              ...failure,
              checkedAt: nowIso,
              httpStatus: result.status || 200,
              request_count: sourceRequests,
              bytes: sourceBytes,
            };
            outcome = {
              source,
              status: "blocked",
              httpStatus: result.status || 200,
              error: "empty_snapshot_guard",
              retryAt: failure.backoff_until,
              keptSnapshot: true,
              previousSnapshot,
              entry: nextEntry,
              requests: sourceRequests,
              retries: sourceRetries,
              bytes: sourceBytes,
              mode: result.mode || "network",
            };
          } else {
            let snapshot;
            if (source.kind === "official") {
              snapshot = {
                official: parsed.official,
                digest: parsed.digest,
              };
            } else {
              const priorObs = entry?.snapshot?.observations || {};
              const merged = {};
              const uncertainIds = new Set(
                (parsed.uncertain || []).map((item) => item.event_id).filter(Boolean),
              );
              for (const [eventId, item] of Object.entries(priorObs)) {
                if (uncertainIds.has(eventId)) merged[eventId] = item;
              }
              for (const item of parsed.observations) {
                merged[item.event_id] = {
                  event_id: item.event_id,
                  native_id: item.native_id,
                  title: item.title,
                  url: item.url,
                  fields: item.fields,
                  warnings: item.warnings || [],
                  evidence: item.evidence,
                  source_time: item.source_time || null,
                };
              }
              snapshot = {
                observations: merged,
                digest: parsed.digest,
              };
            }
            const headers = result.headers || {};
            nextEntry = {
              ...(entry || {
                id: source.id,
                url: source.url,
                configVersion: source.configVersion,
              }),
              id: source.id,
              url: source.url,
              configVersion: source.configVersion,
              ...clearFailureUpdate(),
              etag: headers.etag || null,
              lastModified: headers["last-modified"] || null,
              fetchedAt: nowIso,
              checkedAt: nowIso,
              httpStatus: result.status || 200,
              contentType: headers["content-type"] || null,
              digest: parsed.digest || digestValue(snapshot),
              raw_digest: body ? sha256(body) : null,
              lastTrustedAt: nowIso,
              snapshot,
              request_count: sourceRequests,
              bytes: sourceBytes,
            };
            const pageChanged =
              source.kind === "official" &&
              Boolean(previousSnapshot?.official?.readable_digest) &&
              previousSnapshot.official.readable_digest !== parsed.official?.readable_digest;
            outcome = {
              source,
              status: "ok",
              httpStatus: result.status || 200,
              previousSnapshot,
              entry: nextEntry,
              pageChanged,
              previousDigest: previousSnapshot?.official?.readable_digest || null,
              previousKeyDates: previousSnapshot?.official?.key_dates || [],
              pendingFromPrevious: false,
              uncertain: parsed.uncertain || [],
              skipped_items: parsed.skipped_items || [],
              requests: sourceRequests,
              retries: sourceRetries,
              bytes: sourceBytes,
              mode: result.mode || "network",
            };
          }
        } else {
          const failure = computeFailureUpdate(
            entry,
            {
              reason: result.reason || "fetch_failed",
              status: result.status || 0,
              stop: Boolean(result.stop),
            },
            nowMs,
          );
          nextEntry = {
            ...(entry || {
              id: source.id,
              url: source.url,
              configVersion: source.configVersion,
            }),
            ...failure,
            checkedAt: nowIso,
            httpStatus: result.status || 0,
            request_count: sourceRequests,
            bytes: sourceBytes,
          };
          outcome = {
            source,
            status: "blocked",
            httpStatus: result.status || 0,
            error: result.reason || "fetch_failed",
            retryAt: failure.backoff_until,
            stopped: failure.stopped,
            keptSnapshot: Boolean(entry?.snapshot),
            previousSnapshot,
            entry: nextEntry,
            requests: sourceRequests,
            retries: sourceRetries,
            bytes: sourceBytes,
            mode: result.mode || "network",
          };
        }
        return { item, outcome };
      });

      for (const { item, outcome } of fetched) {
        const source = item.source;
        httpRequests += outcome.requests || 0;
        retries += outcome.retries || 0;
        bytes += outcome.bytes || 0;
        outcomes.set(source.id, outcome);
        state.sources[source.id] = outcome.entry;
        sourceStatus.push({
          source_id: source.id,
          kind: source.kind,
          url: source.url,
          fetched: true,
          mode: outcome.mode || "network",
          status: outcome.status,
          http_status: outcome.httpStatus,
          requests: outcome.requests || 0,
          retries: outcome.retries || 0,
          bytes: outcome.bytes || 0,
          error: outcome.error || null,
          evidence: outcome.evidence || null,
          retry_at: outcome.retryAt || null,
          stopped: Boolean(outcome.stopped),
          kept_snapshot: Boolean(outcome.keptSnapshot || outcome.entry?.snapshot),
          last_trusted_at: outcome.entry?.lastTrustedAt || null,
          etag: outcome.entry?.etag || null,
          last_modified: outcome.entry?.lastModified || null,
          digest: outcome.entry?.digest || null,
        });
        if (outcome.status === "blocked") {
          output.blocked.push({
            status: "blocked",
            kind: "source",
            source_id: source.id,
            url: source.url,
            reason: outcome.error,
            http_status: outcome.httpStatus,
            retry_at: outcome.retryAt || null,
            stopped: Boolean(outcome.stopped),
            evidence: outcome.evidence || null,
            last_trusted_snapshot_at: outcome.entry?.lastTrustedAt || null,
            kept_snapshot: Boolean(outcome.keptSnapshot),
            no_deletion: true,
            needs_ai_review: false,
          });
        }
      }
      for (const item of plan.skipped) {
        if (item.kind !== "source") continue;
        const source = allSources.find((entry) => entry.id === item.source_id);
        const entry = plan.entries.get(item.source_id)?.entry || null;
        if (entry) state.sources[source.id] = entry;
        outcomes.set(source.id, {
          source,
          status: "skipped",
          httpStatus: entry?.httpStatus || 0,
          error: item.reason,
          previousSnapshot: entry?.snapshot || null,
          fromRetained: true,
        });
        sourceStatus.push({
          source_id: source.id,
          kind: source.kind,
          url: source.url,
          fetched: false,
          status: "skipped",
          reason: item.reason,
          priority: item.priority,
          retry_at: item.retry_at || null,
          next_due_at: item.next_due_at || null,
          requests: 0,
          retries: 0,
          bytes: 0,
          kept_snapshot: Boolean(entry?.snapshot),
          last_trusted_at: entry?.lastTrustedAt || null,
        });
      }
    }

    // Invalidate entries that changed config/url before classification.
    for (const [sourceId, info] of plan.entries.entries()) {
      if (!info.invalidated) continue;
      const outcome = outcomes.get(sourceId);
      const fetchedNew = outcome && outcome.status !== "skipped";
      if (!fetchedNew) {
        delete state.sources[sourceId];
        if (!outcome) {
          outcomes.set(sourceId, {
            source: info.source,
            status: "skipped",
            httpStatus: 0,
            error: "cache_invalidated",
            previousSnapshot: null,
            fromRetained: true,
          });
        }
      }
    }

    output.fromCachedPreview = Boolean(planOnly);
    const pendingMeta = {};
    for (const [key, value] of Object.entries(state.pending || {})) {
      pendingMeta[key] = { ...value };
    }
    // Official sources are classified separately per source.
    for (const [sourceId, outcome] of outcomes.entries()) {
      if (outcome.source?.kind !== "official") continue;
      const info = plan.entries.get(sourceId);
      const entry = outcome.entry || state.sources[sourceId] || info?.entry || null;
      classifyOfficialSource({
        source: outcome.source,
        entry,
        outcome,
        contests,
        nowMs,
        output,
        pendingMeta,
      });
    }
    classifySnapshot({
      contests,
      sourceEntries: state.sources,
      outcomes,
      nowMs,
      output,
      directBlocked: output.blocked,
      skippedItems: output.skipped,
      pendingMeta,
    });

    const nextPending = {};
    for (const entry of [...output.changed, ...output.new, ...output.conflict]) {
      const key = entry.pending_key || entry.event_id;
      if (!key) continue;
      const stored = pendingMeta[key] || {};
      nextPending[key] = {
        ...stored,
        firstSeenAt: entry.first_seen_at,
        lastSeenAt: entry.last_seen_at,
      };
    }
    state.pending = nextPending;
    state.updated_at = nowIso;

    output.changed.sort((a, b) => `${a.slug || ""}|${a.event_id || ""}`.localeCompare(`${b.slug || ""}|${b.event_id || ""}`));
    output.new.sort((a, b) => String(a.event_id).localeCompare(String(b.event_id)));
    output.conflict.sort((a, b) => `${a.slug || ""}|${a.event_id || ""}`.localeCompare(`${b.slug || ""}|${b.event_id || ""}`));
    output.blocked.sort((a, b) => `${a.source_id || ""}|${a.event_id || ""}`.localeCompare(`${b.source_id || ""}|${b.event_id || ""}`));
    output.unchanged.sort((a, b) => `${a.slug || ""}|${a.event_id || ""}`.localeCompare(`${b.slug || ""}|${b.event_id || ""}`));
    output.due.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
      return a.source_id.localeCompare(b.source_id);
    });
    output.skipped.sort((a, b) => `${a.kind || ""}|${a.source_id || ""}|${a.reason || ""}`.localeCompare(`${b.kind || ""}|${b.source_id || ""}|${b.reason || ""}`));
    sourceStatus.sort((a, b) => a.source_id.localeCompare(b.source_id));

    if (!dryRun) {
      await writeStateAtomic(cacheDir, state, { fsImpl });
      cacheInfo.written = true;
    }
    const report = {
      schema_version: REPORT_SCHEMA_VERSION,
      generated_at: nowIso,
      now: nowIso,
      dry_run: dryRun,
      plan_only: planOnly,
      policy: {
        trusted_sources_only: true,
        official_pages_enabled: official,
        read_only: true,
        javascript_execution: false,
        approvals_applied: false,
        no_deletion_on_error: true,
        max_redirects: 3,
        timeout_ms: timeoutMs,
        max_bytes: maxBytes,
        concurrency,
        max_sources: maxSources,
        max_items_per_source: maxItems,
        ttl_hours: ttlHours,
        retries_per_source: 1,
        backoff_hours: [24, 48, 72],
        stop_on_http_403_429: "72h",
        full_pages_sent_to_model: false,
        evidence_mode: "short_excerpt_and_field_diffs_only",
      },
      input_digest: digestValue(contests),
      input_contests: contests.length,
      summary: summarize({
        sources: allSources,
        sourceStatus,
        output,
        httpRequests,
        retries,
        bytes,
        cacheInfo,
      }),
      due: output.due,
      skipped: output.skipped,
      changed: output.changed,
      new: output.new,
      conflict: output.conflict,
      blocked: output.blocked,
      unchanged: output.unchanged,
      source_status: sourceStatus,
    };
    return report;
  } finally {
    if (lock?.ok) await lock.release();
  }
}

export async function writeReportAtomic(report, outPath, { fsImpl = fs } = {}) {
  const { dirname } = await import("node:path");
  const { randomBytes } = await import("node:crypto");
  const dir = dirname(outPath);
  await fsImpl.mkdir(dir, { recursive: true });
  const tempPath = `${outPath}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  const payload = `${JSON.stringify(report, null, 2)}\n`;
  try {
    await fsImpl.writeFile(tempPath, payload, "utf8");
    await fsImpl.rename(tempPath, outPath);
  } catch (error) {
    try {
      await fsImpl.unlink(tempPath);
    } catch {
      // Preserve original error.
    }
    throw error;
  }
}

export const PATROL_SOURCE_CONFIG_VERSION = SOURCE_CONFIG_VERSION;
export { fixtureKey };
