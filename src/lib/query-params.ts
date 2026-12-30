import type { ContestQuery } from "../data/types.ts";

/**
 * Parse an integer query parameter within an inclusive range.
 *
 * URL search values arrive as strings. `Number("5.5")` is fractional, so it
 * must be rejected rather than truncated to a valid integer. Blank strings,
 * non-finite values and non-string/number inputs are invalid as well.
 */
export function parseIntegerInRange(
  value: unknown,
  min: number,
  max = Number.POSITIVE_INFINITY,
): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : undefined;
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Validate the public contest directory search params (`/contest`).
 *
 * Kept pure and outside the route so the real entry-point parser can be tested
 * under `node --experimental-strip-types` without loading JSX or data loaders.
 */
export function readContestQuery(search: Record<string, unknown>): ContestQuery {
  const sort = search.sort;
  return {
    q: typeof search.q === "string" && search.q ? search.q : undefined,
    category: typeof search.category === "string" ? search.category : undefined,
    audience: typeof search.audience === "string" ? search.audience : undefined,
    team: typeof search.team === "string" ? search.team : undefined,
    venue: typeof search.venue === "string" ? search.venue : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
    month: parseIntegerInRange(search.month, 1, 12),
    year: parseIntegerInRange(search.year, 2020, 2035),
    minPrize: positiveInt(search.minPrize),
    closingDays: positiveInt(search.closingDays),
    sort:
      sort === "deadline" || sort === "hot" || sort === "start" || sort === "relevance" || sort === "prize"
        ? sort
        : undefined,
    saved: search.saved === true || search.saved === "1" || search.saved === "true" ? true : undefined,
    lang: search.lang === "zh" ? "zh" : undefined,
  };
}
