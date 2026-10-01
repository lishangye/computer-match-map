/**
 * Pagination input clamping, shared by every admin list.
 *
 * Why this exists: four admin lists used to hardcode their own ceiling
 * (`limit 200` for tokens and sessions, `limit 100` for notices, and no limit
 * at all for users) and none of them said so. A truncated list rendered as if
 * it were the whole list is worse than no list — for an audit log it silently
 * removes the very history you open it to find.
 *
 * So the rule is: every paged list takes `{limit, offset}`, clamps both, and
 * returns a `total` alongside the rows. The page shows the real count, so
 * "there are more" is always visible rather than inferred from absence.
 *
 * Pure and dependency-free so the clamping itself is unit-testable without a
 * database or a server function.
 */

/** Upper bound on one page. A console list is never worth 10k rows at once. */
export const MAX_PAGE_SIZE = 200;

/** Default page size when the caller does not ask for one. */
export const DEFAULT_PAGE_SIZE = 50;

export type PageInput = {
  limit?: unknown;
  offset?: unknown;
};

export type Page = {
  limit: number;
  offset: number;
};

/** One page of results plus the unfiltered total, so callers can show it. */
export type Paged<T> = {
  rows: T[];
  total: number;
  limit: number;
  offset: number;
};

function toInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  // A query string arrives as text; `?limit=20` is a request for 20 rows, not a
  // malformed one. Rejecting it would silently fall back to the default.
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return null;
}

/**
 * Clamp untrusted paging input into a usable page.
 *
 * `limit` is clamped to `[1, MAX_PAGE_SIZE]`; `offset` to `>= 0`. Non-numeric
 * and missing values fall back to the defaults rather than throwing, because
 * these arrive from pagination buttons and must not be able to 500 the page.
 */
export function clampPage(input?: PageInput | null): Page {
  const rawLimit = input ? toInt(input.limit) : null;
  const rawOffset = input ? toInt(input.offset) : null;
  const limit =
    rawLimit === null ? DEFAULT_PAGE_SIZE : Math.min(Math.max(rawLimit, 1), MAX_PAGE_SIZE);
  const offset = rawOffset === null ? 0 : Math.max(rawOffset, 0);
  return { limit, offset };
}

/**
 * Build the `Paged` envelope from a full result set that was already fetched.
 *
 * Used where the underlying query has to run in memory anyway (the contest
 * catalog is assembled in JS, not SQL). Slices here so the caller cannot
 * forget to, which is exactly how the un-limited user list shipped.
 */
export function paginate<T>(all: T[], page: Page): Paged<T> {
  return {
    rows: all.slice(page.offset, page.offset + page.limit),
    total: all.length,
    limit: page.limit,
    offset: page.offset,
  };
}

/**
 * What the current page actually shows, and what is still on the table.
 *
 * Takes primitives rather than a `Paged<T>` so a caller holding just counts
 * (a component that was handed `total` and a row array) does not have to
 * fabricate a `Paged` to ask the question.
 *
 * One place computes "are there more rows", because the page and the summary
 * used to derive it two different ways and the two numbers drifted.
 * `remaining` is the count after this page — the one an operator needs.
 */
export function pageSummary(input: {
  shown: number;
  total: number;
  offset: number;
}): { shown: number; from: number; to: number; total: number; remaining: number } {
  const { shown, total, offset } = input;
  return {
    shown,
    from: total === 0 ? 0 : offset + 1,
    to: offset + shown,
    total,
    remaining: Math.max(total - offset - shown, 0),
  };
}

/** Total page count, at least 1 so an empty list still has a "page 1 of 1". */
export function pageCount(total: number, limit: number): number {
  if (limit <= 0) return 1;
  return Math.max(1, Math.ceil(total / limit));
}
