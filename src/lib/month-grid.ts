import type { Contest, SeasonPhase } from "@/data/types";

/** One phase touching one day. */
export type DayEvent = {
  contest: Contest;
  phase: SeasonPhase;
  /**
   * How the phase sits on that day. A same-day phase (start === end) is a
   * `start` — it is the day itself, not a window that happens to close there.
   */
  kind: "start" | "end" | "span";
};

/** One cell of the month grid, including the leading/trailing days of the neighbours. */
export type GridCell = {
  /** `YYYY-MM-DD`. */
  iso: string;
  day: number;
  /** False for the padding days borrowed from the previous/next month. */
  inMonth: boolean;
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function isoOf(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  // Day 0 of the NEXT month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function cellOf(date: Date, inMonth: boolean): GridCell {
  return {
    iso: isoOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()),
    day: date.getUTCDate(),
    inMonth,
  };
}

/**
 * Monday-first grid for `month`, padded to whole weeks with the neighbouring
 * months' days. Always 7 columns; 5 rows for a 28–30 day month that starts on
 * Monday, 6 otherwise.
 */
export function monthMatrix(year: number, month: number): GridCell[][] {
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells: GridCell[] = [];

  for (let i = 0; i < lead; i += 1) {
    cells.push(cellOf(new Date(Date.UTC(year, month - 1, -(lead - i - 1))), false));
  }
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    cells.push({ iso: isoOf(year, month, day), day, inMonth: true });
  }
  const tail = (7 - (cells.length % 7)) % 7;
  for (let i = 1; i <= tail; i += 1) {
    cells.push(cellOf(new Date(Date.UTC(year, month, i)), false));
  }

  const weeks: GridCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Every phase of every non-periodic contest that covers `iso`, ordered for display. */
export function eventsOnDay(list: Contest[], iso: string): DayEvent[] {
  const out: DayEvent[] = [];
  for (const contest of list) {
    // Standing platforms have no single final day. A stray season must not
    // land on the grid while the month count (which already skips them) stays
    // quiet — the two views would disagree.
    if (contest.periodic) continue;
    for (const phase of contest.season) {
      if (phase.start > iso || phase.end < iso) continue;
      const kind = phase.start === iso ? "start" : phase.end === iso ? "end" : "span";
      out.push({ contest, phase, kind });
    }
  }
  return out.sort(
    (a, b) =>
      a.phase.start.localeCompare(b.phase.start) ||
      b.contest.popularity - a.contest.popularity ||
      a.contest.id.localeCompare(b.contest.id),
  );
}

/**
 * One entry per CONTEST active that day. A contest can have several phases
 * covering the same day (registration ends the morning the prelim starts), and
 * a day cell is far too small to repeat the name — the phase-level detail
 * belongs in the day agenda, not the grid.
 *
 * Keeps the first (earliest-starting, most popular) event per contest, which
 * is the phase the visitor most likely cares about.
 */
export function uniqueContests(events: DayEvent[]): DayEvent[] {
  const seen = new Set<string>();
  const out: DayEvent[] = [];
  for (const event of events) {
    if (seen.has(event.contest.id)) continue;
    seen.add(event.contest.id);
    out.push(event);
  }
  return out;
}

/**
 * Day → events for every day OF `month` (padding days are not filled; they
 * belong to a month the visitor has not opened). Days with nothing are absent
 * from the map, so `has` is the cheap "is this cell busy" test.
 */
export function monthEvents(list: Contest[], year: number, month: number): Map<string, DayEvent[]> {
  const map = new Map<string, DayEvent[]>();
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    const iso = isoOf(year, month, day);
    const hits = eventsOnDay(list, iso);
    if (hits.length > 0) map.set(iso, hits);
  }
  return map;
}
