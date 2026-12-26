import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import {
  buildCollection,
  COLLECTION_IDS,
  COLLECTION_PATHS,
  CLOSING_SOON_COLLECTION_DAYS,
} from "./collections.ts";

const TODAY = "2026-06-15";

function shift(day: string, amount: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

let counter = 0;

function phase(start: string, end: string): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)),
    phase: "registration",
    start,
    end,
    note_zh: "",
    note_en: "",
  };
}

function makeContest(overrides: Partial<Contest> = {}): Contest {
  const slug = overrides.slug ?? `probe-${++counter}`;
  return {
    id: slug,
    slug,
    name_zh: `赛事 ${slug}`,
    name_en: `Contest ${slug}`,
    short_zh: `短 ${slug}`,
    short_en: `Short ${slug}`,
    category: "algorithm",
    audience: "college",
    format: { team: "individual", venue: "onsite" },
    organizer_zh: "主办方",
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
    season: [phase(TODAY, shift(TODAY, 5))],
    periodic: false,
    featured: false,
    popularity: 50,
    tags: [],
    ...overrides,
  };
}

function withDeadline(slug: string, days: number, overrides: Partial<Contest> = {}): Contest {
  return makeContest({
    slug,
    season: [phase(TODAY, shift(TODAY, days))],
    ...overrides,
  });
}

describe("collection catalog", () => {
  it("keeps one unique path per collection", () => {
    assert.deepEqual(Object.keys(COLLECTION_PATHS), [...COLLECTION_IDS]);
    const paths = Object.values(COLLECTION_PATHS);
    assert.equal(new Set(paths).size, paths.length);
    assert.deepEqual(paths, [
      "/closing-soon",
      "/ai",
      "/cash-prizes",
      "/online",
      "/open-to-all",
    ]);
  });
});

describe("closing soon collection", () => {
  it("lists every active contest closing within 14 days, sorted by deadline", () => {
    const entries = [
      withDeadline("later-14", 14),
      withDeadline("soon-0", 0),
      withDeadline("mid-5", 5),
      withDeadline("outside-15", 15),
      withDeadline("ended-1", -1),
      makeContest({ slug: "periodic", periodic: true }),
    ];
    const result = buildCollection("closingSoon", entries, TODAY);
    assert.equal(result.mode, "14d");
    assert.equal(result.windowDays, CLOSING_SOON_COLLECTION_DAYS);
    assert.deepEqual(
      result.contests.map((contest) => contest.slug),
      ["soon-0", "mid-5", "later-14"],
    );
    assert.deepEqual(result.query, { sort: "deadline", closingDays: 14 });
  });

  it("falls back to the top 12 soonest actionable deadlines below 3 matches", () => {
    const entries = Array.from({ length: 15 }, (_, index) =>
      withDeadline(`d-${String(index).padStart(2, "0")}`, 20 + index),
    );
    const result = buildCollection("closingSoon", entries, TODAY);
    assert.equal(result.mode, "soonest");
    assert.equal(result.windowDays, null);
    assert.equal(result.contests.length, 12);
    assert.equal(result.contests[0]?.slug, "d-00");
    assert.equal(result.contests[11]?.slug, "d-11");
    assert.deepEqual(result.query, { sort: "deadline" });
  });

  it("is empty and honest when nothing has an actionable deadline", () => {
    const result = buildCollection("closingSoon", [], TODAY);
    assert.equal(result.contests.length, 0);
    assert.equal(result.mode, "soonest");
    assert.equal(result.windowDays, null);
    assert.equal(result.totalPrizeUsd, 0);
  });
});

describe("category, venue and audience collections", () => {
  it("filters active AI contests and sorts by deadline", () => {
    const entries = [
      withDeadline("ai-late", 12, { category: "ai" }),
      withDeadline("ai-early", 2, { category: "ai" }),
      withDeadline("systems", 1, { category: "systems" }),
      makeContest({
        slug: "ai-ended",
        category: "ai",
        season: [phase(shift(TODAY, -10), shift(TODAY, -1))],
      }),
    ];
    const result = buildCollection("ai", entries, TODAY);
    assert.deepEqual(
      result.contests.map((contest) => contest.slug),
      ["ai-early", "ai-late"],
    );
    assert.deepEqual(result.query, { category: "ai", sort: "deadline" });
  });

  it("keeps only online venue contests, excluding onsite and hybrid", () => {
    const entries = [
      withDeadline("online-late", 9, { format: { team: "individual", venue: "online" } }),
      withDeadline("online-early", 1, { format: { team: "team", venue: "online" } }),
      withDeadline("onsite", 2, { format: { team: "individual", venue: "onsite" } }),
      withDeadline("hybrid", 3, { format: { team: "both", venue: "hybrid" } }),
    ];
    const result = buildCollection("online", entries, TODAY);
    assert.deepEqual(
      result.contests.map((contest) => contest.slug),
      ["online-early", "online-late"],
    );
    assert.deepEqual(result.query, { venue: "online", sort: "deadline" });
  });

  it("keeps only open-audience contests and sorts by deadline", () => {
    const entries = [
      withDeadline("open-late", 8, { audience: "open" }),
      withDeadline("open-early", 4, { audience: "open" }),
      withDeadline("college", 1, { audience: "college" }),
      withDeadline("middle", 2, { audience: "middle" }),
    ];
    const result = buildCollection("openToAll", entries, TODAY);
    assert.deepEqual(
      result.contests.map((contest) => contest.slug),
      ["open-early", "open-late"],
    );
    assert.deepEqual(result.query, { audience: "open", sort: "deadline" });
  });
});

describe("cash prize collection", () => {
  it("filters structured cash prizes, orders by prize descending and totals the pool", () => {
    const entries = [
      withDeadline("prize-1k", 3, { prize_usd: 1000 }),
      withDeadline("prize-50k", 10, { prize_usd: 50000 }),
      withDeadline("prize-10k", 2, { prize_usd: 10000 }),
      withDeadline("no-prize", 1),
      withDeadline("zero-prize", 2, { prize_usd: 0 }),
      makeContest({
        slug: "ended-prize",
        prize_usd: 99999,
        season: [phase(shift(TODAY, -5), shift(TODAY, -1))],
      }),
    ];
    const result = buildCollection("cashPrizes", entries, TODAY);
    assert.deepEqual(
      result.contests.map((contest) => contest.slug),
      ["prize-50k", "prize-10k", "prize-1k"],
    );
    assert.equal(result.totalPrizeUsd, 61000);
    assert.deepEqual(result.query, { minPrize: 1, sort: "prize" });
  });

  it("returns a clean empty result when no active contest lists a cash prize", () => {
    const result = buildCollection("cashPrizes", [withDeadline("no-prize", 4)], TODAY);
    assert.deepEqual(result.contests, []);
    assert.equal(result.totalPrizeUsd, 0);
  });
});
