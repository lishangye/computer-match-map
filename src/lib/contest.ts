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

export function overlapsMonth(phase: SeasonPhase, year: number, month: number): boolean {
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
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return `${year}-${month}-${day}`;
}

/** One VEVENT. `end` is inclusive; ICS DTEND is exclusive, so it gets +1 day. */
export type IcsEvent = {
  uid: string;
  start: string;
  end: string;
  title: string;
  description: string;
  url: string;
};

const fold = (value: string): string =>
  value
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");

/** RFC 5545 wants CRLF line endings; some clients are strict about it. */
const CRLF = "\r\n";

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
    lines.push(
      "BEGIN:VEVENT",
      `UID:${fold(event.uid)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${event.start.replaceAll("-", "")}`,
      `DTEND;VALUE=DATE:${addDays(event.end, 1).replaceAll("-", "")}`,
      `SUMMARY:${fold(event.title)}`,
      `DESCRIPTION:${fold(event.description)}`,
      `URL:${fold(event.url)}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join(CRLF) + CRLF;
}

/** The VEVENTs for one contest's whole season. */
export function contestIcsEvents(
  contest: Contest,
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
): IcsEvent[] {
  return [...contest.season]
    .sort((a, b) => a.start.localeCompare(b.start) || a.phase.localeCompare(b.phase))
    .map((phase) => ({
      uid: `${contest.slug}-${phase.start}-${phase.phase}@contest-atlas`,
      start: phase.start,
      end: phase.end,
      title: `${lang === "zh" ? contest.short_zh : contest.short_en} · ${phaseLabel(phase.phase)}`,
      description: lang === "zh" ? phase.note_zh : phase.note_en,
      url: contest.official_url,
    }));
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
