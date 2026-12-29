import {
  canonicalUrl,
  decodeHtmlEntities,
  digestValue,
  isValidEventId,
  parseEnglishDate,
  parseOffsetDateTime,
  parseOffsetToShanghai,
  parseStrictDate,
  shanghaiPartsFromInstant,
  stripTags,
  truncateEvidence,
} from "./util.mjs";

export const SOURCE_CONFIG_VERSION = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export const TRUSTED_SOURCES = [
  {
    id: "hackathon-tracker-new",
    url: "https://hackathontracker.com/feeds/new.xml",
    kind: "hackathon-rss",
    configVersion: SOURCE_CONFIG_VERSION,
    accept: "application/rss+xml, application/xml, text/xml;q=0.9",
  },
  {
    id: "hackathon-tracker-best-odds",
    url: "https://hackathontracker.com/feeds/best-odds.xml",
    kind: "hackathon-rss",
    configVersion: SOURCE_CONFIG_VERSION,
    accept: "application/rss+xml, application/xml, text/xml;q=0.9",
  },
  {
    id: "atcoder-upcoming",
    url: "https://atcoder.jp/contests/",
    kind: "atcoder",
    configVersion: SOURCE_CONFIG_VERSION,
    accept: "text/html, application/xhtml+xml;q=0.9",
  },
  {
    id: "ctftime-events",
    kind: "ctftime",
    configVersion: SOURCE_CONFIG_VERSION,
    dynamicUrl: true,
    queryLimit: 100,
    accept: "application/json",
    urlFor(nowMs) {
      const dayStart = Math.floor(nowMs / DAY_MS) * DAY_MS;
      const start = Math.floor((dayStart - DAY_MS) / 1000);
      const finish = Math.floor((dayStart + 30 * DAY_MS) / 1000);
      return `https://ctftime.org/api/v1/events/?limit=100&start=${start}&finish=${finish}`;
    },
  },
];

export function buildSourceList({ nowMs, official = false, contests = [] }) {
  const sources = TRUSTED_SOURCES.map((source) => ({
    ...source,
    url: typeof source.urlFor === "function" ? source.urlFor(nowMs) : source.url,
    trusted: true,
  }));
  if (official) {
    const seenUrls = new Map();
    for (const source of sources) {
      const key = canonicalUrl(source.url) || source.url;
      seenUrls.set(key, source);
    }
    for (const contest of [...contests].sort((a, b) => a.slug.localeCompare(b.slug))) {
      const fetchUrl = contest.fetch_url || contest.official_url;
      if (!fetchUrl) continue;
      const canonicalKey = canonicalUrl(fetchUrl) || fetchUrl;
      const existing = seenUrls.get(canonicalKey);
      if (existing) {
        if (existing.kind === "official") {
          if (!existing.slugs.includes(contest.slug)) existing.slugs.push(contest.slug);
        } else {
          existing.officialAliasSlugs = [
            ...new Set([...(existing.officialAliasSlugs || []), contest.slug]),
          ];
        }
        continue;
      }
      const isHttps = fetchUrl.startsWith("https://");
      const source = {
        id: `official:${contest.slug}`,
        url: fetchUrl,
        kind: "official",
        configVersion: SOURCE_CONFIG_VERSION,
        accept: "text/html, application/xhtml+xml;q=0.9, text/plain;q=0.5",
        slug: contest.slug,
        slugs: [contest.slug],
        trusted: true,
        ...(isHttps ? {} : { unsupportedReason: "unsupported_http_official" }),
      };
      seenUrls.set(canonicalKey, source);
      sources.push(source);
    }
  }
  return sources;
}

function tagText(block, tag) {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  return match ? decodeHtmlEntities(match[1]).trim() : "";
}

function parseRssHackathons(body, { sourceId }) {
  const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
  if (!/<rss\b/i.test(text) || !/<channel\b/i.test(text)) {
    const looksHtml = /<!doctype html|<html\b/i.test(text);
    return {
      ok: false,
      reason: looksHtml ? "html_instead_of_rss" : "parse_error",
      evidence: truncateEvidence(stripTags(text), 160),
    };
  }
  const itemBlocks = [...text.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((match) => match[0]);
  const observations = [];
  const uncertain = [];
  for (const block of itemBlocks) {
    const title = tagText(block, "title");
    const linkRaw = tagText(block, "link");
    const guid = tagText(block, "guid");
    const pubDate = tagText(block, "pubDate");
    const description = tagText(block, "description");
    const nativeId = guid || linkRaw;
    if (!title || !nativeId) {
      uncertain.push({
        event_id: null,
        native_id: nativeId || null,
        title: title || null,
        reason: "missing_title_or_id",
        evidence: truncateEvidence(block, 160),
      });
      continue;
    }
    const eventId = `hackathontracker:${nativeId}`;
    if (!isValidEventId(eventId)) {
      uncertain.push({
        event_id: null,
        native_id: nativeId,
        title,
        reason: "invalid_event_id",
        evidence: truncateEvidence(`${title} · guid=${nativeId}`, 160),
      });
      continue;
    }
    const link = canonicalUrl(linkRaw);
    const closesMatch = /Closes\s+([A-Za-z]{3,9}\.?\s+\d{1,2},\s*\d{4})/i.exec(description);
    const closes = closesMatch ? parseEnglishDate(closesMatch[1]) : null;
    const prizeMatch = /\$([\d,]+(?:\.\d+)?)\s+in prizes/i.exec(description);
    const prize = prizeMatch ? Number(prizeMatch[1].replace(/,/g, "")) : null;
    const pubInstant = pubDate ? new Date(pubDate) : null;
    const sourceTime =
      pubInstant && !Number.isNaN(pubInstant.getTime())
        ? pubInstant.toISOString()
        : pubDate || null;
    if (!closes) {
      uncertain.push({
        event_id: eventId,
        native_id: nativeId,
        title,
        reason: "uncertain_time",
        evidence: truncateEvidence(description || block, 180),
        source_time: sourceTime,
      });
      continue;
    }
    const fields = {
      name_zh: title,
      official_url: link,
      prize_usd: Number.isFinite(prize) ? prize : null,
      season: {
        phase: "registration",
        start: null,
        end: closes,
        event_id: eventId,
        date_confidence: "date_only",
      },
    };
    observations.push({
      event_id: eventId,
      native_id: nativeId,
      source_id: sourceId,
      title,
      url: link,
      fields,
      warnings: link ? [] : ["unsafe_or_invalid_link"],
      evidence: truncateEvidence(
        `${title} · ${description || closes}${link ? ` · ${link}` : ""}`,
        220,
      ),
      source_time: sourceTime,
    });
  }
  return {
    ok: true,
    observations,
    uncertain,
    skipped_items: [],
    item_count: itemBlocks.length,
    digest: digestValue(observations.map((item) => ({ event_id: item.event_id, fields: item.fields, url: item.url }))),
  };
}

function parseAtCoder(body, { sourceId }) {
  const html = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
  const startIndex = html.search(/id=["']contest-table-upcoming["']/i);
  if (startIndex < 0) {
    const readable = stripTags(html).replace(/\s+/g, " ").trim();
    const shellLike =
      /enable javascript|requires javascript|noscript/i.test(html) || readable.length < 200;
    return {
      ok: false,
      reason: shellLike ? "js_shell" : "parse_error",
      evidence: truncateEvidence(readable, 160),
    };
  }
  const rest = html.slice(startIndex);
  const endMarker = rest.search(/id=["']contest-table-(daily|recent)["']/i);
  const section = endMarker > 0 ? rest.slice(0, endMarker) : rest;
  const rows = [...section.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  const observations = [];
  const uncertain = [];
  for (const row of rows) {
    const linkMatch = /<a\s+href=["']\/contests\/([^"'?#/]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(row);
    if (!linkMatch) continue;
    const nativeId = linkMatch[1];
    const title = decodeHtmlEntities(stripTags(linkMatch[2])).replace(/\s+/g, " ").trim();
    const eventId = `atcoder:${nativeId}`;
    if (!isValidEventId(eventId)) {
      uncertain.push({
        event_id: null,
        native_id: nativeId,
        title: title || null,
        reason: "invalid_event_id",
        evidence: truncateEvidence(`${title} · ${nativeId}`, 160),
      });
      continue;
    }
    const timeMatch = /<time\b[^>]*>([\s\S]*?)<\/time>/i.exec(row);
    const rawTime = timeMatch ? decodeHtmlEntities(stripTags(timeMatch[1])).trim() : "";
    const start = parseOffsetToShanghai(rawTime);
    const durationMatch = /<td[^>]*>\s*(\d{2}):(\d{2})\s*<\/td>/i.exec(row);
    if (!start || !durationMatch) {
      uncertain.push({
        event_id: eventId,
        native_id: nativeId,
        title: title || null,
        reason: "uncertain_time",
        evidence: truncateEvidence(`${title} ${rawTime} ${durationMatch ? durationMatch[0] : ""}`, 180),
      });
      continue;
    }
    const hours = Number(durationMatch[1]);
    const minutes = Number(durationMatch[2]);
    const instant = parseOffsetDateTime(rawTime);
    if (!instant || minutes > 59 || hours > 48) {
      uncertain.push({
        event_id: eventId,
        native_id: nativeId,
        title: title || null,
        reason: "uncertain_time",
        evidence: truncateEvidence(`${title} ${rawTime}`, 180),
      });
      continue;
    }
    const endInstant = new Date(instant.getTime() + (hours * 60 + minutes) * 60 * 1000);
    const end = shanghaiPartsFromInstant(endInstant);
    const url = `https://atcoder.jp/contests/${nativeId}`;
    observations.push({
      event_id: eventId,
      native_id: nativeId,
      source_id: sourceId,
      title,
      url,
      fields: {
        name_zh: title,
        official_url: url,
        season: {
          phase: "contest",
          start: start.date,
          end: end.date,
          start_time: start.time,
          end_time: end.time,
          event_id: eventId,
          date_confidence: "exact",
        },
      },
      warnings: [],
      evidence: truncateEvidence(
        `${title} · source ${rawTime} -> Asia/Shanghai ${start.date} ${start.time}-${end.time}`,
        220,
      ),
      source_time: rawTime,
    });
  }
  if (observations.length === 0 && uncertain.length === 0) {
    return {
      ok: false,
      reason: "empty_table",
      evidence: "AtCoder upcoming table had no parseable rows",
    };
  }
  return {
    ok: true,
    observations,
    uncertain,
    skipped_items: [],
    item_count: rows.length,
    digest: digestValue(observations.map((item) => ({ event_id: item.event_id, fields: item.fields }))),
  };
}

function parseCtftime(body, { sourceId, queryLimit }) {
  const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return {
      ok: false,
      reason: /<!doctype html|<html\b/i.test(text) ? "html_instead_of_json" : "parse_error",
      evidence: truncateEvidence(stripTags(text), 160),
    };
  }
  if (!Array.isArray(data)) {
    return { ok: false, reason: "parse_error", evidence: "CTFtime response was not an array" };
  }
  const observations = [];
  const uncertain = [];
  for (const event of data) {
    if (!event || typeof event !== "object") continue;
    const id = event.id;
    const title = typeof event.title === "string" ? event.title.trim() : "";
    if (id === undefined || id === null || !title) {
      uncertain.push({
        event_id: id !== undefined && id !== null ? `ctftime:${id}` : null,
        native_id: id ?? null,
        title: title || null,
        reason: "missing_title_or_id",
        evidence: truncateEvidence(JSON.stringify(event), 160),
      });
      continue;
    }
    const eventId = `ctftime:${id}`;
    if (!isValidEventId(eventId)) {
      uncertain.push({
        event_id: null,
        native_id: String(id),
        title,
        reason: "invalid_event_id",
        evidence: truncateEvidence(`${title} · id=${id}`, 160),
      });
      continue;
    }
    const start = parseOffsetToShanghai(event.start);
    const end = parseOffsetToShanghai(event.finish);
    if (!start || !end || end.utc < start.utc) {
      uncertain.push({
        event_id: eventId,
        native_id: String(id),
        title,
        reason: "uncertain_time",
        evidence: truncateEvidence(`${title} start=${event.start} finish=${event.finish}`, 180),
      });
      continue;
    }
    const url = canonicalUrl(event.ctftime_url) || `https://ctftime.org/event/${id}/`;
    observations.push({
      event_id: eventId,
      native_id: String(id),
      source_id: sourceId,
      title,
      url,
      fields: {
        name_zh: title,
        official_url: url,
        season: {
          phase: "contest",
          start: start.date,
          end: end.date,
          start_time: start.time,
          end_time: end.time,
          event_id: eventId,
          date_confidence: "exact",
        },
      },
      warnings: [],
      evidence: truncateEvidence(
        `${title} · UTC ${event.start}..${event.finish} -> Asia/Shanghai ${start.date} ${start.time}-${end.date} ${end.time}`,
        220,
      ),
      source_time: typeof event.start === "string" ? event.start : null,
    });
  }
  const limit = Number(queryLimit) > 0 ? Number(queryLimit) : null;
  const coverage = limit
    ? {
        limit,
        returned: data.length,
        complete: data.length < limit,
        uncovered: data.length < limit ? null : "at_least_limit_returned",
      }
    : null;
  return {
    ok: true,
    observations,
    uncertain,
    skipped_items: [],
    item_count: data.length,
    coverage,
    digest: digestValue(observations.map((item) => ({ event_id: item.event_id, fields: item.fields }))),
  };
}

function extractReadable(html) {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeHtmlEntities(stripTags(titleMatch[1])).replace(/\s+/g, " ").trim() : "";
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, "\n")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "\n")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "\n")
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/table)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const text = decodeHtmlEntities(cleaned)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return { title, text };
}

const MONTH_NAME_MAP = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const OFFICIAL_NEGATIVE_RE =
  /(\bnews\b|\bblog\b|\barticle\b|\bposted\b|\bpublished\b|\bupdated\b|last\s+modified|copyright|©|all\s+rights\s+reserved|press\s+release|\barchive\b)/i;
const OFFICIAL_SCHEDULE_RE =
  /(\b(?:deadline|deadlines|due|closes?|closing|opens?|opening|starts?|starting|begins?|beginning|ends?|ending|submission|submissions|submit|registration|phase|phases|timeline|schedule|milestone|milestones|period|window|important\s+dates?|contest\s+dates?|competition\s+dates?|event\s+dates?|key\s+dates?)\b|报名|截止|开始|结束|赛程|比赛日期|阶段|提交|时间安排|重要日期)/i;
const OFFICIAL_END_RE =
  /(deadline|deadlines|\bdue\b|closes?|closing|ends?|ending|submission|submissions|submit|until|through|report\s+and\s+code)/i;
const OFFICIAL_START_RE =
  /(opens?|opening|starts?|starting|begins?|beginning|\bfrom\b)/i;
const OFFICIAL_RANGE_RE = /^[\s]*(?:–|—|-|to|until|through)[\s]*$/i;

function extractDateTokens(line) {
  const tokens = [];
  const monthNames = Object.keys(MONTH_NAME_MAP).join("|");
  const numericRe = /\b(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/g;
  for (const match of line.matchAll(numericRe)) {
    const month = String(Number(match[2])).padStart(2, "0");
    const day = String(Number(match[3])).padStart(2, "0");
    const date = parseStrictDate(`${match[1]}-${month}-${day}`);
    if (date) {
      tokens.push({ index: match.index, end: match.index + match[0].length, date, raw: match[0] });
    }
  }
  const monthFirstRe = new RegExp(
    `\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`,
    "gi",
  );
  for (const match of line.matchAll(monthFirstRe)) {
    const month = MONTH_NAME_MAP[match[1].toLowerCase()];
    const day = String(Number(match[2])).padStart(2, "0");
    const date = month ? parseStrictDate(`${match[3]}-${String(month).padStart(2, "0")}-${day}`) : null;
    if (date) {
      tokens.push({ index: match.index, end: match.index + match[0].length, date, raw: match[0] });
    }
  }
  const dayFirstRe = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})\\.?,?\\s+(20\\d{2})\\b`,
    "gi",
  );
  for (const match of line.matchAll(dayFirstRe)) {
    const month = MONTH_NAME_MAP[match[2].toLowerCase()];
    const day = String(Number(match[1])).padStart(2, "0");
    const date = month ? parseStrictDate(`${match[3]}-${String(month).padStart(2, "0")}-${day}`) : null;
    if (date) {
      tokens.push({ index: match.index, end: match.index + match[0].length, date, raw: match[0] });
    }
  }
  const sorted = tokens.sort((a, b) => a.index - b.index || b.end - a.end);
  const deduped = [];
  for (const token of sorted) {
    const previous = deduped[deduped.length - 1];
    if (previous && token.index < previous.end) continue;
    deduped.push(token);
  }
  return deduped;
}

function detectOfficialTimezone(text) {
  if (/\b(?:anywhere\s+on\s+earth|AoE)\b/i.test(text) || /UTC\s*[−\-–]\s*12\b/i.test(text)) {
    return { id: "AoE", offset_minutes: -720, confidence: "explicit" };
  }
  if (/\bAsia\/Shanghai\b|北京时间|UTC\s*\+\s*8\b/i.test(text)) {
    return { id: "Asia/Shanghai", offset_minutes: 480, confidence: "explicit" };
  }
  if (/\b(?:UTC|GMT)\b/i.test(text)) {
    return { id: "UTC", offset_minutes: 0, confidence: "explicit" };
  }
  return { id: null, offset_minutes: null, confidence: "none" };
}

function addDaysToDate(date, days) {
  const ms = Date.parse(`${date}T00:00:00Z`) + days * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function extractOfficialSchedule(text) {
  const timezone = detectOfficialTimezone(text);
  const lines = text.split("\n");
  const records = [];
  const contextLines = [];
  const seenContexts = new Set();
  const addContext = (line) => {
    const clean = truncateEvidence(line, 160);
    if (!clean || seenContexts.has(clean)) return;
    seenContexts.add(clean);
    if (contextLines.length < 8) contextLines.push(clean);
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const previous = (lines[i - 1] || "").trim();
    const next = (lines[i + 1] || "").trim();
    const lineNegative = OFFICIAL_NEGATIVE_RE.test(line);
    const hasKeyword = OFFICIAL_SCHEDULE_RE.test(line);
    const neighborKeyword =
      (!OFFICIAL_NEGATIVE_RE.test(previous) && OFFICIAL_SCHEDULE_RE.test(previous)) ||
      (!OFFICIAL_NEGATIVE_RE.test(next) && OFFICIAL_SCHEDULE_RE.test(next));
    if (lineNegative && !hasKeyword) continue;
    if (!hasKeyword && !neighborKeyword) continue;
    const rawTokens = extractDateTokens(line);
    const tokens = [];
    for (const token of rawTokens) {
      const beforeMatch = line.slice(0, token.index);
      const clauseStart = Math.max(
        beforeMatch.lastIndexOf("."),
        beforeMatch.lastIndexOf(";"),
        beforeMatch.lastIndexOf("|"),
      );
      const beforeClause = line.slice(clauseStart + 1, token.index);
      const afterText = line.slice(token.end);
      const clauseEndCandidates = [".", ";", "|"]
        .map((mark) => afterText.indexOf(mark))
        .filter((index) => index >= 0);
      const clauseEnd = clauseEndCandidates.length > 0 ? Math.min(...clauseEndCandidates) : afterText.length;
      const clauseAfter = afterText.slice(0, clauseEnd);
      if (OFFICIAL_NEGATIVE_RE.test(`${beforeClause}${token.raw}${clauseAfter}`)) continue;
      tokens.push(token);
    }
    if (tokens.length > 0 || hasKeyword) addContext(line);
    if (tokens.length === 0) continue;
    const windowText = `${previous} ${line} ${next}`;
    const windowHasEnd = OFFICIAL_END_RE.test(windowText);
    for (let t = 0; t < tokens.length; t += 1) {
      const token = tokens[t];
      const previousToken = tokens[t - 1];
      const nextToken = tokens[t + 1];
      const beforeClauseMatch = line.slice(0, token.index);
      const clauseStart = Math.max(
        beforeClauseMatch.lastIndexOf("."),
        beforeClauseMatch.lastIndexOf(";"),
        beforeClauseMatch.lastIndexOf("|"),
      );
      const beforeClause = line.slice(clauseStart + 1, token.index);
      const betweenPrev = previousToken
        ? line.slice(previousToken.end, token.index)
        : "";
      const betweenNext = nextToken ? line.slice(token.end, nextToken.index) : "";
      const inRangeWithPrev = previousToken && OFFICIAL_RANGE_RE.test(betweenPrev);
      const inRangeWithNext = nextToken && OFFICIAL_RANGE_RE.test(betweenNext);
      let kind = "neutral";
      if (inRangeWithPrev && !inRangeWithNext) kind = "end";
      else if (inRangeWithNext && !inRangeWithPrev) kind = "start";
      else if (inRangeWithPrev && inRangeWithNext) kind = "neutral";
      else if (OFFICIAL_END_RE.test(beforeClause)) kind = "end";
      else if (OFFICIAL_START_RE.test(beforeClause)) kind = "start";
      else if (windowHasEnd) kind = "end";
      let effective = token.date;
      let converted = false;
      if (timezone.id === "AoE" && kind === "end") {
        effective = addDaysToDate(token.date, 1);
        converted = true;
      }
      records.push({
        raw_date: token.date,
        effective_date: effective,
        kind,
        converted_from_aoe: converted,
        context: truncateEvidence(line, 160),
      });
    }
  }
  const rawDates = [...new Set(records.map((item) => item.raw_date))].sort();
  const effectiveDates = [...new Set(records.map((item) => item.effective_date))].sort();
  return {
    raw_dates: rawDates,
    effective_dates: effectiveDates,
    timezone: timezone.id,
    timezone_offset_minutes: timezone.offset_minutes,
    timezone_confidence: timezone.confidence,
    converted_dates: records
      .filter((item) => item.converted_from_aoe)
      .map((item) => ({ raw_date: item.raw_date, effective_date: item.effective_date }))
      .slice(0, 20),
    records: records.slice(0, 30),
    context_lines: contextLines,
  };
}

function parseOfficial(body, { source, contest, headers }) {
  const html = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
  if (html.trim().length === 0) {
    return { ok: false, reason: "empty_response", evidence: "official page body was empty" };
  }
  const { title, text } = extractReadable(html);
  const readableLength = text.length;
  const shellLike =
    readableLength < 80 &&
    (/enable javascript|requires javascript|you need to enable javascript|<noscript/i.test(html) ||
      /<div[^>]+id=["'](root|app|__next)["']/i.test(html));
  if (shellLike || readableLength < 40) {
    return {
      ok: false,
      reason: shellLike ? "js_shell" : "insufficient_readable_content",
      evidence: truncateEvidence(`${title} · ${text}`, 160),
    };
  }
  const schedule = extractOfficialSchedule(text);
  const readableDigest = digestValue({ title, text });
  const excerpt = truncateEvidence(text, 220);
  return {
    ok: true,
    official: {
      slug: source.slug,
      contest_id: contest?.slug || source.slug,
      title,
      readable_digest: readableDigest,
      readable_length: readableLength,
      key_dates: schedule.effective_dates,
      key_lines: schedule.context_lines,
      schedule_dates: schedule,
      excerpt,
      source_time: headers?.["date"] || headers?.["last-modified"] || null,
    },
    observations: [],
    uncertain: [],
    skipped_items: [],
    item_count: 1,
    digest: readableDigest,
  };
}

export function parseSourcePayload(source, body, { headers = {}, contest = null } = {}) {
  try {
    if (source.kind === "hackathon-rss") {
      return parseRssHackathons(body, { sourceId: source.id });
    }
    if (source.kind === "atcoder") {
      return parseAtCoder(body, { sourceId: source.id });
    }
    if (source.kind === "ctftime") {
      return parseCtftime(body, { sourceId: source.id, queryLimit: source.queryLimit });
    }
    if (source.kind === "official") {
      return parseOfficial(body, { source, contest, headers });
    }
    return { ok: false, reason: "unknown_source_kind", evidence: source.kind || "unknown" };
  } catch (error) {
    return {
      ok: false,
      reason: "parse_error",
      evidence: truncateEvidence(error?.message || String(error), 160),
    };
  }
}
