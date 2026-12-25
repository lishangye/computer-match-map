import type { Contest, Lang } from "../data/types.ts";
import { statusOf, todayISO } from "./contest.ts";

/**
 * Archive view logic: contests that have finished, are not periodic, and are
 * not hidden by an operator.
 *
 * Kept separate from the public catalog (`publicContests` drops ended rows on
 * purpose so the home/list/calendar stay focused on what is actionable). The
 * archive route opts back into ended rows explicitly, which keeps that rule in
 * one place rather than weakening it for everyone.
 */

export type ArchiveContest = Contest & { hidden?: boolean };

export function archiveContests<T extends ArchiveContest>(
  list: readonly T[],
  today = todayISO(),
): T[] {
  return list.filter(
    (contest) => !contest.hidden && !contest.periodic && statusOf(contest, today) === "ended",
  );
}

/** Year used for the archive filter: the latest phase year, or 0 if undated. */
export function archiveYear(contest: Pick<Contest, "season">): number {
  let latest = 0;
  for (const phase of contest.season) {
    const end = Number(phase.end.slice(0, 4));
    const start = Number(phase.start.slice(0, 4));
    const year = Number.isFinite(end) ? end : start;
    if (Number.isFinite(year) && year > latest) latest = year;
  }
  return latest;
}

function latestEnd(contest: Pick<Contest, "season">): string {
  let latest = "";
  for (const phase of contest.season) {
    if (phase.end > latest) latest = phase.end;
  }
  return latest;
}

export function archiveYears(list: readonly ArchiveContest[], today = todayISO()): number[] {
  const years = new Set<number>();
  for (const contest of archiveContests(list, today)) {
    const year = archiveYear(contest);
    if (year > 0) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

export function filterArchive<T extends ArchiveContest>(
  list: readonly T[],
  filters: { year?: number | string; category?: string } = {},
  today = todayISO(),
): T[] {
  let rows = archiveContests(list, today);
  const category = filters.category;
  if (category && category !== "all") {
    rows = rows.filter((contest) => contest.category === category);
  }
  const year = typeof filters.year === "string" ? Number(filters.year) : filters.year;
  if (typeof year === "number" && Number.isInteger(year) && year > 0) {
    rows = rows.filter((contest) => archiveYear(contest) === year);
  }
  return rows.sort(
    (a, b) =>
      latestEnd(b).localeCompare(latestEnd(a)) ||
      a.name_zh.localeCompare(b.name_zh) ||
      a.slug.localeCompare(b.slug),
  );
}

/** Latest season year for a contest (used for display labels in the archive). */
export function archiveLabel(contest: Pick<Contest, "season">, lang: Lang): string {
  const year = archiveYear(contest);
  return year > 0 ? String(year) : lang === "zh" ? "往届" : "Past";
}
