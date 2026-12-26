// Relative imports, not `@/`: exercised by `node --test` via `prize.test.ts`.
import type { Contest, Lang } from "../data/types.ts";

/**
 * Normalize a raw prize value to a positive whole-dollar amount.
 *
 * Only real numbers are accepted here: empty strings, null, booleans and
 * numeric strings are handled at the input boundaries (store, sync, admin).
 */
export function normalizePrizeUsd(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : undefined;
}

function trimZero(value: string): string {
  return value.replace(/\.0+$/, "");
}

/** Format a USD cash prize, e.g. `$50,000` or compact `$50K` / `$1.2M`. */
export function formatPrizeUsd(
  amount: number,
  _lang: Lang,
  opts: { compact?: boolean } = {},
): string {
  const normalized = normalizePrizeUsd(amount) ?? 0;
  if (opts.compact) {
    if (normalized >= 1_000_000) {
      const millions = normalized / 1_000_000;
      const digits = millions >= 10 ? 0 : 1;
      return `$${trimZero(millions.toFixed(digits))}M`;
    }
    if (normalized >= 1_000) {
      const thousands = normalized / 1_000;
      const digits = thousands >= 100 ? 0 : 1;
      return `$${trimZero(thousands.toFixed(digits))}K`;
    }
    return `$${normalized}`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(normalized);
}

/** Sum the structured prizes across a list of contests. */
export function totalPrizePoolUsd(contests: readonly Pick<Contest, "prize_usd">[]): number {
  let total = 0;
  for (const contest of contests) {
    total += normalizePrizeUsd(contest.prize_usd) ?? 0;
  }
  return total;
}
