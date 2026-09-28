import type {
  Contest,
  ContestQuery,
  ContestStatus,
  Lang,
  PhaseKey,
  SeasonPhase,
} from "@/data/types";

const LIVE = new Set<PhaseKey>(["prelim", "regional", "final", "contest", "workshop"]);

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

export function overlapsMonth(phase: SeasonPhase, year: number, month: number): boolean {
  const monthStart = `${year}-${pad(month)}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEnd = `${year}-${pad(month)}-${pad(last)}`;
  return phase.start <= monthEnd && phase.end >= monthStart;
}

export function contestsInMonth(list: Contest[], year: number, month: number): Contest[] {
  return list.filter(
    (contest) =>
      !contest.periodic && contest.season.some((phase) => overlapsMonth(phase, year, month)),
  );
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

function nextDeadline(contest: Contest, today: string): number {
  if (contest.periodic) return 99999999;
  const regs = contest.season
    .filter((phase) => phase.phase === "registration" && phase.end >= today)
    .map((phase) => phase.end)
    .sort();
  if (regs[0]) return dateNum(regs[0]);
  const ends = contest.season.map((phase) => phase.end).filter((end) => end >= today).sort();
  if (ends[0]) return dateNum(ends[0]);
  const all = contest.season.map((phase) => phase.end).sort();
  return all.length ? dateNum(all[all.length - 1]!) : 99999999;
}

export function filterContests(list: Contest[], query: ContestQuery, today = todayISO()): Contest[] {
  const q = query.q?.trim().toLowerCase();
  const filtered = list.filter((contest) => {
    if (q) {
      const blob = [
        contest.name_zh,
        contest.name_en,
        contest.short_zh,
        contest.short_en,
        contest.organizer_zh,
        contest.organizer_en,
        contest.summary_zh,
        contest.summary_en,
        ...contest.tags,
      ]
        .join(" ")
        .toLowerCase();
      if (!blob.includes(q)) return false;
    }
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
    if (query.month && query.month >= 1 && query.month <= 12) {
      const year = query.year ?? Number(today.slice(0, 4));
      if (contest.periodic) return true;
      if (!contest.season.some((phase) => overlapsMonth(phase, year, query.month!))) return false;
    }
    return true;
  });

  const sort = query.sort ?? "start";
  return filtered.sort((a, b) => {
    if (sort === "hot") return b.popularity - a.popularity || a.id.localeCompare(b.id);
    if (sort === "deadline") return nextDeadline(a, today) - nextDeadline(b, today) || b.popularity - a.popularity;
    return nextStart(a, today) - nextStart(b, today) || b.popularity - a.popularity;
  });
}

export function relatedContests(list: Contest[], contest: Contest): Contest[] {
  return list
    .filter((item) => item.id !== contest.id && item.category === contest.category)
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

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return `${year}-${month}-${day}`;
}

function icsEscape(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll(",", "\\,").replaceAll(";", "\\;");
}

export function downloadIcs(
  filename: string,
  events: { uid: string; start: string; end: string; title: string; description: string; url: string }[],
): void {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Contest Atlas//ZH", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${icsEscape(event.uid)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${event.start.replaceAll("-", "")}`,
      `DTEND;VALUE=DATE:${addDays(event.end, 1).replaceAll("-", "")}`,
      `SUMMARY:${icsEscape(event.title)}`,
      `DESCRIPTION:${icsEscape(event.description)}`,
      `URL:${event.url}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}

export function nearestPhase(contest: Contest, today = todayISO()): SeasonPhase | undefined {
  const future = contest.season.filter((phase) => phase.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  if (future[0]) return future[0];
  return [...contest.season].sort((a, b) => b.start.localeCompare(a.start))[0];
}
