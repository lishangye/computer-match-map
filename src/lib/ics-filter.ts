import type { Contest, Lang, PhaseKey, SeasonPhase } from "../data/types.ts";
import {
  catalogIcsEvents,
  overlapsMonth,
  todayISO,
  type IcsEvent,
} from "./contest.ts";
import { parseIntegerInRange } from "./query-params.ts";

/**
 * Query handling for the subscribable calendar feed (`/api/ics`).
 *
 * Kept pure so the filtering rules can be tested without a request. The
 * month filter previously read a missing `year` as `Number(null) === 0`,
 * which matched no phase and silently returned an empty calendar for
 * `?month=5`. The site's list filter treats a month without a year as the
 * current year, and this does the same.
 */
export type IcsQuery = {
  contest?: string | null;
  category?: string | null;
  year?: string | null;
  month?: string | null;
};

type ParsedIcsQuery = {
  slug: string;
  category: string;
  year: number | undefined;
  month: number | undefined;
};

function parseIcsQuery(query: IcsQuery, today: string): ParsedIcsQuery {
  const slug = query.contest ?? "";
  const category = query.category ?? "";
  const month = parseIntegerInRange(query.month, 1, 12);
  const hasMonth = month !== undefined;
  // Only a month filter implies a year. A bare feed (no month, no year) must
  // keep returning every year rather than quietly defaulting to this one.
  const yearSource =
    query.year === null || query.year === undefined
      ? hasMonth
        ? today.slice(0, 4)
        : null
      : query.year;
  const year = parseIntegerInRange(yearSource, 2000);
  return { slug, category, year, month };
}

function selectContestsByQuery(
  contests: readonly Contest[],
  parsed: ParsedIcsQuery,
): Contest[] {
  let selected = [...contests];
  if (parsed.slug) {
    selected = selected.filter((contest) => contest.slug === parsed.slug);
  } else if (parsed.category && parsed.category !== "all") {
    selected = selected.filter((contest) => contest.category === parsed.category);
  }

  if (!parsed.slug && parsed.month !== undefined && parsed.year !== undefined) {
    const year = parsed.year;
    const month = parsed.month;
    selected = selected.filter((contest) =>
      contest.season.some((phase) => overlapsMonth(phase, year, month)),
    );
  } else if (!parsed.slug && parsed.year !== undefined) {
    const year = parsed.year;
    selected = selected.filter((contest) =>
      contest.season.some((phase) => phase.start.startsWith(`${year}-`)),
    );
  }
  return selected;
}

export function selectIcsContests(
  contests: readonly Contest[],
  query: IcsQuery,
  today = todayISO(),
): Contest[] {
  return selectContestsByQuery(contests, parseIcsQuery(query, today));
}

function eventOverlapsMonth(
  event: Pick<IcsEvent, "start" | "end">,
  year: number,
  month: number,
): boolean {
  // overlapsMonth only reads start/end; event dates use the same inclusive
  // Asia/Shanghai calendar-day range as phases.
  return overlapsMonth({ start: event.start, end: event.end } as SeasonPhase, year, month);
}

/**
 * Full generated feed events narrowed by the query.
 *
 * Each contest's whole season is generated before period filtering so UIDs
 * are assigned exactly as in the all-contests, single-contest and personal
 * feeds. Out-of-range sibling phases are dropped only at the event level;
 * `contest=<slug>` still overrides category/year/month as documented on the
 * endpoint.
 */
export function selectIcsEvents(
  contests: readonly Contest[],
  query: IcsQuery,
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
  today = todayISO(),
): IcsEvent[] {
  const parsed = parseIcsQuery(query, today);
  const events = catalogIcsEvents(selectContestsByQuery(contests, parsed), lang, phaseLabel);
  if (parsed.slug) return events;

  const { year, month } = parsed;
  if (month !== undefined && year !== undefined) {
    return events.filter((event) => eventOverlapsMonth(event, year, month));
  }
  if (year !== undefined) {
    return events.filter((event) => event.start.startsWith(`${year}-`));
  }
  return events;
}
