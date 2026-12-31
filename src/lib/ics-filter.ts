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

/**
 * Whether a phase or generated event belongs to the requested feed period.
 *
 * Matching uses the source calendar-day range in Asia/Shanghai, never the
 * UTC-converted ICS instants: a month includes any inclusive range that
 * overlaps it, and a year-only filter keeps ranges starting in that year.
 * An absent/invalid explicit year leaves the period unfiltered, matching the
 * existing fallback behavior.
 */
function matchesIcsPeriod(
  range: Pick<SeasonPhase, "start" | "end">,
  year: number | undefined,
  month: number | undefined,
): boolean {
  if (year === undefined) return true;
  if (month !== undefined) return overlapsMonth(range, year, month);
  return range.start.startsWith(`${year}-`);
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

  if (!parsed.slug && parsed.year !== undefined) {
    const { year, month } = parsed;
    selected = selected.filter((contest) =>
      contest.season.some((phase) => matchesIcsPeriod(phase, year, month)),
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
  return events.filter((event) => matchesIcsPeriod(event, year, month));
}
