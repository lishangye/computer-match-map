import type { Contest } from "../data/types.ts";
import { overlapsMonth, todayISO } from "./contest.ts";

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

export function selectIcsContests(
  contests: readonly Contest[],
  query: IcsQuery,
  today = todayISO(),
): Contest[] {
  const slug = query.contest ?? "";
  const category = query.category ?? "";
  const month = query.month === null || query.month === undefined ? Number.NaN : Number(query.month);
  const hasMonth = month >= 1 && month <= 12;
  // Only a month filter implies a year. A bare feed (no month, no year) must
  // keep returning every year rather than quietly defaulting to this one.
  const yearSource =
    query.year === null || query.year === undefined
      ? hasMonth
        ? today.slice(0, 4)
        : null
      : query.year;
  const year = yearSource === null ? Number.NaN : Number(yearSource);
  const validYear = Number.isInteger(year) && year >= 2000;

  let selected = [...contests];
  if (slug) {
    selected = selected.filter((contest) => contest.slug === slug);
  } else if (category && category !== "all") {
    selected = selected.filter((contest) => contest.category === category);
  }

  if (!slug && hasMonth && validYear) {
    selected = selected.filter((contest) =>
      contest.season.some((phase) => overlapsMonth(phase, year, month)),
    );
  } else if (!slug && validYear) {
    selected = selected.filter((contest) =>
      contest.season.some((phase) => phase.start.startsWith(`${year}-`)),
    );
  }
  return selected;
}
