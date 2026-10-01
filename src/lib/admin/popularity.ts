/**
 * Ranking preview for the contest console.
 *
 * `popularity` is a hand-entered 0–100 number, but it is load-bearing: it is
 * the default `order by` in the catalog query, the `hot` sort key on the public
 * list, and the tie-break for the `start`, `deadline` and `relevance` sorts
 * (`contest.ts`). An operator editing it has no way to see the site-wide
 * consequence, and the console list shows a real `favorites N` count right
 * beside the hand-typed number — which reads as if the one were computed from
 * the other. They are not connected at all.
 *
 * So the console gets an explicit preview of the resulting order, and the
 * sort rules live here as pure functions rather than being re-derived in JSX.
 */

export type RankableContest = {
  slug: string;
  name: string;
  popularity: number;
  favoriteCount: number;
};

export type RankedContest = RankableContest & {
  /** 1-based position in the default `hot` order. */
  rank: number;
  /** True when another contest shares this popularity value. */
  tied: boolean;
};

/**
 * Order exactly as the front-end's `hot` sort does: popularity descending,
 * then id ascending so the order is stable and matches `contest.ts`.
 */
export function rankByPopularity(list: RankableContest[]): RankedContest[] {
  const ordered = [...list].sort(
    (a, b) => b.popularity - a.popularity || a.slug.localeCompare(b.slug),
  );
  return ordered.map((contest, index) => {
    const previous = ordered[index - 1];
    const next = ordered[index + 1];
    return {
      ...contest,
      rank: index + 1,
      tied: previous?.popularity === contest.popularity || next?.popularity === contest.popularity,
    };
  });
}

/** How many distinct popularity values are in use. A flat 1 means no signal. */
export function distinctPopularityCount(list: RankableContest[]): number {
  return new Set(list.map((item) => item.popularity)).size;
}

/**
 * Where one contest would land if its popularity changed, holding the rest of
 * the catalog fixed. This is the "what does my edit do?" question, answered
 * without saving and reloading.
 */
export function previewPosition(
  list: RankableContest[],
  slug: string,
  popularity: number,
): number | null {
  const target = list.find((item) => item.slug === slug);
  if (!target) return null;
  const hypothetical = list.map((item) =>
    item.slug === slug ? { ...item, popularity } : item,
  );
  const ranked = rankByPopularity(hypothetical);
  return ranked.find((item) => item.slug === slug)?.rank ?? null;
}

/** Which rank a contest currently holds, or null if the slug is unknown. */
export function currentPosition(list: RankableContest[], slug: string): number | null {
  return previewPosition(list, slug, list.find((item) => item.slug === slug)?.popularity ?? 0);
}
