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
  dateToDayIndex,
  digestValue,
  extractUrls,
  isValidSlug,
  parseIsoInstant,
  parseStrictDate,
  parseStrictTime,
  sha256,
  shanghaiDayIndex,
  shanghaiDayStartMs,
  slugifyTitle,
  stableStringify,
  toIso,
  trustedPlatformEventId,
  truncateEvidence,
  validateEventId,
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
    let fetchOfficialUrl = null;
    if (rawRecord.official_url !== undefined && rawRecord.official_url !== null) {
      officialUrl = validateInputUrl(rawRecord.official_url, `${prefix}.official_url`, errors);
      if (officialUrl && typeof rawRecord.official_url === "string") {
        fetchOfficialUrl = rawRecord.official_url.trim();
      }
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
            const checked = validateEventId(rawSeason.event_id);
            if (!checked.ok) {
              errors.push({ field: `${sp}.event_id`, error: checked.error });
            } else {
              eventId = checked.value;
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
          const noteZh = rawSeason.note_zh === undefined ? "" : cleanString(rawSeason.note_zh, 2000) || "";
          const noteEn = rawSeason.note_en === undefined ? "" : cleanString(rawSeason.note_en, 2000) || "";
          season.push({
            year,
            phase,
            start,
            end,
            start_time: startTime,
            end_time: endTime,
            note_zh: noteZh,
            note_en: noteEn,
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
        fetch_url: fetchOfficialUrl || officialUrl,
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

function officialCadenceForContest(contest, nowMs) {
  const today = shanghaiDayIndex(nowMs);
  const dateDays = [];
  for (const season of contest.season || []) {
    for (const value of [season.start, season.end]) {
      const day = value ? dateToDayIndex(value) : null;
      if (day !== null) dateDays.push(day);
    }
  }
  if (contest.periodic || !contest.season || contest.season.length === 0 || dateDays.length === 0) {
    return { cadence: "daily", days: 1, reason: "periodic_or_no_dates" };
  }
  let minAbs = Infinity;
  for (const day of dateDays) minAbs = Math.min(minAbs, Math.abs(day - today));
  if (minAbs <= 7) {
    return { cadence: "daily", days: 1, reason: "within_7_days_of_start_or_end" };
  }
  if (minAbs <= 30) {
    return { cadence: "every_2_days", days: 2, reason: "within_8_to_30_days" };
  }
  return { cadence: "weekly", days: 7, reason: "beyond_30_days_weekly_fallback" };
}

function sourceCadence(source, contests, nowMs) {
  if (source.kind === "official") {
    const slugs = source.slugs || [source.slug];
    const relevant = contests.filter((contest) => slugs.includes(contest.slug));
    if (relevant.length === 0) return { cadence: "daily", days: 1, reason: "periodic_or_no_dates" };
    let best = null;
    for (const contest of relevant) {
      const cadence = officialCadenceForContest(contest, nowMs);
      if (!best || cadence.days < best.days) best = cadence;
    }
    return best;
  }
  return null;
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
    if (source.unsupportedReason) {
      skipped.push({
        kind: "source",
        source_id: source.id,
        url: source.url,
        priority,
        reason: source.unsupportedReason,
        manual_review: true,
        slugs: source.slugs || [source.slug],
      });
      continue;
    }
    const cadence = sourceCadence(source, contests, nowMs);
    const wholeDaysTtl = Number.isInteger(ttlHours) && ttlHours >= 24 && ttlHours % 24 === 0
      ? ttlHours / 24
      : null;
    const cadenceDays = cadence ? cadence.days : wholeDaysTtl;
    const cadenceLabel = cadence
      ? cadence.cadence
      : wholeDaysTtl
        ? (wholeDaysTtl === 1 ? "daily" : `every_${wholeDaysTtl}_days`)
        : null;
    if (entry?.stopped_until && Date.parse(entry.stopped_until) > nowMs) {
      skipped.push({
        kind: "source",
        source_id: source.id,
        url: source.url,
        priority,
        cadence: cadenceLabel,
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
        cadence: cadenceLabel,
        reason: "backoff",
        retry_at: entry.backoff_until,
        failures: entry.failures || 1,
        last_error: entry.last_error || null,
      });
      continue;
    }
    const fetchedMs = entry?.fetchedAt ? Date.parse(entry.fetchedAt) : NaN;
    if (!force && Number.isFinite(fetchedMs)) {
      if (cadenceDays) {
        const fetchedDay = shanghaiDayIndex(fetchedMs);
        const nowDay = shanghaiDayIndex(nowMs);
        if (nowDay - fetchedDay < cadenceDays) {
          skipped.push({
            kind: "source",
            source_id: source.id,
            url: source.url,
            priority,
            cadence: cadenceLabel,
            cadence_reason: cadence?.reason || null,
            reason: "fresh",
            next_due_at: toIso(shanghaiDayStartMs(fetchedDay + cadenceDays)),
          });
          continue;
        }
      } else if (ttlHours > 0 && nowMs - fetchedMs < ttlHours * HOUR_MS) {
        skipped.push({
          kind: "source",
          source_id: source.id,
          url: source.url,
          priority,
          cadence: cadenceLabel,
          reason: "fresh",
          next_due_at: toIso(fetchedMs + ttlHours * HOUR_MS),
        });
        continue;
      }
    }
    let reason = "expired";
    if (force) reason = "force";
    else if (!Number.isFinite(fetchedMs)) reason = entry ? "missing_fetched_at" : "first_run";
    candidates.push({
      source,
      entry,
      priority,
      reason,
      cadence: cadenceLabel,
      cadence_reason: cadence?.reason || null,
      invalidated: invalidation.invalidated,
    });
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
        cadence: candidate.cadence,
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
    blocked_only: items.every((item) => item.from_blocked_source || item.from_skipped_source),
    source_blocked_only: items.every((item) => item.from_blocked_source),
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

function resolveSeasonTarget(contest, event, explicitIndex) {
  if (!event.fields.season) return { index: null, ambiguous: true, reason: "missing_season_fields" };
  if (Number.isInteger(explicitIndex) && contest.season[explicitIndex]) {
    return { index: explicitIndex, reason: "explicit_event_id_or_link" };
  }
  const byEventId = contest.season
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.event_id && item.event_id === event.event_id);
  if (byEventId.length === 1) return { index: byEventId[0].index, reason: "season_event_id" };
  if (byEventId.length > 1) return { index: null, ambiguous: true, reason: "multiple_seasons_same_event_id" };
  if (contest.season.length === 1) return { index: 0, reason: "single_season_contest" };
  if (contest.periodic) {
    return { index: null, ambiguous: true, reason: "periodic_platform_multi_season_no_native_match" };
  }
  const proposed = event.fields.season;
  const samePhase = contest.season
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.phase === proposed.phase);
  if (samePhase.length === 1) return { index: samePhase[0].index, reason: "unique_phase" };
  const sameDates = contest.season
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        (!proposed.start || item.start === proposed.start) &&
        (!proposed.end || item.end === proposed.end) &&
        (proposed.date_confidence === "date_only" ||
          ((!proposed.start_time || item.start_time === proposed.start_time) &&
            (!proposed.end_time || item.end_time === proposed.end_time))),
    );
  if (sameDates.length === 1) return { index: sameDates[0].index, reason: "unique_dates" };
  return { index: null, ambiguous: true, reason: "no_unique_season_target" };
}

function diffSeason(contest, event, explicitIndex = null) {
  const proposedSeason = event.fields.season;
  if (!proposedSeason) return { diffs: [], targetIndex: null, heuristic: false, ambiguous: true, reason: "missing_season" };
  const target = resolveSeasonTarget(contest, event, explicitIndex);
  if (target.index === null) {
    return { diffs: [], targetIndex: null, heuristic: true, ambiguous: true, reason: target.reason };
  }
  const diffs = [];
  const season = contest.season[target.index];
  for (const field of ["start", "end"]) {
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
    for (const field of ["start_time", "end_time"]) {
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
  return { diffs, targetIndex: target.index, heuristic: false, ambiguous: false, reason: target.reason };
}

function diffEventAgainstContest(contest, event, explicitIndex = null) {
  const diffs = [];
  const seasonDiff = diffSeason(contest, event, explicitIndex);
  if (seasonDiff.ambiguous) {
    return { diffs, heuristic: true, ambiguous: true, reason: seasonDiff.reason, targetIndex: null };
  }
  diffs.push(...seasonDiff.diffs);
  let heuristic = seasonDiff.heuristic;
  const proposedUrl = event.url || event.fields.official_url;
  if (!contest.official_url && proposedUrl) {
    diffs.push({
      path: "official_url",
      current: null,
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
  return { diffs, heuristic, ambiguous: false, reason: seasonDiff.reason, targetIndex: seasonDiff.targetIndex };
}

function formatDiffCurrent(diff) {
  return diff.current === undefined ? null : diff.current;
}

function eventSeasonProposal(event) {
  const season = event.fields.season || {};
  return {
    phase: season.phase || "contest",
    start: season.start || null,
    end: season.end || null,
    start_time: season.start_time || null,
    end_time: season.end_time || null,
    event_id: event.event_id,
    date_confidence: season.date_confidence || "unknown",
  };
}

function newCandidateSlug(title, eventId, usedSlugs) {
  const base = slugifyTitle(title, eventId);
  let slug = base;
  if (usedSlugs.has(slug)) {
    const maxAttempts = usedSlugs.size + 2;
    let found = false;
    for (let counter = 1; counter <= maxAttempts; counter += 1) {
      const candidate = `${base}-${counter}`;
      if (!usedSlugs.has(candidate)) {
        slug = candidate;
        found = true;
        break;
      }
    }
    if (!found) {
      for (let counter = 1; counter <= 1000; counter += 1) {
        const candidate = slugifyTitle(`${title}-${counter}`, `${eventId}:${counter}`);
        if (!usedSlugs.has(candidate)) {
          slug = candidate;
          break;
        }
      }
    }
  }
  if (usedSlugs.has(slug)) return null;
  usedSlugs.add(slug);
  return slug;
}

function newCandidateFromEvent(event, usedSlugs, nowIso, pendingEntry) {
  const slug = newCandidateSlug(event.title, event.event_id, usedSlugs);
  const season = event.fields.season ? eventSeasonProposal(event) : null;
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
    source_blocked: event.source_blocked_only,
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
  const scheduleInfo = official.schedule_dates || null;
  const keyDates = (scheduleInfo?.effective_dates || official.key_dates || []).slice().sort();
  const rawDates = (scheduleInfo?.raw_dates || keyDates).slice().sort();
  const timezone = scheduleInfo?.timezone || null;
  const timezoneConfidence = scheduleInfo?.timezone_confidence || "none";
  const coversCatalog =
    catalogDates.length > 0 && catalogDates.every((date) => keyDates.includes(date));
  const allExtractedInCatalog =
    keyDates.length > 0 && keyDates.every((date) => catalogDates.includes(date));
  const ambiguousConversion = (scheduleInfo?.ambiguous_conversions || 0) > 0;
  let scheduleReview = null;
  if (keyDates.length > 0 && (!coversCatalog || ambiguousConversion)) {
    let reason = "schedule_dates_mismatch_review_only";
    if (ambiguousConversion && coversCatalog) {
      reason = "schedule_dates_timezone_or_time_ambiguous";
    } else if (ambiguousConversion) {
      reason = "schedule_dates_timezone_or_time_ambiguous";
    } else if (allExtractedInCatalog) reason = "schedule_dates_subset";
    else if (timezoneConfidence !== "explicit") {
      reason = "schedule_dates_timezone_unclear_or_mismatch";
    }
    scheduleReview = { reason };
  }
  const pageChanged = Boolean(outcome.pageChanged);
  const retained = outcome.status === "blocked" || outcome.status === "skipped";
  const fromSnapshot = retained || outcome.status === "not_modified";
  let maintainedPending = pageChanged || Boolean(scheduleReview);
  if (!maintainedPending && existingPending.firstSeenAt) {
    const onlyDates = Boolean(existingPending.only_dates);
    if (!onlyDates || scheduleReview) maintainedPending = true;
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
  const contextEvidence = truncateEvidence(
    (official.key_lines || []).join(" · ") || official.excerpt,
    200,
  );
  if (scheduleReview) {
    output.conflict.push({
      status: "conflict",
      kind: "official_schedule_review",
      field: "official_schedule_dates",
      slug: contest.slug,
      event_id: null,
      pending_key: pendingKey,
      review_only: true,
      apply_allowed: false,
      reason: scheduleReview.reason,
      timezone,
      timezone_offset_minutes: scheduleInfo?.timezone_offset_minutes ?? null,
      timezone_offsets: scheduleInfo?.timezone_offsets || [],
      timezone_confidence: timezoneConfidence,
      catalog_dates: catalogDates,
      observed_dates: keyDates,
      raw_observed_dates: rawDates,
      source_ids: [source.id],
      source_time: official.source_time,
      evidence: truncateEvidence(
        `${official.title} · ${scheduleReview.reason} · observed=${keyDates.join(",") || "none"} · catalog=${catalogDates.join(",")} · ${contextEvidence}`,
        220,
      ),
      proposed_diffs: [
        {
          path: "official.schedule_dates",
          current: catalogDates,
          proposed: keyDates,
          apply_allowed: false,
          review_only: true,
          note: "official schedule dates are a subset or timezone-ambiguous; do not overwrite the full season date set automatically",
          evidence: contextEvidence,
        },
      ],
      approval_required: true,
      approval_status: "not_applied",
      needs_ai_review: true,
      page_changed: pageChanged,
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
      only_dates: true,
      schedule_review: true,
    };
    return;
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
    proposed_diffs: [
      {
        path: "official_page.readable_text",
        current: pageChanged ? outcome.previousDigest || null : existingPending.digest || null,
        proposed: official.readable_digest,
        evidence: truncateEvidence(official.excerpt, 200),
      },
    ],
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
    only_dates: false,
    schedule_review: false,
  };
}

function findPlatformAggregates(contests, event) {
  const prefix = String(event.event_id || "").split(":")[0];
  let hostRule = null;
  let pathAllowed = null;
  if (prefix === "atcoder") {
    hostRule = "atcoder.jp";
    pathAllowed = (path) => path === "/" || path === "/contests";
  } else if (prefix === "ctftime") {
    hostRule = "ctftime.org";
    pathAllowed = (path) => path === "/" || path === "/events";
  } else {
    return [];
  }
  return contests.filter((contest) => {
    if (!contest.periodic || !contest.official_url) return false;
    try {
      const url = new URL(contest.official_url);
      const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
      const path = (url.pathname || "/").replace(/\/+$/, "") || "/";
      if (host !== hostRule || !pathAllowed(path)) return false;
      if (prefix === "atcoder") return true;
      return contest.official_url.includes("ctftime.org");
    } catch {
      return false;
    }
  });
}

function buildMatchIndexes(contests) {
  const contestUrlIndex = new Map();
  const seasonUrlIndex = new Map();
  const eventIndex = new Map();
  const add = (map, key, value) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };
  for (const contest of contests) {
    for (const url of [contest.official_url, ...contest.extra_links].filter(Boolean)) {
      add(contestUrlIndex, url, { slug: contest.slug, seasonIndex: null });
      const trusted = trustedPlatformEventId(url);
      if (trusted) add(eventIndex, trusted, { slug: contest.slug, seasonIndex: null });
    }
    contest.season.forEach((season, seasonIndex) => {
      if (season.event_id) {
        add(eventIndex, season.event_id, { slug: contest.slug, seasonIndex });
      }
      const noteUrls = [
        ...extractUrls(season.note_zh || ""),
        ...extractUrls(season.note_en || ""),
      ];
      for (const url of noteUrls) {
        add(seasonUrlIndex, url, { slug: contest.slug, seasonIndex });
        const trusted = trustedPlatformEventId(url);
        if (trusted) add(eventIndex, trusted, { slug: contest.slug, seasonIndex });
      }
    });
  }
  return { contestUrlIndex, seasonUrlIndex, eventIndex };
}

function eventMatchCandidates(event, indexes) {
  const out = [];
  const seen = new Set();
  const addList = (items, via) => {
    for (const item of items || []) {
      const key = `${item.slug}|${item.seasonIndex}|${via}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...item, via });
    }
  };
  addList(indexes.eventIndex.get(event.event_id), "event_id");
  for (const rawUrl of [event.url, event.fields.official_url].filter(Boolean)) {
    const canonical = canonicalUrl(rawUrl) || rawUrl;
    addList(indexes.seasonUrlIndex.get(canonical), "season_link");
    const trusted = trustedPlatformEventId(canonical);
    if (trusted) addList(indexes.eventIndex.get(trusted), "trusted_link");
    addList(indexes.contestUrlIndex.get(canonical), "contest_url");
  }
  return out;
}

function eventDateSignature(event) {
  const s = event.fields.season || {};
  return stableStringify({
    start: s.start || null,
    end: s.end || null,
    start_time: s.start_time || null,
    end_time: s.end_time || null,
  });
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
  const indexes = buildMatchIndexes(contests);

  const eventMap = new Map();
  for (const [sourceId, outcome] of outcomes.entries()) {
    const source = outcome.source;
    const entry = sourceEntries[sourceId] || null;
    if (source.kind === "official") continue;
    const usable =
      outcome.status === "ok" ||
      outcome.status === "not_modified" ||
      outcome.status === "skipped" ||
      outcome.status === "blocked";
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
          needs_ai_review: item.reason === "uncertain_time" || item.reason === "invalid_event_id",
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
      const fromBlockedSource = outcome.status === "blocked";
      const fromSkippedSource = outcome.status === "skipped";
      eventMap.get(eventId).push({
        ...observation,
        source_id: sourceId,
        from_blocked_source: fromBlockedSource,
        from_skipped_source: fromSkippedSource,
        from_retained_snapshot: fromBlockedSource || fromSkippedSource || outcome.status === "not_modified",
      });
    }
  }

  const events = new Map();
  for (const [eventId, items] of eventMap.entries()) {
    events.set(eventId, mergeEventObservations(eventId, items));
  }

  const resolved = new Map();
  for (const [eventId, event] of events.entries()) {
    const candidates = eventMatchCandidates(event, indexes);
    const slugs = [...new Set(candidates.map((item) => item.slug))].sort();
    if (slugs.length === 0) {
      resolved.set(eventId, { matched: false });
      continue;
    }
    if (slugs.length > 1) {
      resolved.set(eventId, { matched: true, ambiguousSlugs: slugs });
      continue;
    }
    const slug = slugs[0];
    const seasonIndices = [
      ...new Set(
        candidates
          .filter((item) => item.slug === slug && Number.isInteger(item.seasonIndex))
          .map((item) => item.seasonIndex),
      ),
    ].sort((a, b) => a - b);
    if (seasonIndices.length > 1) {
      resolved.set(eventId, { matched: true, slug, ambiguousSeason: true, seasonIndices });
      continue;
    }
    const explicitIndex = seasonIndices.length === 1 ? seasonIndices[0] : null;
    const contest = contestBySlug.get(slug);
    const target = resolveSeasonTarget(contest, event, explicitIndex);
    resolved.set(eventId, {
      matched: true,
      slug,
      targetIndex: target.index,
      explicitIndex,
      ambiguousSeason: target.index === null,
      seasonReason: target.reason,
      via: candidates.map((item) => item.via),
    });
  }

  const crossGroups = new Map();
  for (const [eventId, match] of resolved.entries()) {
    if (!match.matched || !match.slug || !Number.isInteger(match.targetIndex)) continue;
    const key = `${match.slug}\u0000${match.targetIndex}`;
    if (!crossGroups.has(key)) crossGroups.set(key, { slug: match.slug, targetIndex: match.targetIndex, events: [] });
    crossGroups.get(key).events.push(events.get(eventId));
  }
  const crossConflictEventIds = new Set();
  for (const group of crossGroups.values()) {
    if (group.events.length <= 1) continue;
    const signatures = new Set(group.events.map(eventDateSignature));
    if (signatures.size <= 1) continue;
    for (const event of group.events) crossConflictEventIds.add(event.event_id);
    const pendingKey = `conflict:${group.slug}:${group.targetIndex}`;
    const pendingEntry = pendingMeta[pendingKey] || {};
    output.conflict.push({
      status: "conflict",
      field: "season",
      slug: group.slug,
      season_index: group.targetIndex,
      event_id: null,
      pending_key: pendingKey,
      source_ids: [...new Set(group.events.flatMap((event) => event.source_ids))].sort(),
      source_time: group.events.map((event) => event.source_time).filter(Boolean).sort().at(-1) || null,
      evidence: truncateEvidence(
        `Cross-source observations disagree for ${group.slug} season[${group.targetIndex}]: ` +
          group.events
            .map((event) => `${event.event_id}=${event.fields.season?.start || "?"}..${event.fields.season?.end || "?"}`)
            .join("; "),
        220,
      ),
      proposed_diffs: group.events.map((event) => ({
        source_ids: event.source_ids,
        event_id: event.event_id,
        season_index: group.targetIndex,
        season: event.fields.season,
      })),
      approval_required: true,
      approval_status: "not_applied",
      needs_ai_review: true,
      from_retained_snapshot: group.events.some((event) => event.from_retained_snapshot),
      first_seen_at: pendingEntry.firstSeenAt || nowIso,
      last_seen_at: nowIso,
    });
    pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
  }

  const usedSlugs = new Set(contests.map((contest) => contest.slug));

  const pushSuggestion = ({ event, slug, targetSlugs, kind, reason, evidence }) => {
    const eventId = event.event_id;
    const pendingKey = `conflict:${eventId}`;
    const pendingEntry = pendingMeta[pendingKey] || {};
    const proposal = eventSeasonProposal(event);
    output.conflict.push({
      status: "conflict",
      kind: kind || "append_season_suggestion",
      field: "season",
      slug: slug || null,
      suggested_action: "append_season",
      suggested_target_slug: targetSlugs.length === 1 ? targetSlugs[0] : null,
      suggested_target_slugs: targetSlugs,
      event_id: eventId,
      pending_key: pendingKey,
      source_ids: event.source_ids,
      source_time: event.source_time,
      evidence: truncateEvidence(evidence || event.evidence, 220),
      reason,
      proposed_diffs: [
        {
          path: "season.append",
          current: null,
          proposed: proposal,
          note: "manual append suggestion; existing seasons and event IDs are not overwritten",
        },
      ],
      approval_required: true,
      approval_status: "not_applied",
      needs_ai_review: true,
      from_retained_snapshot: event.from_retained_snapshot,
      source_blocked: event.source_blocked_only,
      first_seen_at: pendingEntry.firstSeenAt || nowIso,
      last_seen_at: nowIso,
    });
    pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
  };

  for (const [eventId, event] of events.entries()) {
    const match = resolved.get(eventId) || { matched: false };
    if (event.conflicts.length > 0) {
      const pendingKey = `conflict:${eventId}`;
      const pendingEntry = pendingMeta[pendingKey] || {};
      output.conflict.push({
        status: "conflict",
        field: event.conflicts[0].field,
        slug: match.matched && match.slug ? match.slug : null,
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
    if (match.matched && match.ambiguousSlugs) {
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
        evidence: truncateEvidence(
          `${eventId} matches multiple catalog contests: ${match.ambiguousSlugs.join(", ")}`,
          200,
        ),
        proposed_diffs: [{ path: "slug", values: match.ambiguousSlugs }],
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
    if (match.matched && match.ambiguousSeason) {
      if (event.blocked_only && !(pendingMeta[eventId]?.firstSeenAt || pendingMeta[`conflict:${eventId}`]?.firstSeenAt)) continue;
      const targetSlugs = match.seasonIndices ? [match.slug] : [match.slug];
      pushSuggestion({
        event,
        slug: match.slug,
        targetSlugs,
        kind: "append_season_suggestion",
        reason: match.seasonReason || "no_unique_season_target",
        evidence:
          `${eventId} matched ${match.slug} but no unique season target (${match.seasonReason || "ambiguous"}); ` +
          "manual review should append/reschedule the intended season without overwriting existing IDs",
      });
      continue;
    }
    if (match.matched && match.slug && Number.isInteger(match.targetIndex)) {
      if (crossConflictEventIds.has(eventId)) continue;
      const slug = match.slug;
      const contest = contestBySlug.get(slug);
      const diff = diffEventAgainstContest(contest, event, match.targetIndex);
      if (diff.diffs.length > 0) {
        const pendingKey = eventId;
        const pendingEntry = pendingMeta[pendingKey] || {};
        output.changed.push({
          status: "changed",
          slug,
          season_index: match.targetIndex,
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
          source_blocked: event.source_blocked_only,
          first_seen_at: pendingEntry.firstSeenAt || nowIso,
          last_seen_at: nowIso,
        });
        pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: pendingEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
      } else if (!event.blocked_only) {
        output.unchanged.push({
          status: "unchanged",
          slug,
          season_index: match.targetIndex,
          event_id: eventId,
          source_ids: event.source_ids,
          source_time: event.source_time,
          evidence: event.evidence,
          from_cached_preview: Boolean(output.fromCachedPreview) || undefined,
          from_retained_snapshot: event.from_retained_snapshot,
        });
      }
      continue;
    }
    if (match.matched) continue;

    const aggregates = findPlatformAggregates(contests, event);
    if (aggregates.length > 0) {
      if (event.blocked_only && !(pendingMeta[eventId]?.firstSeenAt || pendingMeta[`conflict:${eventId}`]?.firstSeenAt)) continue;
      pushSuggestion({
        event,
        slug: aggregates.length === 1 ? aggregates[0].slug : null,
        targetSlugs: aggregates.map((contest) => contest.slug).sort(),
        kind: "append_season_suggestion",
        reason: "periodic_platform_without_native_event_id_or_link",
        evidence:
          `${eventId} has no native event_id or trusted link match; suggest manual append to periodic platform record ` +
          `${aggregates.map((contest) => contest.slug).join(", ")} instead of creating a duplicate contest`,
      });
      continue;
    }

    if (event.blocked_only && !pendingMeta[eventId]?.firstSeenAt) continue;
    const pendingKey = eventId;
    const pendingEntry = pendingMeta[pendingKey] || {};
    const candidate = newCandidateFromEvent(event, usedSlugs, nowIso, pendingEntry);
    if (!candidate) {
      const conflictKey = `conflict:${eventId}`;
      const conflictEntry = pendingMeta[conflictKey] || {};
      output.conflict.push({
        status: "conflict",
        field: "slug",
        slug: null,
        event_id: eventId,
        pending_key: conflictKey,
        source_ids: event.source_ids,
        source_time: event.source_time,
        evidence: truncateEvidence(`${eventId} could not allocate a unique candidate slug`, 180),
        proposed_diffs: [],
        approval_required: true,
        approval_status: "not_applied",
        needs_ai_review: true,
        first_seen_at: conflictEntry.firstSeenAt || nowIso,
        last_seen_at: nowIso,
      });
      pendingMeta[conflictKey] = { ...conflictEntry, firstSeenAt: conflictEntry.firstSeenAt || nowIso, lastSeenAt: nowIso };
      continue;
    }
    candidate.pending_key = pendingKey;
    output.new.push(candidate);
    pendingMeta[pendingKey] = { ...pendingEntry, firstSeenAt: candidate.first_seen_at, lastSeenAt: nowIso };
  }
}

function selectionScore(entry, contestBySlug, nowMs) {
  let high = 0;
  let prize = 0;
  let dateMs = Number.POSITIVE_INFINITY;
  const today = shanghaiDayIndex(nowMs);
  const contest = entry.slug ? contestBySlug.get(entry.slug) : null;
  if (contest) {
    if (contestIsUrgentOrPeriodic(contest, nowMs)) high = 1;
    if (Number.isFinite(contest.prize_usd)) prize = Math.max(prize, contest.prize_usd);
    for (const season of contest.season) {
      for (const date of [season.start, season.end]) {
        const day = dateToDayIndex(date);
        if (day !== null) {
          if (Math.abs(day - today) <= 7) high = 1;
          dateMs = Math.min(dateMs, Date.parse(`${date}T00:00:00Z`));
        }
      }
    }
  }
  const proposed = entry.proposed;
  if (proposed) {
    if (Number.isFinite(proposed.prize_usd)) prize = Math.max(prize, proposed.prize_usd);
    for (const season of proposed.season || []) {
      for (const date of [season.start, season.end]) {
        const day = dateToDayIndex(date);
        if (day !== null) {
          if (Math.abs(day - today) <= 7) high = 1;
          dateMs = Math.min(dateMs, Date.parse(`${date}T00:00:00Z`));
        }
      }
    }
  }
  return {
    high,
    isNew: entry.status === "new" ? 1 : 0,
    prize,
    dateMs,
    id: entry.event_id || entry.slug || "",
  };
}

function applyObservationCapacity({
  output,
  contests,
  allSources,
  outcomes,
  state,
  priorPendingKeys,
  maxItems,
  nowMs,
  planOnly,
}) {
  const contestBySlug = new Map(contests.map((contest) => [contest.slug, contest]));
  const nonOfficialIds = new Set(
    allSources
      .filter((source) => source.kind !== "official" && !source.unsupportedReason)
      .map((source) => source.id),
  );
  const kept = { new: [], unchanged: [] };
  const groups = new Map();
  const droppedPending = [];
  for (const type of ["new", "unchanged"]) {
    for (const entry of output[type]) {
      const entrySourceIds = (entry.source_ids || []).filter((id) => nonOfficialIds.has(id)).sort();
      if (entrySourceIds.length === 0) {
        kept[type].push(entry);
        continue;
      }
      const healthyIds = entrySourceIds.filter((id) =>
        ["ok", "not_modified"].includes(outcomes.get(id)?.status),
      );
      const priorPending = Boolean(entry.pending_key && priorPendingKeys.has(entry.pending_key));
      if (healthyIds.length === 0) {
        if (priorPending) {
          kept[type].push(entry);
        }
        continue;
      }
      const sourceId = healthyIds[0];
      if (!groups.has(sourceId)) groups.set(sourceId, []);
      groups.get(sourceId).push({ type, entry, priorPending });
    }
  }
  for (const [sourceId, items] of groups.entries()) {
    const sorted = [...items].sort((a, b) => {
      const sa = selectionScore(a.entry, contestBySlug, nowMs);
      const sb = selectionScore(b.entry, contestBySlug, nowMs);
      if (sa.high !== sb.high) return sb.high - sa.high;
      if (sa.isNew !== sb.isNew) return sb.isNew - sa.isNew;
      if (sa.prize !== sb.prize) return sb.prize - sa.prize;
      if (sa.dateMs !== sb.dateMs) return sa.dateMs - sb.dateMs;
      return sa.id.localeCompare(sb.id);
    });
    const storedEntry = state.sources[sourceId];
    const cursor = storedEntry?.selection_cursor
      ? ((Number(storedEntry.selection_cursor) % sorted.length) + sorted.length) % sorted.length
      : 0;
    const budget = maxItems;
    const selectedIndexes = new Set();
    let nextCursor = 0;
    if (sorted.length <= budget) {
      for (let index = 0; index < sorted.length; index += 1) selectedIndexes.add(index);
      nextCursor = 0;
    } else {
      for (let offset = 0; offset < budget; offset += 1) {
        selectedIndexes.add((cursor + offset) % sorted.length);
      }
      nextCursor = (cursor + budget) % sorted.length;
    }
    if (!planOnly && storedEntry) {
      storedEntry.selection_cursor = nextCursor;
    }
    const dropped = [];
    sorted.forEach((item, index) => {
      if (selectedIndexes.has(index)) {
        kept[item.type].push(item.entry);
      } else {
        dropped.push(item);
        if (item.priorPending) droppedPending.push(item.entry);
      }
    });
    if (dropped.length > 0) {
      const droppedPendingCount = dropped.filter((item) => item.priorPending).length;
      output.skipped.push({
        kind: "observation",
        source_id: sourceId,
        reason: "item_cap",
        count: dropped.length,
        total: sorted.length,
        selected: sorted.length - dropped.length,
        rotated: true,
        max_items: budget,
        pending_deferred: droppedPendingCount,
        sample_event_ids: dropped
          .slice(0, 5)
          .map((item) => item.entry.event_id || item.entry.slug)
          .filter(Boolean),
        needs_ai_review: false,
      });
    }
  }
  output.new = kept.new;
  output.unchanged = kept.unchanged;
  return { droppedPending };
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
    ...output.skipped,
  ].filter((item) => item.needs_ai_review).length;
  return {
    sources_total: sources.length,
    sources_due: output.due.length,
    sources_fetched: sourceStatus.filter((item) => item.fetched).length,
    sources_ok: sourceStatus.filter((item) => item.status === "ok").length,
    sources_not_modified: sourceStatus.filter((item) => item.status === "not_modified").length,
    sources_blocked: sourceStatus.filter((item) => item.status === "blocked").length,
    sources_skipped: sourceStatus.filter((item) => item.status === "skipped").length,
    sources_invalidated: sourceStatus.filter((item) => item.invalidated_cache).length,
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
        cadence: item.cadence,
        cadence_reason: item.cadence_reason,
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
          cadence: item.cadence,
          cadence_reason: item.cadence_reason,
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
          cadence: item.cadence || null,
          manual_review: Boolean(item.manual_review),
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
        let entry = existingEntry ? { ...existingEntry } : null;
        const dynamicUrlChanged = Boolean(
          source.dynamicUrl && entry && entry.url && entry.url !== source.url,
        );
        if (dynamicUrlChanged) {
          // Rolling API query windows must not reuse validators from a previous URL.
          entry = { ...entry, url: source.url, etag: null, lastModified: null };
        }
        const validators =
          entry && !dynamicUrlChanged && (entry.etag || entry.lastModified)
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
              url: source.url,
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
              url: source.url,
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
              url: source.url,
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
              url: source.url,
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
              coverage: parsed.coverage || null,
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
            url: source.url,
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
          priority: item.priority,
          cadence: item.cadence,
          cadence_reason: item.cadence_reason,
          invalidated_cache: Boolean(item.invalidated),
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
          coverage: outcome.coverage || null,
          coverage_complete: outcome.coverage ? outcome.coverage.complete : null,
        });
        if (outcome.coverage && outcome.coverage.complete === false) {
          output.skipped.push({
            kind: "source",
            source_id: source.id,
            reason: "source_limit_reached",
            limit: outcome.coverage.limit,
            returned: outcome.coverage.returned,
            uncovered: outcome.coverage.uncovered || "at_least_limit_returned",
            needs_ai_review: true,
          });
        }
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
          cadence: item.cadence || null,
          manual_review: Boolean(item.manual_review),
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
    const priorPending = state.pending && typeof state.pending === "object" ? state.pending : {};
    const priorPendingKeys = new Set(Object.keys(priorPending));
    const pendingMeta = {};
    for (const [key, value] of Object.entries(priorPending)) {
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
    const capacity = applyObservationCapacity({
      output,
      contests,
      allSources,
      outcomes,
      state,
      priorPendingKeys,
      maxItems,
      nowMs,
      planOnly,
    });
    const pendingReport = [];
    const seenPending = new Set();
    const droppedPendingSet = new Set(capacity.droppedPending);
    for (const entry of [
      ...output.changed,
      ...output.conflict,
      ...output.new,
      ...capacity.droppedPending,
    ]) {
      if (entry.status === "unchanged") continue;
      const key = entry.pending_key || entry.event_id || (entry.kind === "official" ? `official:${entry.slug}` : null);
      if (!key || seenPending.has(key)) continue;
      seenPending.add(key);
      pendingReport.push({
        pending_key: key,
        status: entry.status,
        kind: entry.kind || "feed",
        slug: entry.slug || null,
        event_id: entry.event_id || null,
        source_ids: entry.source_ids || [],
        first_seen_at: entry.first_seen_at || null,
        last_seen_at: entry.last_seen_at || null,
        evidence: truncateEvidence(entry.evidence || "", 160),
        in_current_window: !droppedPendingSet.has(entry),
      });
    }
    const nextPending = {};
    for (const entry of [
      ...output.changed,
      ...output.new,
      ...output.conflict,
      ...capacity.droppedPending,
    ]) {
      const key = entry.pending_key || entry.event_id;
      if (!key) continue;
      const stored = pendingMeta[key] || priorPending[key] || {};
      nextPending[key] = {
        ...stored,
        firstSeenAt: entry.first_seen_at || stored.firstSeenAt,
        lastSeenAt: entry.last_seen_at || stored.lastSeenAt,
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
        official_cadence: "shanghai_calendar_day_tiers: daily(periodic/no-date/±7d), every_2_days(8-30d), weekly(31d+)",
        retries_per_source: 1,
        backoff_hours: [24, 48, 72],
        stop_on_http_403_429: "72h",
        full_pages_sent_to_model: false,
        evidence_mode: "short_excerpt_and_field_diffs_only",
      },
      input_digest: digestValue(contests),
      input_contests: contests.length,
      summary: {
        ...summarize({
          sources: allSources,
          sourceStatus,
          output,
          httpRequests,
          retries,
          bytes,
          cacheInfo,
        }),
        pending: pendingReport.length,
        pending_rotated: capacity.droppedPending.length,
        incomplete_sources: sourceStatus.filter((item) => item.coverage_complete === false).length,
      },
      due: output.due,
      skipped: output.skipped,
      changed: output.changed,
      new: output.new,
      conflict: output.conflict,
      blocked: output.blocked,
      unchanged: output.unchanged,
      pending: pendingReport,
      manual_verification: {
        unsupported_http_official_sites: [
          ...new Set([
            ...contests
              .filter((contest) => typeof contest.official_url === "string" && contest.official_url.startsWith("http://"))
              .map((contest) => contest.slug),
            ...allSources
              .filter((source) => source.unsupportedReason === "unsupported_http_official")
              .flatMap((source) => source.slugs || [source.slug])
              .filter(Boolean),
          ]),
        ].sort(),
        scope: [
          "http:// official sites are not fetched; provide https or verify manually",
          "JS-rendered/anti-bot/login/paywalled/region-restricted pages are blocked, never bypassed",
          "Non-HTML official resources (PDF/images/video) and sites outside the trusted source registry require manual check",
          "Uncertain times, parse failures, HTTP 403/429/5xx and empty-response guards keep the last trusted snapshot",
          "Events without native event_id or unique trusted link match are never force-merged; append-season suggestions require manual review",
          "Items omitted by item_cap rotation or source_limit_reached remain in cache/pending and need follow-up review",
        ],
      },
      approval_flow: {
        mode: "proposal_only",
        applied: false,
        human_approval_required: true,
        old_values_included: "proposed_diffs[].current",
        recheck_before_write: [
          "review proposed_diffs current/proposed values and source_time evidence",
          "re-verify changed dates/prizes on the official page or trusted source before applying",
          "apply through the existing admin approval workflow; this CLI never writes contests or verified_at",
        ],
      },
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
