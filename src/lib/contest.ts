import type {
  Contest,
  ContestQuery,
  ContestStatus,
  Lang,
  PhaseKey,
  SeasonPhase,
} from "@/data/types";
// Relative, not `@/lib/search`: this module is reached by `node --test` through
// `contest.test.ts`, and bare node cannot resolve the `@/` alias. Same reason
// `client.server.ts` and `db.ts` use relative paths.
import { relevance, tokenize } from "./search.ts";

const LIVE = new Set<PhaseKey>(["prelim", "regional", "final", "contest", "workshop"]);

/** True for phases where the contest is actually being run (not just sign-up). */
export function isLivePhase(phase: SeasonPhase): boolean {
  return LIVE.has(phase.phase);
}

/** Default calendar day for contest status — Asia/Shanghai (UTC+8). */
export const DEFAULT_CONTEST_TZ = "Asia/Shanghai";

/**
 * Calendar YYYY-MM-DD in `timeZone` (default Asia/Shanghai). Avoids UTC
 * `toISOString()` flipping the local date near midnight in China.
 */
export function todayISO(date = new Date(), timeZone = DEFAULT_CONTEST_TZ): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Human "last updated" line, or null when the stamp is missing/unparseable. */
export type Freshness = { date: string; iso: string; staleDays: number } | null;

const POSTGRES_STAMP = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2})(?::?(\d{2}))?$/;

/**
 * Parse `contests.updated_at` into an absolute instant.
 *
 * The two backends hand back different text for the same `timestamptz`, which
 * is exactly the divergence `db.ts` normalizes elsewhere:
 *   - `pg`      → `2026-10-01 04:34:56.789+00`   (from `::text`)
 *   - `PGLite`  → the default `Date` stringified by the store
 *
 * The Postgres shape is matched first on purpose: handing it straight to
 * `new Date()` makes V8 read it as LOCAL time and silently drops the offset,
 * which can land on the wrong calendar day. `+00` is also not valid ISO, so
 * the offset gets a `:00` before parsing.
 */
export function parseUpdatedAt(value: string): Date | null {
  const pg = POSTGRES_STAMP.exec(value.trim());
  if (pg) {
    const [, date, time, sign, hours] = pg;
    const offset = `${sign}:${hours ?? "00"}`;
    const parsed = new Date(`${date}T${time}${offset}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const fallback = new Date(value);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

/**
 * How fresh a contest record is, in the site's Asia/Shanghai calendar day.
 *
 * This is the time the RECORD was written (an admin-console or Agent API
 * write), not a claim that a human re-checked the dates against the official
 * site — `staleDays` counts days since the write, so a freshly seeded row
 * reads as fresh even though nobody verified it. Returns null when there is no
 * usable stamp, so the UI can say "unknown" instead of inventing a date.
 */
export function freshnessOf(contest: Pick<Contest, "updatedAt">, today = todayISO()): Freshness {
  if (!contest.updatedAt) return null;
  const when = parseUpdatedAt(contest.updatedAt);
  if (!when) return null;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_CONTEST_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(when);
  const days = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000,
  );
  return {
    date: formatDay(day, "en"),
    iso: day,
    staleDays: Number.isFinite(days) ? days : 0,
  };
}

function shanghaiCalendarDay(value: string | undefined): string | null {
  if (!value) return null;
  const when = parseUpdatedAt(value);
  if (!when) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_CONTEST_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(when);
}

/**
 * Reliable calendar-day lastmod for sitemap entries: the latest real write or
 * human verification stamp on the record, in Asia/Shanghai. Returns null when
 * neither exists so callers omit `<lastmod>` rather than inventing today.
 */
export function lastModifiedOf(
  contest: Pick<Contest, "updatedAt" | "verifiedAt">,
): string | null {
  const days = [shanghaiCalendarDay(contest.updatedAt), shanghaiCalendarDay(contest.verifiedAt)]
    .filter((day): day is string => Boolean(day))
    .sort();
  return days.at(-1) ?? null;
}

export function formatDay(day: string, lang: Lang): string {
  const [y, m, d] = day.split("-").map(Number);
  if (lang === "zh") return `${y}年${m}月${d}日`;
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)),
  );
  return `${month} ${d}, ${y}`;
}

export function statusOf(contest: Contest, today = todayISO()): ContestStatus {
  if (contest.periodic) return "periodic";
  const phases = contest.season;
  if (phases.length === 0) return "ended";
  const active = phases.filter((phase) => phase.start <= today && today <= phase.end);
  if (active.some((phase) => LIVE.has(phase.phase))) return "ongoing";
  if (active.some((phase) => phase.phase === "registration")) return "open";
  if (phases.some((phase) => phase.start > today)) return "upcoming";
  return "ended";
}

/**
 * Whether a contest is past its last phase on the site's Asia/Shanghai day.
 *
 * This is the single public-visibility rule for "ended": periodic platforms
 * never end, and a phase whose last day is today is still live (not ended), so
 * everything below delegates to `statusOf` instead of duplicating date logic.
 */
export function isEnded(contest: Contest, today = todayISO()): boolean {
  return statusOf(contest, today) === "ended";
}

/** Drop contests that have already ended; order and the input array are kept. */
export function publicContests<T extends Contest>(list: readonly T[], today = todayISO()): T[] {
  return list.filter((contest) => !isEnded(contest, today));
}

export function isPublicContest(contest: Contest, today = todayISO()): boolean {
  return !isEnded(contest, today);
}

export function overlapsMonth(
  phase: Pick<SeasonPhase, "start" | "end">,
  year: number,
  month: number,
): boolean {
  const monthStart = `${year}-${pad(month)}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEnd = `${year}-${pad(month)}-${pad(last)}`;
  return phase.start <= monthEnd && phase.end >= monthStart;
}

/** The timeline order. Notes are not consulted and do not add phases. */
export function timelinePhases(contest: Pick<Contest, "season">): SeasonPhase[] {
  return [...contest.season].sort(
    (a, b) => a.start.localeCompare(b.start) || a.phase.localeCompare(b.phase),
  );
}

/**
 * Phases the year calendar shows for one contest in one month.
 *
 * Periodic platforms are excluded even if a season was attached by mistake.
 * A phase counts when its inclusive date range overlaps the month, including
 * a deadline on the first or last day. Free-text notes are not phases.
 */
export function phasesInMonth(
  contest: Contest,
  year: number,
  month: number,
  today = todayISO(),
): SeasonPhase[] {
  if (contest.periodic || isEnded(contest, today)) return [];
  return timelinePhases(contest).filter((phase) => overlapsMonth(phase, year, month));
}

export function contestsInMonth(
  list: Contest[],
  year: number,
  month: number,
  today = todayISO(),
): Contest[] {
  return list.filter((contest) => phasesInMonth(contest, year, month, today).length > 0);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateNum(iso: string): number {
  return Number(iso.replaceAll("-", ""));
}

function nextStart(contest: Contest, today: string): number {
  if (contest.periodic) return 99999999;
  const future = contest.season
    .map((phase) => phase.start)
    .filter((start) => start >= today)
    .sort();
  if (future[0]) return dateNum(future[0]);
  const past = contest.season.map((phase) => phase.start).sort();
  return past.length ? dateNum(past[past.length - 1]!) : 99999999;
}

/**
 * Phases whose end is an actionable deadline rather than just a window closing:
 * sign-up, qualifiers/regionals, and finals. Workshops are informational, and
 * periodic platforms have no single deadline to count down to.
 */
const DEADLINE_PHASES = new Set<PhaseKey>(["registration", "prelim", "regional", "final", "contest"]);

/**
 * The next phase whose end is an actionable deadline on or after `today`.
 *
 * `nextUpcomingDeadline` returns just the date for sorting/reminders, while the
 * calendar and "closing soon" surfaces need the whole phase (label and range).
 * Both callers share this selector so they cannot disagree about which phase
 * comes next.
 */
export function nextActionablePhase(
  contest: Pick<Contest, "periodic" | "season">,
  today = todayISO(),
): SeasonPhase | null {
  if (contest.periodic) return null;
  const upcoming = contest.season
    .filter((phase) => DEADLINE_PHASES.has(phase.phase) && phase.end >= today)
    .sort(
      (a, b) =>
        a.end.localeCompare(b.end) ||
        a.start.localeCompare(b.start) ||
        a.phase.localeCompare(b.phase),
    );
  return upcoming[0] ?? null;
}

/**
 * The soonest upcoming deadline (`YYYY-MM-DD`) on or after `today`, or `null`
 * when the contest is periodic or has no future actionable end date.
 *
 * Returns the date itself rather than a numeric sort key so both the list sort
 * and callers that want to display "next deadline" share one definition.
 * `null` is deliberate: sorting maps it behind every real date instead of
 * falling back to a past phase and pretending the deadline is in the future.
 */
export function nextUpcomingDeadline(
  contest: Pick<Contest, "periodic" | "season">,
  today = todayISO(),
): string | null {
  return nextActionablePhase(contest, today)?.end ?? null;
}

function nextDeadline(contest: Contest, today: string): number {
  const deadline = nextUpcomingDeadline(contest, today);
  return deadline ? dateNum(deadline) : 99999999;
}

export function filterContests(list: Contest[], query: ContestQuery, today = todayISO()): Contest[] {
  // `tokenize` never returns an empty array for a non-blank query, so a stray
  // space or a lone "（）" degrades to a single token instead of matching all.
  const tokens = tokenize(query.q ?? "");
  const filtered = list.filter((contest) => {
    // Ended contests are not part of the public catalog, so no filter, search
    // or month view may bring one back (including `status=ended`).
    if (isEnded(contest, today)) return false;
    if (tokens.length > 0 && relevance(contest, tokens) === 0) return false;
    if (query.category && query.category !== "all" && contest.category !== query.category) return false;
    if (query.audience && query.audience !== "all" && contest.audience !== query.audience) return false;
    if (query.team && query.team !== "all" && contest.format.team !== "both" && contest.format.team !== query.team) {
      return false;
    }
    if (
      query.venue &&
      query.venue !== "all" &&
      contest.format.venue !== "hybrid" &&
      contest.format.venue !== query.venue
    ) {
      return false;
    }
    if (query.status && query.status !== "all" && statusOf(contest, today) !== query.status) return false;
    if (query.minPrize !== undefined && (contest.prize_usd ?? 0) < query.minPrize) return false;
    if (query.closingDays !== undefined) {
      const phase = nextActionablePhase(contest, today);
      if (!phase) return false;
      const daysLeft = Math.round(
        (Date.parse(`${phase.end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
      );
      if (!Number.isFinite(daysLeft) || daysLeft < 0 || daysLeft > query.closingDays) return false;
    }
    if (query.month && query.month >= 1 && query.month <= 12) {
      const year = query.year ?? Number(today.slice(0, 4));
      if (contest.periodic) return true;
      if (!contest.season.some((phase) => overlapsMonth(phase, year, query.month!))) return false;
    }
    return true;
  });

  // A search is a relevance question, so relevance wins by default while one is
  // active — but an explicit choice from the dropdown still gets its way.
  const sort = query.sort ?? (tokens.length > 0 ? "relevance" : "start");
  if (sort === "relevance" && tokens.length > 0) {
    return filtered.sort(
      (a, b) => relevance(b, tokens) - relevance(a, tokens) || b.popularity - a.popularity,
    );
  }
  return filtered.sort((a, b) => {
    if (sort === "hot") return b.popularity - a.popularity || a.id.localeCompare(b.id);
    if (sort === "deadline") return nextDeadline(a, today) - nextDeadline(b, today) || b.popularity - a.popularity;
    if (sort === "prize") {
      const aPrize = a.prize_usd;
      const bPrize = b.prize_usd;
      if (aPrize === undefined && bPrize === undefined) {
        return b.popularity - a.popularity || a.slug.localeCompare(b.slug);
      }
      if (aPrize === undefined) return 1;
      if (bPrize === undefined) return -1;
      if (bPrize !== aPrize) return bPrize - aPrize;
      return b.popularity - a.popularity || a.slug.localeCompare(b.slug);
    }
    return nextStart(a, today) - nextStart(b, today) || b.popularity - a.popularity;
  });
}

export function relatedContests(
  list: Contest[],
  contest: Contest,
  today = todayISO(),
): Contest[] {
  return list
    .filter(
      (item) =>
        item.id !== contest.id &&
        item.category === contest.category &&
        !isEnded(item, today),
    )
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, 3);
}

export function formatRange(start: string, end: string, lang: Lang): string {
  const s = parseISODate(start);
  const e = parseISODate(end);
  if (lang === "zh") {
    const one = (date: Date) => `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
    if (start === end) return one(s);
    if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
      return `${s.getFullYear()}年${s.getMonth() + 1}月${s.getDate()}–${e.getDate()}日`;
    }
    if (s.getFullYear() === e.getFullYear()) {
      return `${s.getFullYear()}年${s.getMonth() + 1}月${s.getDate()}日 – ${e.getMonth() + 1}月${e.getDate()}日`;
    }
    return `${one(s)} – ${one(e)}`;
  }
  const opts: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" };
  const left = s.toLocaleDateString("en-US", opts);
  if (start === end) return left;
  return `${left} – ${e.toLocaleDateString("en-US", opts)}`;
}

function parseISODate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year!, (month ?? 1) - 1, day ?? 1);
}

/**
 * Date range plus an explicit clock time, when the phase has one.
 *
 * A multi-day registration with only `end_time` reads as that deadline's
 * clock. The phase note is not scanned for a time.
 */
export function formatPhaseWhen(
  phase: Pick<SeasonPhase, "start" | "end" | "start_time" | "end_time">,
  lang: Lang,
): string {
  const range = formatRange(phase.start, phase.end, lang);
  const startTime = phase.start_time?.trim() ?? "";
  const endTime = phase.end_time?.trim() ?? "";
  if (!startTime && !endTime) return range;
  if (phase.start === phase.end) {
    if (startTime && endTime && startTime !== endTime) return `${range} ${startTime}–${endTime}`;
    return `${range} ${startTime || endTime}`;
  }
  if (startTime && endTime) return `${range} ${startTime}–${endTime}`;
  if (endTime) return `${range} ${endTime}`;
  return `${range} ${startTime}`;
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** One VEVENT. `end` is inclusive; ICS DTEND is exclusive, so it gets +1 day. */
export type IcsEvent = {
  uid: string;
  start: string;
  end: string;
  /** Optional `HH:mm` in Asia/Shanghai. Only used when both times are valid and ordered. */
  startTime?: string;
  endTime?: string;
  title: string;
  description: string;
  url: string;
};

/** Escape RFC 5545 TEXT values: backslash, newline, comma and semicolon. */
function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, "\n")
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

const UID_DOMAIN = "@contest-atlas";

/** RFC 5545 wants CRLF line endings; some clients are strict about it. */
const CRLF = "\r\n";

const utf8 = new TextEncoder();

/**
 * Fold a content line at 75 octets (RFC 5545 §3.1), never splitting a UTF-8
 * sequence. Continuation lines start with one space, which counts toward 75.
 */
function foldIcsLine(line: string): string[] {
  if (utf8.encode(line).length <= 75) return [line];
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const charBytes = utf8.encode(char).length;
    if (bytes + charBytes > 75 && current) {
      parts.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += charBytes;
  }
  if (current) parts.push(current);
  return parts;
}

const VALID_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const VALID_CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function parseDay(day: string): { year: number; month: number; day: number } | null {
  const match = VALID_DAY.exec(day);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, date));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== date
  ) {
    return null;
  }
  return { year, month, day: date };
}

function parseClock(value: string | undefined): { hour: number; minute: number } | null {
  if (typeof value !== "string") return null;
  const match = VALID_CLOCK.exec(value.trim());
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function compactDay(day: string): string {
  return day.replaceAll("-", "");
}

/** Asia/Shanghai wall time → UTC instant (China has no DST; UTC+8). */
function shanghaiToUtcMs(day: { year: number; month: number; day: number }, clock: { hour: number; minute: number }): number {
  return Date.UTC(day.year, day.month - 1, day.day, clock.hour, clock.minute) - SHANGHAI_OFFSET_MS;
}

function utcCompact(ms: number): string {
  const date = new Date(ms);
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const mo = pad(date.getUTCMonth() + 1);
  const d = pad(date.getUTCDate());
  const h = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  return `${y}${mo}${d}T${h}${mi}00Z`;
}

export type IcsTiming =
  | { kind: "timed"; start: string; end: string }
  | { kind: "instant"; start: string; side: "start" | "end" | "equal" }
  | { kind: "all-day"; start: string; endExclusive: string };

/**
 * Decide how one phase maps onto iCalendar.
 *
 * - Both `HH:mm` times present, valid, and the end instant is strictly after
 *   the start instant → a timed UTC VEVENT (cross-day phases and UTC day
 *   rollover work; Asia/Shanghai is UTC+8).
 * - Exactly one valid `HH:mm` side, or both sides at the same instant → a
 *   zero-duration UTC VEVENT with DTSTART at the known clock and no DTEND. A
 *   one-sided time is therefore never silently downgraded to all-day: an
 *   end-only phase is a deadline at that end wall time, a start-only phase is
 *   a start at that start wall time, and the summary marks which one it is.
 * - No clock times, malformed times, or a reversed instant → all-day with an
 *   inclusive end and exclusive DTEND = end + 1 day. Missing/invalid/reversed
 *   clocks are never guessed. A reversed date range is clamped to the start
 *   day so DTEND is always after DTSTART.
 * - An unparseable start date cannot be represented and returns null.
 */
export function icsTimingFor(
  phase: Pick<SeasonPhase, "start" | "end" | "start_time" | "end_time">,
): IcsTiming | null {
  const startDay = parseDay(phase.start);
  if (!startDay) return null;
  let endDay = parseDay(phase.end) ?? startDay;
  if (phase.end < phase.start) endDay = startDay;

  const rawStart = (phase.start_time ?? "").trim();
  const rawEnd = (phase.end_time ?? "").trim();
  const startClock = rawStart ? parseClock(rawStart) : null;
  const endClock = rawEnd ? parseClock(rawEnd) : null;
  const invalidClock = (rawStart && !startClock) || (rawEnd && !endClock);

  const allDay = (): IcsTiming => {
    const endISO = `${String(endDay.year).padStart(4, "0")}-${pad(endDay.month)}-${pad(endDay.day)}`;
    const startISO = `${String(startDay.year).padStart(4, "0")}-${pad(startDay.month)}-${pad(startDay.day)}`;
    return { kind: "all-day", start: startISO, endExclusive: addDays(endISO, 1) };
  };

  if (invalidClock) return allDay();

  if (startClock && endClock) {
    const startMs = shanghaiToUtcMs(startDay, startClock);
    const endMs = shanghaiToUtcMs(endDay, endClock);
    if (endMs > startMs) {
      return { kind: "timed", start: utcCompact(startMs), end: utcCompact(endMs) };
    }
    if (endMs === startMs) {
      return { kind: "instant", start: utcCompact(startMs), side: "equal" };
    }
    return allDay();
  }

  if (startClock) {
    return {
      kind: "instant",
      start: utcCompact(shanghaiToUtcMs(startDay, startClock)),
      side: "start",
    };
  }
  if (endClock) {
    return {
      kind: "instant",
      start: utcCompact(shanghaiToUtcMs(endDay, endClock)),
      side: "end",
    };
  }
  return allDay();
}

function stableHash(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function validEventId(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200 || hasLoneSurrogate(trimmed)) return "";
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return "";
  }
  return trimmed;
}

/** Percent-encode one UID component using only unreserved characters, so `:` and `#` stay unambiguous. */
function encodeUidPart(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function phaseFingerprint(phase: SeasonPhase): string {
  // Schedule fields are deliberately absent: rescheduling a phase should not
  // change its fallback identity when no upstream event_id exists yet.
  return [phase.phase, (phase.note_zh ?? "").trim(), (phase.note_en ?? "").trim()].join("\u0001");
}

function phaseCanonicalKey(phase: SeasonPhase): string {
  return [
    phase.start,
    phase.end,
    phase.start_time ?? "",
    phase.end_time ?? "",
    phase.phase,
    phase.note_zh ?? "",
    phase.note_en ?? "",
    phase.event_id ?? "",
  ].join("\u0001");
}

/** Locale-independent UTF-16 code-unit order (same result on en-US and zh-CN hosts). */
function compareUtf16(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareByStableKey(
  a: { phase: SeasonPhase; index: number },
  b: { phase: SeasonPhase; index: number },
): number {
  const fp = compareUtf16(phaseFingerprint(a.phase), phaseFingerprint(b.phase));
  if (fp !== 0) return fp;
  const key = compareUtf16(phaseCanonicalKey(a.phase), phaseCanonicalKey(b.phase));
  if (key !== 0) return key;
  return a.index - b.index;
}

/**
 * Assign stable UIDs to every phase of one contest.
 *
 * 1. A persistent upstream `event_id` wins in its own namespace:
 *    `event:encodedContest:encodedId@contest-atlas`. Components only use
 *    unreserved characters (`:` and `#` are escaped), so contest/event id
 *    boundaries can never be confused (`a-b` + `c` ≠ `a` + `b-c`). It survives
 *    date changes, phase reordering and language switches.
 * 2. Without `event_id`, a unique `slug-start-phase` identity keeps the exact
 *    old UID, so existing non-conflicting calendar entries stay put.
 * 3. Same-day, same-phase collisions without `event_id`: one deterministic
 *    member (sorted by stable content, never array position) keeps the original
 *    legacy UID so old subscribers retain that event; the others get a
 *    `phase:encodedContest:encodedPhase:hash@contest-atlas` identity derived
 *    from stable descriptive content instead of the mutable date.
 * 4. Any duplicate candidate (duplicate event_id, reused fingerprint) gets a
 *    dedicated `#2`, `#3`, … suffix before `@contest-atlas`. `#` is escaped in
 *    components, so `id` + duplicate cannot collide with an explicit `id-2`
 *    style id, and cross-contest ids cannot collide either.
 */
export function contestIcsUids(contest: Pick<Contest, "id" | "slug" | "season">): string[] {
  const phases = contest.season ?? [];
  const slug = contest.slug || contest.id;
  const contestKey = contest.id || contest.slug || "contest";

  const entries = phases.map((phase, index) => {
    const eventId = validEventId(phase.event_id);
    const candidate = eventId
      ? `event:${encodeUidPart(contestKey)}:${encodeUidPart(eventId)}`
      : `${slug}-${phase.start}-${phase.phase}`;
    return {
      phase,
      index,
      eventId,
      legacy: `${slug}-${phase.start}-${phase.phase}`,
      candidate,
      uid: "",
    };
  });

  const legacyCounts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.eventId) continue;
    legacyCounts.set(entry.legacy, (legacyCounts.get(entry.legacy) ?? 0) + 1);
  }

  const collisionGroups = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (entry.eventId) continue;
    if ((legacyCounts.get(entry.legacy) ?? 0) === 1) continue;
    const group = collisionGroups.get(entry.legacy) ?? [];
    group.push(entry);
    collisionGroups.set(entry.legacy, group);
  }

  for (const group of collisionGroups.values()) {
    const sorted = [...group].sort(compareByStableKey);
    // One deterministic event retains the historical UID for old subscribers.
    sorted[0]!.candidate = sorted[0]!.legacy;
    for (const entry of sorted.slice(1)) {
      const hash = stableHash(phaseFingerprint(entry.phase));
      entry.candidate = `phase:${encodeUidPart(slug)}:${encodeUidPart(entry.phase.phase)}:${hash}`;
    }
  }

  // Resolve any remaining duplicate candidates (duplicate event_id, reused
  // phase fingerprint, etc.) with a dedicated suffix delimiter.
  const byCandidate = new Map<string, typeof entries>();
  for (const entry of entries) {
    const group = byCandidate.get(entry.candidate) ?? [];
    group.push(entry);
    byCandidate.set(entry.candidate, group);
  }
  const used = new Set<string>();
  for (const group of byCandidate.values()) {
    const sorted = [...group].sort(compareByStableKey);
    sorted.forEach((entry, position) => {
      let candidate = entry.candidate;
      let suffix = position === 0 ? 0 : position + 1;
      if (suffix > 0) candidate = `${entry.candidate}#${suffix}`;
      while (used.has(candidate)) {
        suffix += 1;
        candidate = `${entry.candidate}#${suffix}`;
      }
      used.add(candidate);
      entry.uid = `${candidate}${UID_DOMAIN}`;
    });
  }

  return entries.map((entry) => entry.uid);
}

/**
 * Build a VCALENDAR document as text.
 *
 * Pure and DOM-free so the same builder serves the in-page download and the
 * subscribable `/api/ics` endpoint — a feed that drifted from the download
 * would be worse than no feed.
 */
export function buildIcs(events: IcsEvent[], opts: { name?: string; refresh?: string } = {}): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//Contest Atlas//${opts.name ?? "ZH"}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  if (opts.refresh) lines.push(`X-PUBLISHED-TTL:${opts.refresh}`, `REFRESH-INTERVAL;VALUE=DURATION:${opts.refresh}`);
  for (const event of events) {
    const timing = icsTimingFor({
      start: event.start,
      end: event.end,
      start_time: event.startTime,
      end_time: event.endTime,
    });
    if (!timing) continue;
    const eventLines = [
      "BEGIN:VEVENT",
      `UID:${escapeIcsText(event.uid)}`,
      `DTSTAMP:${stamp}`,
    ];
    if (timing.kind === "timed") {
      eventLines.push(`DTSTART:${timing.start}`, `DTEND:${timing.end}`);
    } else if (timing.kind === "instant") {
      // RFC 5545 allows DTSTART alone for a zero-duration instant; emitting an
      // equal DTEND would be invalid, and inventing minutes is not an option.
      eventLines.push(`DTSTART:${timing.start}`);
    } else {
      eventLines.push(
        `DTSTART;VALUE=DATE:${compactDay(timing.start)}`,
        `DTEND;VALUE=DATE:${compactDay(timing.endExclusive)}`,
      );
    }
    eventLines.push(
      `SUMMARY:${escapeIcsText(event.title)}`,
      `DESCRIPTION:${escapeIcsText(event.description)}`,
      `URL:${escapeIcsText(event.url)}`,
      "END:VEVENT",
    );
    for (const line of eventLines) lines.push(...foldIcsLine(line));
  }
  lines.push("END:VCALENDAR");
  return lines.join(CRLF) + CRLF;
}

function icsEventOf(
  contest: Contest,
  phase: SeasonPhase,
  uid: string,
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
): IcsEvent {
  const baseTitle = `${lang === "zh" ? contest.short_zh : contest.short_en} · ${phaseLabel(phase.phase)}`;
  const timing = icsTimingFor(phase);
  const marker =
    timing?.kind === "instant" && timing.side !== "equal"
      ? timing.side === "end"
        ? lang === "zh" ? " · 截止" : " · Deadline"
        : lang === "zh" ? " · 开始" : " · Starts"
      : "";
  return {
    uid,
    start: phase.start,
    end: phase.end,
    ...(phase.start_time ? { startTime: phase.start_time } : {}),
    ...(phase.end_time ? { endTime: phase.end_time } : {}),
    title: `${baseTitle}${marker}`,
    // Description stays the source note verbatim; the summary marks one-sided
    // deadline/start instants so the distinction survives calendar clients.
    description: lang === "zh" ? phase.note_zh : phase.note_en,
    url: contest.official_url,
  };
}

/** The VEVENTs for one contest's whole season. */
export function contestIcsEvents(
  contest: Contest,
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
): IcsEvent[] {
  const uids = contestIcsUids(contest);
  return contest.season
    .map((phase, index) => ({ phase, event: icsEventOf(contest, phase, uids[index]!, lang, phaseLabel) }))
    .sort(
      (a, b) =>
        a.phase.start.localeCompare(b.phase.start) ||
        a.phase.phase.localeCompare(b.phase.phase) ||
        a.event.uid.localeCompare(b.event.uid),
    )
    .map((entry) => entry.event);
}

/** One VEVENT with the same UID the full/single-contest feed assigns to that phase. */
export function contestPhaseIcsEvent(
  contest: Contest,
  phase: SeasonPhase,
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
): IcsEvent {
  const uids = contestIcsUids(contest);
  let index = contest.season.indexOf(phase);
  if (index < 0) {
    const key = phaseCanonicalKey(phase);
    index = contest.season.findIndex((candidate) => phaseCanonicalKey(candidate) === key);
  }
  const eventId = validEventId(phase.event_id);
  const fallback = eventId
    ? `event:${encodeUidPart(contest.id || contest.slug || "contest")}:${encodeUidPart(eventId)}${UID_DOMAIN}`
    : `${contest.slug || contest.id}-${phase.start}-${phase.phase}${UID_DOMAIN}`;
  const uid = index >= 0 ? uids[index]! : fallback;
  return icsEventOf(contest, phase, uid, lang, phaseLabel);
}

/** Every phase of every contest that has a schedule, ordered by start date. */
export function catalogIcsEvents(
  contests: Contest[],
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
): IcsEvent[] {
  return contests
    .flatMap((contest) => contestIcsEvents(contest, lang, phaseLabel))
    .sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid));
}

export function downloadIcs(filename: string, events: IcsEvent[]): boolean {
  try {
    const blob = new Blob([buildIcs(events)], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(href);
    return true;
  } catch {
    return false;
  }
}

export function nearestPhase(contest: Contest, today = todayISO()): SeasonPhase | undefined {
  const future = contest.season.filter((phase) => phase.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  if (future[0]) return future[0];
  return [...contest.season].sort((a, b) => b.start.localeCompare(a.start))[0];
}
