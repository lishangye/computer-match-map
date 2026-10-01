// Relative, not `@/lib/contest`: reached by `node --test` through
// `trust.test.ts`, and bare node cannot resolve the `@/` alias.
import type { Lang } from "../data/types.ts";
import { formatDay, parseUpdatedAt, todayISO } from "./contest.ts";

/**
 * How much a reader should trust a contest's dates.
 *
 * The catalog is typed by hand from official sites, so the honest question on a
 * detail page is not "when was this row last written" but "did a human look at
 * it, and how long ago". Those are two different stamps and only conflating them
 * makes a record look equally authoritative whether it was checked yesterday or
 * abandoned at seed time.
 *
 * Precedence is deliberate:
 *
 *   verified  — a human confirmed the dates. Wins over age, because a record
 *               verified 6 months ago and untouched since is *known* to have
 *               been right in March; the label carries the date so the reader
 *               can judge. Age-based staleness would throw that away.
 *   stale     — written, but not verified, and not touched for a long time.
 *   fresh     — written, not verified, recently. Says nothing about correctness;
 *               that is why the UI must also render the "未核对" marker rather
 *               than let "fresh" imply "checked".
 *   unknown   — no usable stamp. Explicitly not "today": a seed row with no
 *               write time has never been reviewed, and saying otherwise is the
 *               failure mode this module exists to prevent.
 */
export type TrustVerdict = "verified" | "stale" | "fresh" | "unknown";

/** After this many days without a write, an unverified record is called stale. */
export const STALE_AFTER_DAYS = 30;

export type TrustSignals = {
  verdict: TrustVerdict;
  /** Calendar day of the last write, or null when unknown/unparseable. */
  updatedIso: string | null;
  updatedLabel: string | null;
  /** Days since the last write, or null when unknown. */
  staleDays: number | null;
  /** Calendar day a human last verified, or null when never verified. */
  verifiedIso: string | null;
  verifiedLabel: string | null;
};

/** Whole days between two `YYYY-MM-DD` calendar days. */
function daysBetween(today: string, day: string): number {
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000,
  );
}

/**
 * Resolve a `timestamptz`-shaped string to its Asia/Shanghai calendar day.
 * Returns null for missing or unparseable values — never a substitute date.
 */
function stampToDay(value: string | undefined | null): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const when = parseUpdatedAt(value);
  if (!when) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(when);
}

/**
 * Build every trust signal the UI needs in one call.
 *
 * `staleAfterDays` is a parameter rather than a constant so the threshold is
 * testable at its boundary — a hard-coded 30 would make every test either
 * trivially inside or trivially outside it.
 */
export function trustSignals(
  input: { updatedAt?: string | null; verifiedAt?: string | null },
  lang: Lang = "zh",
  today: string = todayISO(),
  staleAfterDays: number = STALE_AFTER_DAYS,
): TrustSignals {
  const updatedIso = stampToDay(input.updatedAt);
  const verifiedIso = stampToDay(input.verifiedAt);
  const staleDays = updatedIso ? daysBetween(today, updatedIso) : null;

  let verdict: TrustVerdict;
  if (verifiedIso) verdict = "verified";
  else if (updatedIso === null) verdict = "unknown";
  else if ((staleDays ?? 0) > staleAfterDays) verdict = "stale";
  else verdict = "fresh";

  return {
    verdict,
    updatedIso,
    updatedLabel: updatedIso ? formatDay(updatedIso, lang) : null,
    staleDays,
    verifiedIso,
    verifiedLabel: verifiedIso ? formatDay(verifiedIso, lang) : null,
  };
}

/**
 * Does this record need a visible warning?
 *
 * `fresh` deliberately returns false. "Recently written" is not a claim about
 * correctness, and painting every untouched-but-recent record yellow would
 * train readers to ignore the badge — the same way a permanently-red badge stops
 * meaning anything. Only `stale` and `unknown` earn a warning.
 */
export function needsTrustWarning(signals: TrustSignals): boolean {
  return signals.verdict === "stale" || signals.verdict === "unknown";
}
