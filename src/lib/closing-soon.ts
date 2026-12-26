// Relative imports, not `@/`: this module is exercised by `node --test` via
// `closing-soon.test.ts`, and bare node cannot resolve the path alias.
import type { Contest, PhaseKey } from "../data/types.ts";
import { nextActionablePhase, publicContests, statusOf } from "./contest.ts";
import { normalizePrizeUsd, totalPrizePoolUsd } from "./prize.ts";

/**
 * Homepage urgency summary.
 *
 * Every number and card is derived from the public catalog and the
 * Asia/Shanghai calendar day passed in by the caller. Nothing here is cached or
 * hardcoded: a fixture added or ended in the database changes the strip on the
 * next render.
 */
export const CLOSING_SOON_PRIMARY_DAYS = 7;
export const CLOSING_SOON_FALLBACK_DAYS = 14;
export const CLOSING_SOON_MIN_ITEMS = 3;
export const CLOSING_SOON_MAX_ITEMS = 6;

export type ClosingSoonMode = "7d" | "14d" | "soonest";

export type ClosingSoonItem = {
  slug: string;
  nameZh: string;
  nameEn: string;
  shortZh: string;
  shortEn: string;
  phase: PhaseKey;
  date: string;
  daysLeft: number;
  venue: Contest["format"]["venue"];
  popularity: number;
  prizeUsd?: number;
};

export type ClosingSoonStrip = {
  mode: ClosingSoonMode;
  /** The window the heading describes, or null for the catch-all soonest list. */
  windowDays: number | null;
  items: ClosingSoonItem[];
};

export type CatalogKpis = {
  /** Public contests that have not ended (including recurring series). */
  active: number;
  /** Public contests whose registration window includes today. */
  open: number;
  /** Public contests with an actionable deadline inside 0..7 days. */
  closingWithin7: number;
  /** Sum of structured cash prizes across public contests. */
  totalPrizeUsd: number;
};

function dayNumber(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
}

export function daysBetween(fromISO: string, toISO: string): number {
  const days = dayNumber(toISO) - dayNumber(fromISO);
  return Number.isFinite(days) ? Math.round(days) : NaN;
}

/** One row per public non-ended contest, using its next actionable phase. */
export function actionableDeadlines(
  contests: readonly Contest[],
  today: string,
): ClosingSoonItem[] {
  const out: ClosingSoonItem[] = [];
  for (const contest of publicContests(contests, today)) {
    const phase = nextActionablePhase(contest, today);
    if (!phase) continue;
    const daysLeft = daysBetween(today, phase.end);
    if (!Number.isFinite(daysLeft) || daysLeft < 0) continue;
    out.push({
      slug: contest.slug,
      nameZh: contest.name_zh,
      nameEn: contest.name_en,
      shortZh: contest.short_zh,
      shortEn: contest.short_en,
      phase: phase.phase,
      date: phase.end,
      daysLeft,
      venue: contest.format.venue,
      popularity: contest.popularity,
      prizeUsd: normalizePrizeUsd(contest.prize_usd),
    });
  }
  out.sort(
    (a, b) =>
      a.daysLeft - b.daysLeft ||
      b.popularity - a.popularity ||
      a.slug.localeCompare(b.slug),
  );
  return out;
}

/**
 * Pick the strip's window and heading mode.
 *
 * A "closing this week" band with one lonely card looks broken, so fewer than
 * three items inside 0..7 days widens to 14 days; if that is still sparse, the
 * strip becomes the next six actionable deadlines and the caller uses the
 * catch-all heading instead of claiming a 7-day window.
 */
export function closingSoonStrip(
  contests: readonly Contest[],
  today: string,
): ClosingSoonStrip {
  const all = actionableDeadlines(contests, today);
  const week = all.filter((item) => item.daysLeft <= CLOSING_SOON_PRIMARY_DAYS);
  if (week.length >= CLOSING_SOON_MIN_ITEMS) {
    return {
      mode: "7d",
      windowDays: CLOSING_SOON_PRIMARY_DAYS,
      items: week.slice(0, CLOSING_SOON_MAX_ITEMS),
    };
  }
  const fortnight = all.filter((item) => item.daysLeft <= CLOSING_SOON_FALLBACK_DAYS);
  if (fortnight.length >= CLOSING_SOON_MIN_ITEMS) {
    return {
      mode: "14d",
      windowDays: CLOSING_SOON_FALLBACK_DAYS,
      items: fortnight.slice(0, CLOSING_SOON_MAX_ITEMS),
    };
  }
  return {
    mode: "soonest",
    windowDays: null,
    items: all.slice(0, CLOSING_SOON_MAX_ITEMS),
  };
}

export function catalogKpis(
  contests: readonly Contest[],
  today: string,
): CatalogKpis {
  const active = publicContests(contests, today);
  const open = active.filter((contest) => statusOf(contest, today) === "open").length;
  const closingWithin7 = active.filter((contest) => {
    const phase = nextActionablePhase(contest, today);
    if (!phase) return false;
    const daysLeft = daysBetween(today, phase.end);
    return Number.isFinite(daysLeft) && daysLeft >= 0 && daysLeft <= CLOSING_SOON_PRIMARY_DAYS;
  }).length;
  return {
    active: active.length,
    open,
    closingWithin7,
    totalPrizeUsd: totalPrizePoolUsd(active),
  };
}
