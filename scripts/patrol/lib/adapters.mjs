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

export const SOURCE_CONFIG_VERSION = 4;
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

function formatUtcOffsetLabel(offsetMinutes) {
  if (offsetMinutes === 0) return "UTC";
  const sign = offsetMinutes > 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return minutes === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${String(minutes).padStart(2, "0")}`;
}

function parseTimezoneMentions(text) {
  if (typeof text !== "string" || text.length === 0) return [];
  const mentions = [];
  const timezoneRe =
    /(\bAnywhere\s+on\s+Earth\b|\bAoE\b)|\b(UTC|GMT)\b\s*([+\-−–±]\s*\d{1,2}(?::?\d{2})?)?/gi;
  for (const match of text.matchAll(timezoneRe)) {
    const raw = match[0].trim();
    if (match[1]) {
      mentions.push({
        index: match.index,
        end: match.index + match[0].length,
        raw,
        label: "AoE",
        offset_minutes: -720,
        invalid: false,
      });
      continue;
    }
    const offsetPart = match[3] ? match[3].replace(/\s+/g, "") : null;
    if (!offsetPart) {
      mentions.push({
        index: match.index,
        end: match.index + match[0].length,
        raw,
        label: match[2].toUpperCase(),
        offset_minutes: 0,
        invalid: false,
      });
      continue;
    }
    const offsetMatch = /^([+\-−–±])(\d{1,2})(?::?(\d{2}))?$/.exec(offsetPart);
    if (!offsetMatch) {
      mentions.push({
        index: match.index,
        end: match.index + match[0].length,
        raw,
        label: raw.concat("?"),
        offset_minutes: null,
        invalid: true,
      });
      continue;
    }
    if (offsetMatch[1] === "±") {
      mentions.push({
        index: match.index,
        end: match.index + match[0].length,
        raw,
        label: raw.concat("?"),
        offset_minutes: null,
        invalid: true,
      });
      continue;
    }
    const sign = offsetMatch[1] === "+" ? 1 : -1;
    const hours = Number(offsetMatch[2]);
    const minutes = offsetMatch[3] ? Number(offsetMatch[3]) : 0;
    if (hours > 14 || minutes > 59 || hours * 60 + minutes > 14 * 60) {
      mentions.push({
        index: match.index,
        end: match.index + match[0].length,
        raw,
        label: raw.concat("?"),
        offset_minutes: null,
        invalid: true,
      });
      continue;
    }
    const offset = sign * (hours * 60 + minutes);
    mentions.push({
      index: match.index,
      end: match.index + match[0].length,
      raw,
      label: formatUtcOffsetLabel(offset),
      offset_minutes: offset,
      invalid: false,
    });
  }
  return mentions;
}

function summarizeTimezones(mentions) {
  if (!mentions || mentions.length === 0) {
    return {
      timezone: null,
      timezone_offset_minutes: null,
      timezone_offsets: [],
      timezone_confidence: "none",
    };
  }
  if (mentions.some((item) => item.invalid)) {
    return {
      timezone: "unknown",
      timezone_offset_minutes: null,
      timezone_offsets: [],
      timezone_confidence: "ambiguous",
    };
  }
  const offsets = [...new Set(mentions.map((item) => item.offset_minutes))].sort((a, b) => a - b);
  if (offsets.length > 1) {
    return {
      timezone: "multi",
      timezone_offset_minutes: null,
      timezone_offsets: offsets,
      timezone_confidence: "ambiguous",
    };
  }
  const onlyOffset = offsets[0];
  const label =
    mentions.find((item) => item.label === "AoE")?.label ||
    mentions.find((item) => item.offset_minutes === onlyOffset)?.label ||
    formatUtcOffsetLabel(onlyOffset);
  return {
    timezone: label,
    timezone_offset_minutes: onlyOffset,
    timezone_offsets: offsets,
    timezone_confidence: "explicit",
  };
}

function extractClockTimes(text, mentions = []) {
  if (typeof text !== "string" || text.length === 0) return [];
  const times = [];
  const timeRe = /\b([01]?\d|2[0-3]):([0-5]\d)\b/g;
  for (const match of text.matchAll(timeRe)) {
    const index = match.index;
    const end = index + match[0].length;
    if (mentions.some((item) => index >= item.index && end <= item.end)) continue;
    if (/(?:UTC|GMT)\s*[+\-−–±]\s*$/i.test(text.slice(Math.max(0, index - 14), index))) continue;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    times.push({
      index: match.index,
      raw: match[0],
      hour,
      minute,
      value: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    });
  }
  return times;
}

function addDaysToDate(date, days) {
  const ms = Date.parse(`${date}T00:00:00Z`) + days * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function convertLocalTimeToShanghai(date, time, offsetMinutes) {
  const base = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(base)) return null;
  const utcMs = base + (time.hour * 60 + time.minute) * 60 * 1000 - offsetMinutes * 60 * 1000;
  const shanghai = new Date(utcMs + 8 * 60 * 60 * 1000);
  return {
    date: shanghai.toISOString().slice(0, 10),
    time: shanghai.toISOString().slice(11, 16),
    utc: new Date(utcMs).toISOString(),
  };
}

function extractOfficialSchedule(text) {
  const lines = text.split("\n");
  const lineInfo = lines.map((rawLine) => {
    const line = rawLine.trim();
    const tokens = extractDateTokens(line);
    const mentions = parseTimezoneMentions(line);
    const times = extractClockTimes(line, mentions);
    return {
      line,
      tokens,
      mentions,
      times,
      negative: OFFICIAL_NEGATIVE_RE.test(line),
      keyword: OFFICIAL_SCHEDULE_RE.test(line),
    };
  });
  const allLineMentions = lineInfo
    .filter((info) => !(info.negative && !info.keyword))
    .flatMap((info) => info.mentions);
  const timezoneSummary = summarizeTimezones(allLineMentions);
  const records = [];
  const contextLines = [];
  const seenContexts = new Set();
  const addContext = (line) => {
    const clean = truncateEvidence(line, 160);
    if (!clean || seenContexts.has(clean)) return;
    seenContexts.add(clean);
    if (contextLines.length < 8) contextLines.push(clean);
  };
  for (let i = 0; i < lineInfo.length; i += 1) {
    const info = lineInfo[i];
    const line = info.line;
    if (!line) continue;
    const previous = lineInfo[i - 1];
    const next = lineInfo[i + 1];
    const neighborKeyword =
      (previous && !previous.negative && previous.keyword) ||
      (next && !next.negative && next.keyword);
    if (info.negative && !info.keyword) continue;
    if (!info.keyword && !neighborKeyword) continue;
    const rawTokens = info.tokens;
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
    if (tokens.length > 0 || info.keyword) addContext(line);
    if (tokens.length === 0) continue;
    const windowText = `${previous?.line || ""} ${line} ${next?.line || ""}`;
    const windowHasEnd = OFFICIAL_END_RE.test(windowText);

    const localLines = [i];
    if (!(info.times.length > 0 && info.mentions.length > 0)) {
      const collectDirection = (direction) => {
        const picked = [];
        for (const distance of [1, 2]) {
          const candidateIndex = i + direction * distance;
          if (candidateIndex < 0 || candidateIndex >= lineInfo.length) continue;
          const candidate = lineInfo[candidateIndex];
          if (!candidate.line || (candidate.negative && !candidate.keyword)) continue;
          if (candidate.tokens.length > 0) continue;
          picked.push(candidateIndex);
        }
        return picked;
      };
      const useful = (indexes) =>
        indexes.some(
          (index) => lineInfo[index].times.length > 0 || lineInfo[index].mentions.length > 0,
        );
      const forward = collectDirection(1);
      const backward = collectDirection(-1);
      const chosen = useful(forward) ? forward : useful(backward) ? backward : [];
      if (chosen.length > 0) localLines.push(...chosen);
    }
    for (const index of localLines) {
      if (index !== i && (lineInfo[index].times.length > 0 || lineInfo[index].mentions.length > 0)) {
        addContext(lineInfo[index].line);
      }
    }
    const localMentions = localLines.flatMap((index) => lineInfo[index].mentions);
    const localInvalidMention = localMentions.some((item) => item.invalid);
    const localOffsets = [
      ...new Set(localMentions.filter((item) => !item.invalid).map((item) => item.offset_minutes)),
    ];
    const localTimes = [
      ...new Map(
        localLines.flatMap((index) => lineInfo[index].times).map((time) => [time.value, time]),
      ).values(),
    ];
    let neighborTime = null;
    let timeAmbiguous = false;
    if (localTimes.length === 1) {
      neighborTime = localTimes[0];
    } else if (localTimes.length > 1) {
      timeAmbiguous = true;
    }
    let localOffset = null;
    let offsetAmbiguous = false;
    if (localInvalidMention || localOffsets.length > 1) {
      offsetAmbiguous = true;
    } else if (localOffsets.length === 1) {
      localOffset = localOffsets[0];
    } else if (timezoneSummary.timezone_confidence === "explicit") {
      localOffset = timezoneSummary.timezone_offset_minutes;
    } else if (timezoneSummary.timezone_confidence === "ambiguous") {
      offsetAmbiguous = true;
    }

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
      let effectiveTime = null;
      let conversionReason = null;
      let convertedFromAoe = false;
      let usedOffset = localOffset;
      let usedTime = null;
      if (kind === "start") {
        usedTime = info.times.length === 1 ? info.times[0] : null;
      } else if (info.times.length === 1) {
        usedTime = info.times[0];
      } else if (info.times.length > 1) {
        usedTime = null;
      } else {
        usedTime = neighborTime;
      }
      const conversionAmbiguous =
        offsetAmbiguous ||
        (timeAmbiguous && kind !== "start") ||
        (usedTime !== null && localOffset === null) ||
        (kind === "end" &&
          localOffset !== null &&
          localOffset !== -720 &&
          usedTime === null);
      if (conversionAmbiguous) {
        usedOffset = null;
        usedTime = null;
      } else if (usedOffset !== null && usedTime !== null) {
        const converted = convertLocalTimeToShanghai(token.date, usedTime, usedOffset);
        if (converted) {
          effective = converted.date;
          effectiveTime = converted.time;
          conversionReason = "explicit_time_and_offset";
        }
      } else if (usedOffset === -720 && kind === "end") {
        effective = addDaysToDate(token.date, 1);
        effectiveTime = "19:59";
        conversionReason = "aoe_end_date_plus_one_day";
        convertedFromAoe = true;
      }
      records.push({
        raw_date: token.date,
        effective_date: effective,
        effective_time: effectiveTime,
        kind,
        converted_from_aoe: convertedFromAoe,
        converted: Boolean(conversionReason),
        date_changed: effective !== token.date,
        conversion_reason: conversionReason,
        conversion_ambiguous: conversionAmbiguous,
        local_time: usedTime ? usedTime.value : null,
        offset_minutes: usedOffset,
        timezone:
          usedOffset === null
            ? timezoneSummary.timezone
            : usedOffset === -720
              ? "AoE"
              : formatUtcOffsetLabel(usedOffset),
        context: truncateEvidence(line, 160),
      });
    }
  }
  const rawDates = [...new Set(records.map((item) => item.raw_date))].sort();
  const effectiveDates = [...new Set(records.map((item) => item.effective_date))].sort();
  return {
    raw_dates: rawDates,
    effective_dates: effectiveDates,
    timezone: timezoneSummary.timezone,
    timezone_offset_minutes: timezoneSummary.timezone_offset_minutes,
    timezone_offsets: timezoneSummary.timezone_offsets,
    timezone_confidence: timezoneSummary.timezone_confidence,
    converted_dates: records
      .filter((item) => item.converted)
      .map((item) => ({
        raw_date: item.raw_date,
        effective_date: item.effective_date,
        effective_time: item.effective_time,
        local_time: item.local_time,
        offset_minutes: item.offset_minutes,
        timezone: item.timezone,
        reason: item.conversion_reason,
        date_changed: item.date_changed,
      }))
      .slice(0, 20),
    ambiguous_conversions: records.filter((item) => item.conversion_ambiguous).length,
    records: records.slice(0, 40),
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
