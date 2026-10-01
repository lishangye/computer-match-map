import assert from "node:assert/strict";
import { test } from "node:test";
import {
  currentPosition,
  distinctPopularityCount,
  previewPosition,
  rankByPopularity,
  type RankableContest,
} from "./popularity.ts";

const contest = (slug: string, popularity: number, favoriteCount = 0): RankableContest => ({
  slug,
  name: slug.toUpperCase(),
  popularity,
  favoriteCount,
});

const list: RankableContest[] = [
  contest("noip", 90, 3),
  contest("csp", 90, 0),
  contest("cf", 99, 40),
  contest("lanqiao", 75, 0),
];

test("ranking is popularity descending, then slug ascending", () => {
  // Same order as the public `hot` sort in contest.ts, which breaks ties on id.
  assert.deepEqual(
    rankByPopularity(list).map((item) => item.slug),
    ["cf", "csp", "noip", "lanqiao"],
  );
});

test("ranking does not depend on input order", () => {
  const forward = rankByPopularity(list).map((item) => item.slug);
  const backward = rankByPopularity([...list].reverse()).map((item) => item.slug);
  assert.deepEqual(forward, backward);
});

test("ties are flagged and ranks stay 1-based and contiguous", () => {
  const ranked = rankByPopularity(list);
  assert.deepEqual(
    ranked.map((item) => item.rank),
    [1, 2, 3, 4],
  );
  // 90 is shared by two contests; 99 and 75 are alone.
  assert.deepEqual(
    ranked.map((item) => [item.slug, item.tied]),
    [
      ["cf", false],
      ["csp", true],
      ["noip", true],
      ["lanqiao", false],
    ],
  );
});

test("a single contest is not 'tied' with itself", () => {
  const [only] = rankByPopularity([contest("solo", 50)]);
  assert.equal(only.tied, false);
  assert.equal(only.rank, 1);
  assert.deepEqual(rankByPopularity([]), []);
});

test("an all-equal catalog marks every entry as tied", () => {
  const ranked = rankByPopularity([contest("a", 50), contest("b", 50), contest("c", 50)]);
  assert.ok(ranked.every((item) => item.tied));
  assert.deepEqual(ranked.map((item) => item.slug), ["a", "b", "c"]);
});

test("previewPosition answers what an edit would do, without saving", () => {
  // The question the console exists to answer: if I set lanqiao to 95, where
  // does it land?
  assert.equal(previewPosition(list, "lanqiao", 95), 2);
  assert.equal(previewPosition(list, "lanqiao", 100), 1);
  assert.equal(previewPosition(list, "lanqiao", 1), 4);
  // Holding the value constant must reproduce the current rank exactly.
  assert.equal(previewPosition(list, "lanqiao", 75), currentPosition(list, "lanqiao"));
  assert.equal(previewPosition(list, "noip", 90), 3);
  assert.equal(previewPosition(list, "unknown", 10), null);
});

test("previewPosition leaves the other contests' order alone", () => {
  const before = rankByPopularity(list).map((item) => item.slug);
  previewPosition(list, "lanqiao", 95);
  assert.deepEqual(rankByPopularity(list).map((item) => item.slug), before);
});

test("distinctPopularityCount exposes a flat ranking", () => {
  assert.equal(distinctPopularityCount(list), 3);
  // One distinct value means the "hot" order is arbitrary — worth saying out
  // loud rather than letting the operator believe the numbers mean something.
  assert.equal(distinctPopularityCount([contest("a", 50), contest("b", 50)]), 1);
  assert.equal(distinctPopularityCount([]), 0);
});

test("favorites never influence the ranking", () => {
  // The console shows `hot` next to a real favorite count, which reads as if
  // one were computed from the other. They are unrelated, and this pins it.
  const favoritesOnly: RankableContest[] = [
    contest("quiet-but-loved", 10, 500),
    contest("loud-unloved", 100, 0),
  ];
  assert.deepEqual(
    rankByPopularity(favoritesOnly).map((item) => item.slug),
    ["loud-unloved", "quiet-but-loved"],
  );
});
