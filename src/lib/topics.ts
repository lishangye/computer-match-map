// Relative imports, not `@/`: exercised by `node --test` via `topics.test.ts`.
import type { Contest, SeasonPhase } from "../data/types.ts";
import { publicContests, nextActionablePhase } from "./contest.ts";
import { totalPrizePoolUsd } from "./prize.ts";

/**
 * Category and year topic pages are deterministic views over the live public
 * catalog. Only categories/years that currently contain at least one public,
 * non-hidden, non-ended contest are generated, linked and added to the sitemap,
 * which keeps empty template pages and infinite calendar year URLs impossible.
 */
export const CATEGORY_TOPIC_IDS = ["oi", "algorithm", "ctf", "systems", "dev", "online"] as const;
export type CategoryTopicId = (typeof CATEGORY_TOPIC_IDS)[number];

export function isCategoryTopicId(value: string): value is CategoryTopicId {
  return (CATEGORY_TOPIC_IDS as readonly string[]).includes(value);
}

export function categoryTopicPath(category: CategoryTopicId): string {
  return `/category/${category}`;
}

export function yearTopicPath(year: number): string {
  return `/year/${year}`;
}

/** `YYYY` only; a year with no public calendar data still returns null later. */
export function parseYearParam(value: string): number | null {
  if (!/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
}

type MaybeHidden = Contest & { hidden?: boolean };

function activePublic(contests: readonly Contest[], today: string): Contest[] {
  return publicContests(
    contests.filter((contest) => !(contest as MaybeHidden).hidden),
    today,
  );
}

function validDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validPhase(phase: SeasonPhase): boolean {
  return validDay(phase.start) && validDay(phase.end) && phase.start <= phase.end;
}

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

export type TopicDateSpan = { start: string; end: string };

function spanOfPhases(phases: readonly SeasonPhase[]): TopicDateSpan | null {
  const valid = phases.filter(validPhase);
  if (valid.length === 0) return null;
  const starts = valid.map((phase) => phase.start).sort();
  const ends = valid.map((phase) => phase.end).sort();
  return { start: starts[0]!, end: ends[ends.length - 1]! };
}

export type CategoryTopic = {
  category: CategoryTopicId;
  path: string;
  contests: Contest[];
  totalPrizeUsd: number;
  dateSpan: TopicDateSpan | null;
};

export function buildCategoryTopic(
  category: CategoryTopicId,
  contests: readonly Contest[],
  today: string,
): CategoryTopic {
  const list = sortByDeadline(
    activePublic(contests, today).filter((contest) => contest.category === category),
    today,
  );
  const phases = list.flatMap((contest) => (contest.periodic ? [] : contest.season));
  return {
    category,
    path: categoryTopicPath(category),
    contests: list,
    totalPrizeUsd: totalPrizePoolUsd(list),
    dateSpan: spanOfPhases(phases),
  };
}

export type YearTopicEntry = { contest: Contest; phases: SeasonPhase[] };
export type YearTopic = {
  year: number;
  path: string;
  contests: Contest[];
  entries: YearTopicEntry[];
  totalPrizeUsd: number;
  dateSpan: TopicDateSpan | null;
};

function phaseOverlapsYear(phase: SeasonPhase, year: number): boolean {
  if (!validPhase(phase)) return false;
  const startYear = Number(phase.start.slice(0, 4));
  const endYear = Number(phase.end.slice(0, 4));
  return startYear <= year && endYear >= year;
}

function phasesInYear(contest: Contest, year: number): SeasonPhase[] {
  if (contest.periodic) return [];
  return contest.season
    .filter((phase) => phaseOverlapsYear(phase, year))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.phase.localeCompare(b.phase));
}

export function buildYearTopic(
  year: number,
  contests: readonly Contest[],
  today: string,
): YearTopic | null {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  const entries: YearTopicEntry[] = [];
  for (const contest of activePublic(contests, today)) {
    const phases = phasesInYear(contest, year);
    if (phases.length > 0) entries.push({ contest, phases });
  }
  if (entries.length === 0) return null;
  entries.sort(
    (a, b) =>
      a.phases[0]!.start.localeCompare(b.phases[0]!.start) ||
      b.contest.popularity - a.contest.popularity ||
      a.contest.slug.localeCompare(b.contest.slug),
  );
  const allPhases = entries.flatMap((entry) => entry.phases);
  const list = entries.map((entry) => entry.contest);
  return {
    year,
    path: yearTopicPath(year),
    contests: list,
    entries,
    totalPrizeUsd: totalPrizePoolUsd(list),
    dateSpan: spanOfPhases(allPhases),
  };
}

export type TopicIndex = {
  categories: CategoryTopicId[];
  years: number[];
};

/** Available topic IDs from real public data; used for links, discovery and sitemap. */
export function buildTopicIndex(
  contests: readonly Contest[],
  today: string,
): TopicIndex {
  const active = activePublic(contests, today);
  const categories: CategoryTopicId[] = CATEGORY_TOPIC_IDS.filter(
    (category) => active.some((contest) => contest.category === category),
  );
  const yearsSet = new Set<number>();
  for (const contest of active) {
    if (contest.periodic) continue;
    for (const phase of contest.season) {
      if (!validPhase(phase)) continue;
      const startYear = Number(phase.start.slice(0, 4));
      const endYear = Number(phase.end.slice(0, 4));
      const from = Math.max(2000, startYear);
      const to = Math.min(2100, endYear);
      for (let year = from; year <= to; year += 1) yearsSet.add(year);
    }
  }
  // Keep the range bounded even if one record has a wide multi-year window.
  const years = [...yearsSet].filter((year) => buildYearTopic(year, active, today) !== null).sort((a, b) => a - b);
  return { categories, years };
}

export function availableCategoryTopics(
  contests: readonly Contest[],
  today: string,
): CategoryTopic[] {
  return buildTopicIndex(contests, today).categories.map((category) =>
    buildCategoryTopic(category, contests, today),
  );
}

export function availableYearTopics(
  contests: readonly Contest[],
  today: string,
): YearTopic[] {
  return buildTopicIndex(contests, today).years
    .map((year) => buildYearTopic(year, contests, today))
    .filter((topic): topic is YearTopic => topic !== null);
}

export function categoryTopicForPath(category: string): CategoryTopicId | null {
  return isCategoryTopicId(category) ? category : null;
}

export function adjacentCategoryTopic(
  category: CategoryTopicId,
  index: CategoryTopicId[],
): { prev?: CategoryTopicId; next?: CategoryTopicId } {
  const at = index.indexOf(category);
  return {
    prev: at > 0 ? index[at - 1] : undefined,
    next: at >= 0 && at < index.length - 1 ? index[at + 1] : undefined,
  };
}

export function adjacentYearTopic(
  year: number,
  years: number[],
): { prev?: number; next?: number } {
  const at = years.indexOf(year);
  return {
    prev: at > 0 ? years[at - 1] : undefined,
    next: at >= 0 && at < years.length - 1 ? years[at + 1] : undefined,
  };
}
