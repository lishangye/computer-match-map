// Relative imports, not `@/`: this module is exercised by `node --test` via
// `collections.test.ts`, and bare node cannot resolve the path alias.
import type { Contest, ContestQuery } from "../data/types.ts";
import { actionableDeadlines } from "./closing-soon.ts";
import { nextActionablePhase, publicContests, todayISO } from "./contest.ts";
import { normalizePrizeUsd, totalPrizePoolUsd } from "./prize.ts";

/**
 * Programmatic SEO collections.
 *
 * Each collection is a pure view over the live public catalog: hidden and
 * ended contests never appear, and the same `today` (Asia/Shanghai calendar
 * day) drives both the filter and the ordering. The five pages share one
 * definition so a route, its JSON-LD and its "open in full directory" link
 * cannot disagree about what the collection contains.
 */
export const COLLECTION_IDS = [
  "closingSoon",
  "ai",
  "cashPrizes",
  "online",
  "openToAll",
] as const;

export type CollectionId = (typeof COLLECTION_IDS)[number];

export const COLLECTION_PATHS = {
  closingSoon: "/closing-soon",
  ai: "/ai",
  cashPrizes: "/cash-prizes",
  online: "/online",
  openToAll: "/open-to-all",
} as const satisfies Record<CollectionId, string>;

/** Window for the primary "closing soon" collection. */
export const CLOSING_SOON_COLLECTION_DAYS = 14;
/** Below this many matches the 14-day view is too thin to be useful. */
export const CLOSING_SOON_COLLECTION_MIN = 3;
/** Fallback list size when fewer than three contests close within 14 days. */
export const CLOSING_SOON_COLLECTION_FALLBACK_SIZE = 12;

export type CollectionMode = "14d" | "soonest" | "filter";

export type CollectionResult = {
  id: CollectionId;
  contests: Contest[];
  /** Calendar-day window the heading may honestly claim, or null for soonest/filter. */
  windowDays: number | null;
  mode: CollectionMode;
  /** Sum of structured cash prizes across the returned contests. */
  totalPrizeUsd: number;
  /** Query params that reproduce this collection in `/contest`. */
  query: Partial<ContestQuery>;
};

function deadlineKey(contest: Contest, today: string): string {
  return nextActionablePhase(contest, today)?.end ?? "9999-12-31";
}

function sortByDeadline(list: readonly Contest[], today: string): Contest[] {
  return [...list].sort(
    (a, b) =>
      deadlineKey(a, today).localeCompare(deadlineKey(b, today)) ||
      b.popularity - a.popularity ||
      a.slug.localeCompare(b.slug),
  );
}

function sortByPrize(list: readonly Contest[]): Contest[] {
  return [...list].sort((a, b) => {
    const pa = normalizePrizeUsd(a.prize_usd) ?? 0;
    const pb = normalizePrizeUsd(b.prize_usd) ?? 0;
    return pb - pa || b.popularity - a.popularity || a.slug.localeCompare(b.slug);
  });
}

/**
 * Build one collection from the catalog.
 *
 * `closingSoon` widens honestly: when at least three contests end within 14
 * days it lists every one in that window; otherwise it falls back to the top
 * 12 soonest actionable deadlines and reports `windowDays: null` so the page
 * does not claim a 14-day window it could not fill.
 */
export function buildCollection(
  id: CollectionId,
  contests: readonly Contest[],
  today: string = todayISO(),
): CollectionResult {
  const active = publicContests(
    contests.filter((contest) => !(contest as Contest & { hidden?: boolean }).hidden),
    today,
  );

  if (id === "closingSoon") {
    const deadlines = actionableDeadlines(active, today);
    const bySlug = new Map(active.map((contest) => [contest.slug, contest]));
    const inWindow = deadlines.filter((item) => item.daysLeft <= CLOSING_SOON_COLLECTION_DAYS);
    const useWindow = inWindow.length >= CLOSING_SOON_COLLECTION_MIN;
    const picked = useWindow
      ? inWindow
      : deadlines.slice(0, CLOSING_SOON_COLLECTION_FALLBACK_SIZE);
    const list = picked
      .map((item) => bySlug.get(item.slug))
      .filter((contest): contest is Contest => Boolean(contest));
    return {
      id,
      contests: list,
      windowDays: useWindow ? CLOSING_SOON_COLLECTION_DAYS : null,
      mode: useWindow ? "14d" : "soonest",
      totalPrizeUsd: totalPrizePoolUsd(list),
      query: useWindow
        ? { sort: "deadline", closingDays: CLOSING_SOON_COLLECTION_DAYS }
        : { sort: "deadline" },
    };
  }

  if (id === "ai") {
    const list = sortByDeadline(
      active.filter((contest) => contest.category === "ai"),
      today,
    );
    return {
      id,
      contests: list,
      windowDays: null,
      mode: "filter",
      totalPrizeUsd: totalPrizePoolUsd(list),
      query: { category: "ai", sort: "deadline" },
    };
  }

  if (id === "cashPrizes") {
    const list = sortByPrize(
      active.filter((contest) => (normalizePrizeUsd(contest.prize_usd) ?? 0) >= 1),
    );
    return {
      id,
      contests: list,
      windowDays: null,
      mode: "filter",
      totalPrizeUsd: totalPrizePoolUsd(list),
      query: { minPrize: 1, sort: "prize" },
    };
  }

  if (id === "online") {
    const list = sortByDeadline(
      active.filter((contest) => contest.format.venue === "online"),
      today,
    );
    return {
      id,
      contests: list,
      windowDays: null,
      mode: "filter",
      totalPrizeUsd: totalPrizePoolUsd(list),
      query: { venue: "online", sort: "deadline" },
    };
  }

  const list = sortByDeadline(
    active.filter((contest) => contest.audience === "open"),
    today,
  );
  return {
    id,
    contests: list,
    windowDays: null,
    mode: "filter",
    totalPrizeUsd: totalPrizePoolUsd(list),
    query: { audience: "open", sort: "deadline" },
  };
}
