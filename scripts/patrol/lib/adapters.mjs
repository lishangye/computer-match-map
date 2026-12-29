import {
  canonicalUrl,
  decodeHtmlEntities,
  digestValue,
  parseEnglishDate,
  parseOffsetDateTime,
  parseOffsetToShanghai,
  parseStrictDate,
  shanghaiPartsFromInstant,
  stripTags,
  truncateEvidence,
} from "./util.mjs";

export const SOURCE_CONFIG_VERSION = 1;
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
    accept: "application/json",
    urlFor(nowMs) {
      const dayStart = Math.floor(nowMs / DAY_MS) * DAY_MS;
      const start = Math.floor((dayStart - DAY_MS) / 1000);
      const finish = Math.floor((dayStart + 30 * DAY_MS) / 1000);
      return `https://ctftime.org/api/v1/events/?limit=5&start=${start}&finish=${finish}`;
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
    for (const contest of [...contests].sort((a, b) => a.slug.localeCompare(b.slug))) {
      if (!contest.official_url) continue;
      const existing = seenUrls.get(contest.official_url);
      if (existing) {
        existing.slugs.push(contest.slug);
        continue;
      }
      const source = {
        id: `official:${contest.slug}`,
        url: contest.official_url,
        kind: "official",
        configVersion: SOURCE_CONFIG_VERSION,
        accept: "text/html, application/xhtml+xml;q=0.9, text/plain;q=0.5",
        slug: contest.slug,
        slugs: [contest.slug],
        trusted: true,
      };
      seenUrls.set(contest.official_url, source);
      sources.push(source);
    }
  }
  return sources;
}

function tagText(block, tag) {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  return match ? decodeHtmlEntities(match[1]).trim() : "";
}

function parseRssHackathons(body, { sourceId, maxItems }) {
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
  const capped = observations.slice(0, maxItems);
  const cappedUncertain = uncertain.slice(0, maxItems);
  const skippedItems = [];
  if (observations.length > maxItems || uncertain.length > maxItems) {
    const extra = observations.slice(maxItems).concat(uncertain.slice(maxItems));
    skippedItems.push({
      reason: "item_cap",
      count: extra.length,
      sample_event_ids: extra.slice(0, 5).map((item) => item.event_id).filter(Boolean),
    });
  }
  return {
    ok: true,
    observations: capped,
    uncertain: cappedUncertain,
    skipped_items: skippedItems,
    item_count: itemBlocks.length,
    digest: digestValue(capped.map((item) => ({ event_id: item.event_id, fields: item.fields, url: item.url }))),
  };
}

function parseAtCoder(body, { sourceId, maxItems }) {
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
  const capped = observations.slice(0, maxItems);
  const cappedUncertain = uncertain.slice(0, maxItems);
  const skippedItems = [];
  if (observations.length > maxItems || uncertain.length > maxItems) {
    const extra = observations.slice(maxItems).concat(uncertain.slice(maxItems));
    skippedItems.push({
      reason: "item_cap",
      count: extra.length,
      sample_event_ids: extra.slice(0, 5).map((item) => item.event_id).filter(Boolean),
    });
  }
  return {
    ok: true,
    observations: capped,
    uncertain: cappedUncertain,
    skipped_items: skippedItems,
    item_count: rows.length,
    digest: digestValue(capped.map((item) => ({ event_id: item.event_id, fields: item.fields }))),
  };
}

function parseCtftime(body, { sourceId, maxItems }) {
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
  const capped = observations.slice(0, maxItems);
  const cappedUncertain = uncertain.slice(0, maxItems);
  const skippedItems = [];
  if (observations.length > maxItems || uncertain.length > maxItems) {
    const extra = observations.slice(maxItems).concat(uncertain.slice(maxItems));
    skippedItems.push({
      reason: "item_cap",
      count: extra.length,
      sample_event_ids: extra.slice(0, 5).map((item) => item.event_id).filter(Boolean),
    });
  }
  return {
    ok: true,
    observations: capped,
    uncertain: cappedUncertain,
    skipped_items: skippedItems,
    item_count: data.length,
    digest: digestValue(capped.map((item) => ({ event_id: item.event_id, fields: item.fields }))),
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

function extractKeyDates(text) {
  const dates = new Set();
  const dateRe = /\b(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/g;
  for (const match of text.matchAll(dateRe)) {
    const month = String(Number(match[2])).padStart(2, "0");
    const day = String(Number(match[3])).padStart(2, "0");
    const date = parseStrictDate(`${match[1]}-${month}-${day}`);
    if (date) dates.add(date);
    if (dates.size >= 20) break;
  }
  const keyLines = [];
  const keyword = /(deadline|closes?|registration|报名|截止|schedule|赛程|contest date|比赛日期|开始|日期)/i;
  for (const line of text.split("\n")) {
    if (line.length < 4) continue;
    if (keyword.test(line) && /\d/.test(line)) {
      keyLines.push(truncateEvidence(line, 160));
      if (keyLines.length >= 5) break;
    }
  }
  return { dates: [...dates].sort(), keyLines };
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
  const key = extractKeyDates(text);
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
      key_dates: key.dates,
      key_lines: key.keyLines,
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

export function parseSourcePayload(source, body, { headers = {}, contest = null, maxItems = 10 } = {}) {
  try {
    if (source.kind === "hackathon-rss") {
      return parseRssHackathons(body, { sourceId: source.id, maxItems });
    }
    if (source.kind === "atcoder") {
      return parseAtCoder(body, { sourceId: source.id, maxItems });
    }
    if (source.kind === "ctftime") {
      return parseCtftime(body, { sourceId: source.id, maxItems });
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
