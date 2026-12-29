import { createHash } from "node:crypto";

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

export function digestValue(value) {
  return sha256(stableStringify(value));
}

export function truncateEvidence(text, max = 220) {
  const clean = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

export function isValidSlug(value) {
  return typeof value === "string" && SLUG_RE.test(value);
}

export function parseStrictDate(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

export function parseStrictTime(value) {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return value;
}

export function parseIsoInstant(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms);
}

export function parseOffsetDateTime(text) {
  if (typeof text !== "string") return null;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{2}:?\d{2}|Z)$/.exec(
      text.trim(),
    );
  if (!match) return null;
  const [, y, mo, d, h, mi, s = "00", zone] = match;
  const datePart = `${y}-${mo}-${d}`;
  if (!parseStrictDate(datePart)) return null;
  if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;
  const normalizedZone =
    zone === "Z" ? "Z" : zone.includes(":") ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const iso = `${datePart}T${h}:${mi}:${s}${normalizedZone}`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms);
}

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Asia/Shanghai has no DST, so a fixed +08:00 shift is exact and testable. */
export function shanghaiPartsFromInstant(instant) {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  const datePart = shifted.toISOString().slice(0, 10);
  const timePart = shifted.toISOString().slice(11, 16);
  return { date: datePart, time: timePart };
}

export function parseOffsetToShanghai(text) {
  const instant = parseOffsetDateTime(text);
  if (!instant) return null;
  const parts = shanghaiPartsFromInstant(instant);
  if (!parts) return null;
  return {
    date: parts.date,
    time: parts.time,
    utc: instant.toISOString(),
    source_time: text.trim(),
  };
}

const MONTHS = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function parseEnglishDate(text) {
  if (typeof text !== "string") return null;
  const match = /([A-Za-z]{3,9})\.?\s+(\d{1,2}),\s*(\d{4})/.exec(text);
  if (!match) return null;
  const month = MONTHS[match[1].toLowerCase()];
  if (!month) return null;
  const day = String(Number(match[2])).padStart(2, "0");
  const monthPart = String(month).padStart(2, "0");
  return parseStrictDate(`${match[3]}-${monthPart}-${day}`);
}

export function addHoursMs(instantMs, hours) {
  return instantMs + hours * 60 * 60 * 1000;
}

export function toIso(ms) {
  return new Date(ms).toISOString();
}

export function maxIso(a, b) {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

export function canonicalUrl(raw) {
  if (typeof raw !== "string") return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const port = url.port && !((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80"))
    ? `:${url.port}`
    : "";
  const params = [...url.searchParams.entries()]
    .filter(([key]) => !/^(utm_|fbclid$|gclid$|ref$)/i.test(key))
    .sort(([a], [b]) => a.localeCompare(b));
  const query = params.length
    ? `?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`
    : "";
  let path = url.pathname || "/";
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return `${url.protocol}//${hostname}${port}${path}${query}`;
}

export function slugifyTitle(title, eventId = "") {
  const base = String(title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  const suffix = sha256(String(eventId)).slice(0, 6);
  return base ? `${base}-${suffix}` : `event-${suffix}`;
}

export function decodeHtmlEntities(text) {
  return String(text ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function stripTags(html) {
  return String(html ?? "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export function shanghaiDayIndex(ms) {
  return Math.floor((ms + SHANGHAI_OFFSET_MS) / DAY_MS);
}

export function shanghaiDayStartMs(dayIndex) {
  return dayIndex * DAY_MS - SHANGHAI_OFFSET_MS;
}

export function dateToDayIndex(date) {
  const strict = parseStrictDate(date);
  if (!strict) return null;
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / DAY_MS;
}

export function validateEventId(value) {
  if (typeof value !== "string" || value.length === 0) {
    return { ok: false, error: "invalid_event_id" };
  }
  if (value.trim() !== value) return { ok: false, error: "invalid_event_id" };
  let count = 0;
  for (const char of value) {
    const cp = char.codePointAt(0);
    if (
      cp <= 0x1f ||
      (cp >= 0x7f && cp <= 0x9f) ||
      (cp >= 0xd800 && cp <= 0xdfff) ||
      (cp >= 0xfdd0 && cp <= 0xfdef) ||
      (cp & 0xffff) === 0xfffe ||
      (cp & 0xffff) === 0xffff
    ) {
      return { ok: false, error: "invalid_event_id" };
    }
    count += 1;
    if (count > 200) return { ok: false, error: "event_id_too_long" };
  }
  if (count < 1) return { ok: false, error: "invalid_event_id" };
  return { ok: true, value };
}

export function isValidEventId(value) {
  return validateEventId(value).ok;
}

export function trustedPlatformEventId(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (host === "atcoder.jp") {
    const match = /^\/contests\/([A-Za-z0-9._-]+)$/.exec(path);
    if (match && isValidEventId(`atcoder:${match[1]}`)) return `atcoder:${match[1]}`;
  }
  if (host === "ctftime.org") {
    const match = /^\/event\/(\d+)$/.exec(path);
    if (match && isValidEventId(`ctftime:${match[1]}`)) return `ctftime:${match[1]}`;
  }
  return null;
}

export function extractUrls(text) {
  if (typeof text !== "string") return [];
  const matches = text.match(/https?:\/\/[^\s<>"'）)；，。]+/gi) || [];
  const out = [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?]+$/, "");
    const canonical = canonicalUrl(cleaned);
    if (canonical) out.push(canonical);
  }
  return [...new Set(out)];
}
