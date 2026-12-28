import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contests as seedContests } from "../data/contests.ts";
import type { Contest, SeasonPhase } from "../data/types.ts";
import {
  availableCategoryTopics,
  availableYearTopics,
  buildCategoryTopic,
  buildTopicIndex,
  buildYearTopic,
  CATEGORY_TOPIC_IDS,
  categoryTopicPath,
  isCategoryTopicId,
  parseYearParam,
  yearTopicPath,
} from "./topics.ts";

const TODAY = "2026-12-28";

function phase(start: string, end: string, kind: SeasonPhase["phase"] = "contest"): SeasonPhase {
  return { year: Number(start.slice(0, 4)), phase: kind, start, end, note_zh: "", note_en: "" };
}

let counter = 0;
function makeContest(overrides: Partial<Contest> & { hidden?: boolean } = {}): Contest {
  const slug = overrides.slug ?? `topic-probe-${++counter}`;
  return {
    id: slug,
    slug,
    name_zh: `赛事 ${slug}`,
    name_en: `Contest ${slug}`,
    short_zh: slug,
    short_en: slug,
    category: "algorithm",
    audience: "open",
    format: { team: "individual", venue: "online" },
    organizer_zh: "主办",
    organizer_en: "Organizer",
    summary_zh: "简介",
    summary_en: "Summary",
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: "https://example.com/",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [phase(TODAY, "2026-12-30")],
    periodic: false,
    featured: false,
    popularity: 50,
    tags: [],
    ...overrides,
  };
}

describe("category/year topic selection", () => {
  it("keeps AI out of the generated category routes to avoid a duplicate /ai topic", () => {
    assert.equal(isCategoryTopicId("ai"), false);
    assert.equal(isCategoryTopicId("algorithm"), true);
    assert.deepEqual([...CATEGORY_TOPIC_IDS], ["oi", "algorithm", "ctf", "systems", "dev", "online"]);
    assert.equal(categoryTopicPath("algorithm"), "/category/algorithm");
    assert.equal(yearTopicPath(2027), "/year/2027");
  });

  it("parses only four-digit calendar years and rejects junk", () => {
    assert.equal(parseYearParam("2026"), 2026);
    assert.equal(parseYearParam("1999"), null);
    assert.equal(parseYearParam("26"), null);
    assert.equal(parseYearParam("2026-01"), null);
    assert.equal(parseYearParam("abc"), null);
    assert.equal(parseYearParam("9999"), null);
  });

  it("builds a category only from public, non-hidden, non-ended contests", () => {
    const entries = [
      makeContest({ slug: "algo-late", category: "algorithm", season: [phase("2026-12-29", "2027-01-05")] }),
      makeContest({ slug: "algo-early", category: "algorithm", season: [phase("2026-12-29", "2026-12-30")] }),
      makeContest({ slug: "algo-hidden", category: "algorithm", hidden: true }) as Contest,
      makeContest({ slug: "algo-ended", category: "algorithm", season: [phase("2026-01-01", "2026-02-01")] }),
      makeContest({ slug: "dev", category: "dev" }),
    ] as Contest[];
    const topic = buildCategoryTopic("algorithm", entries, TODAY);
    assert.deepEqual(
      topic.contests.map((contest) => contest.slug),
      ["algo-early", "algo-late"],
    );
    assert.equal(topic.dateSpan?.start, "2026-12-29");
    assert.equal(topic.dateSpan?.end, "2027-01-05");
    const index = buildTopicIndex(entries, TODAY);
    assert.deepEqual(index.categories, ["algorithm", "dev"]);
  });

  it("builds year topics from real dated phases only and never for undated/periodic series", () => {
    const entries = [
      makeContest({
        slug: "year-2026",
        season: [phase("2026-12-29", "2026-12-30"), phase("2026-12-31", "2026-12-31")],
      }),
      makeContest({
        slug: "cross-year",
        season: [phase("2026-10-20", "2027-03-20", "registration")],
      }),
      makeContest({ slug: "year-2027", season: [phase("2027-01-10", "2027-01-11")] }),
      makeContest({ slug: "periodic-with-dates", periodic: true, season: [phase("2026-12-05", "2026-12-06")] }),
      makeContest({ slug: "undated", season: [] }),
      makeContest({ slug: "hidden", hidden: true }) as Contest,
      makeContest({ slug: "ended", season: [phase("2026-01-01", "2026-01-02")] }),
    ] as Contest[];
    const y2026 = buildYearTopic(2026, entries, TODAY);
    assert.ok(y2026);
    assert.deepEqual(
      y2026.contests.map((contest) => contest.slug),
      ["cross-year", "year-2026"],
    );
    assert.equal(y2026.dateSpan?.start, "2026-10-20");
    assert.equal(y2026.dateSpan?.end, "2027-03-20");
    // Valid phases from 2026 include the cross-year registration window; the
    // date span is the min start and max end of the phases actually in the year.
    assert.deepEqual(buildTopicIndex(entries, TODAY).years, [2026, 2027]);
    assert.equal(buildYearTopic(2025, entries, TODAY), null);
    assert.equal(buildYearTopic(2028, entries, TODAY), null);
    assert.equal(buildYearTopic(1999, entries, TODAY), null);
  });

  it("uses the live public seed catalog for availability", () => {
    const categories = availableCategoryTopics(seedContests, TODAY).map((topic) => topic.category);
    assert.deepEqual(categories, ["algorithm", "ctf", "dev", "online"]);
    const years = availableYearTopics(seedContests, TODAY).map((topic) => topic.year);
    assert.deepEqual(years, [2026, 2027]);
    for (const topic of availableCategoryTopics(seedContests, TODAY)) {
      assert.ok(topic.contests.length > 0, `${topic.category} topic is empty`);
    }
    for (const topic of availableYearTopics(seedContests, TODAY)) {
      assert.ok(topic.contests.length > 0, `${topic.year} topic is empty`);
    }
  });
});
