import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import { freshnessOf } from "./contest.ts";

describe("freshnessOf", () => {
  it("reads the pg `timestamptz::text` shape and keeps the offset", () => {
    // 04:34 UTC is 12:34 the same day in Asia/Shanghai.
    const f = freshnessOf({ updatedAt: "2026-10-01 04:34:56.789012+00" }, "2026-10-01");
    assert.equal(f?.iso, "2026-10-01");
    assert.equal(f?.staleDays, 0);
  });

  it("reads the PGLite JS-Date shape identically", () => {
    const f = freshnessOf(
      { updatedAt: "Thu Oct 01 2026 04:34:56 GMT+0000 (Coordinated Universal Time)" },
      "2026-10-01",
    );
    assert.equal(f?.iso, "2026-10-01");
  });

  it("reads an ISO stamp", () => {
    assert.equal(freshnessOf({ updatedAt: "2026-10-01T04:34:56.789Z" }, "2026-10-01")?.iso, "2026-10-01");
  });

  it("shifts to the Asia/Shanghai day near UTC midnight instead of the UTC one", () => {
    // 23:30 UTC on Sep 30 is already Oct 1 in Asia/Shanghai. A parser that
    // dropped the offset and read it as local time could report Sep 30.
    assert.equal(freshnessOf({ updatedAt: "2026-09-30 23:30:00+00" }, "2026-10-01")?.iso, "2026-10-01");
    // And the mirror case: 00:30 UTC is still Sep 30 in Asia/Shanghai.
    assert.equal(freshnessOf({ updatedAt: "2026-09-30 00:30:00+00" }, "2026-09-30")?.iso, "2026-09-30");
  });

  it("handles a non-UTC offset", () => {
    assert.equal(freshnessOf({ updatedAt: "2026-10-01 10:00:00+08:00" }, "2026-10-01")?.iso, "2026-10-01");
  });

  it("counts stale days from today", () => {
    assert.equal(freshnessOf({ updatedAt: "2026-09-24 00:00:00+00" }, "2026-10-01")?.staleDays, 7);
  });

  it("returns null rather than inventing a date", () => {
    assert.equal(freshnessOf({}, "2026-10-01"), null);
    assert.equal(freshnessOf({ updatedAt: undefined }, "2026-10-01"), null);
    assert.equal(freshnessOf({ updatedAt: "" }, "2026-10-01"), null);
    assert.equal(freshnessOf({ updatedAt: "not a date" }, "2026-10-01"), null);
  });

  it("formats the default date in English", () => {
    const f = freshnessOf({ updatedAt: "2026-10-01 04:00:00+00" }, "2026-10-01");
    assert.equal(f?.date, "Oct 1, 2026");
  });
});

import type { Contest, SeasonPhase } from "../data/types.ts";
import { contests as seedContests } from "../data/contests.ts";
import {
  catalogIcsEvents,
  contestsInMonth,
  filterContests,
  isEnded,
  isPublicContest,
  nextUpcomingDeadline,
  phasesInMonth,
  publicContests,
  relatedContests,
  statusOf,
  todayISO,
} from "./contest.ts";

function phase(start: string, end: string, extra: Partial<SeasonPhase> = {}): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)) || 2026,
    phase: "contest",
    start,
    end,
    note_zh: "",
    note_en: "",
    ...extra,
  };
}

function contest(
  slug: string,
  season: SeasonPhase[],
  extra: Partial<Contest> = {},
): Contest {
  return {
    id: slug,
    slug,
    name_zh: slug,
    name_en: slug,
    short_zh: slug,
    short_en: slug,
    category: "oi",
    audience: "middle",
    format: { team: "individual", venue: "onsite" },
    organizer_zh: "",
    organizer_en: "",
    summary_zh: "",
    summary_en: "",
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: "https://example.com",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season,
    periodic: false,
    featured: false,
    popularity: 10,
    tags: [],
    ...extra,
  };
}

describe("ended contest visibility", () => {
  const ended = contest("ended", [phase("2026-11-01", "2026-11-30")], {
    category: "algorithm",
    popularity: 99,
  });
  const endsToday = contest("ends-today", [phase("2026-12-20", "2026-12-24")], {
    category: "algorithm",
    popularity: 80,
  });
  const upcoming = contest("upcoming", [phase("2026-12-28", "2026-12-29")], {
    category: "oi",
    popularity: 70,
  });
  const open = contest("open", [
    phase("2026-12-01", "2026-12-24", { phase: "registration" }),
    phase("2027-01-10", "2027-01-11"),
  ], { category: "oi", popularity: 60 });
  const periodic = contest("codeforces", [], { periodic: true, popularity: 50 });
  const all = [ended, endsToday, upcoming, open, periodic];
  const today = "2026-12-24";

  it("uses statusOf as the canonical ended rule", () => {
    assert.equal(statusOf(ended, today), "ended");
    assert.equal(isEnded(ended, today), true);
    assert.equal(isPublicContest(ended, today), false);
    assert.equal(statusOf(endsToday, today), "ongoing");
    assert.equal(isEnded(endsToday, today), false);
    assert.equal(isPublicContest(endsToday, today), true);
  });

  it("keeps a phase ending today visible and hides it the next Shanghai day", () => {
    assert.equal(isEnded(endsToday, "2026-12-24"), false);
    assert.equal(isEnded(endsToday, "2026-12-25"), true);
    // Asia/Shanghai boundary: 15:30Z is 23:30 on Dec 24 in Shanghai; 16:30Z is
    // already Dec 25 there even though UTC is still Dec 24.
    assert.equal(isEnded(endsToday, todayISO(new Date("2026-12-24T15:30:00Z"))), false);
    assert.equal(isEnded(endsToday, todayISO(new Date("2026-12-24T16:30:00Z"))), true);
  });

  it("treats an empty non-periodic season as ended but periodic platforms as always visible", () => {
    const noSeason = contest("no-season", []);
    assert.equal(isEnded(noSeason, today), true);
    assert.equal(isEnded(periodic, today), false);
    assert.equal(isEnded(periodic, "2099-01-01"), false);
    assert.equal(statusOf(periodic, today), "periodic");
  });

  it("keeps upcoming and ongoing contests public, preserving order and input", () => {
    const input = [...all];
    assert.deepEqual(
      publicContests(input, today).map((item) => item.slug),
      ["ends-today", "upcoming", "open", "codeforces"],
    );
    assert.deepEqual(input, all, "must not mutate the input");
  });

  it("excludes ended contests from search, filters and sort results", () => {
    assert.deepEqual(
      filterContests(all, {}, today).map((item) => item.slug),
      ["ends-today", "upcoming", "open", "codeforces"],
    );
    assert.deepEqual(
      filterContests(all, { status: "ended" }, today),
      [],
    );
    assert.deepEqual(
      filterContests(all, { q: "ended" }, today).map((item) => item.slug),
      [],
    );
    assert.deepEqual(
      filterContests(all, { category: "algorithm" }, today).map((item) => item.slug),
      ["ends-today"],
    );
    // Month filter cannot resurrect an ended contest either; periodic
    // platforms still match every month by design.
    assert.deepEqual(
      filterContests(all, { month: 11, year: 2026 }, today).map((item) => item.slug),
      ["codeforces"],
    );
    assert.deepEqual(
      filterContests(all, { month: 12, year: 2026 }, today).map((item) => item.slug),
      ["ends-today", "upcoming", "open", "codeforces"],
    );
  });

  it("excludes ended contests from calendar months and month counts", () => {
    assert.deepEqual(phasesInMonth(ended, 2026, 11, today), []);
    assert.deepEqual(contestsInMonth(all, 2026, 11, today), []);
    assert.deepEqual(
      contestsInMonth(all, 2026, 12, today).map((item) => item.slug),
      ["ends-today", "upcoming", "open"],
    );
    // A contest whose final phase is today remains on the calendar.
    assert.equal(contestsInMonth(all, 2026, 12, "2026-12-24").some((c) => c.slug === "ends-today"), true);
    assert.equal(contestsInMonth(all, 2026, 12, "2026-12-25").some((c) => c.slug === "ends-today"), false);
    // Periodic contests never gain phases.
    assert.deepEqual(phasesInMonth(periodic, 2026, 12, today), []);
  });

  it("excludes ended contests from related lists", () => {
    const current = contest("current", [phase("2027-02-01", "2027-02-02")], {
      category: "algorithm",
      popularity: 1,
    });
    assert.deepEqual(
      relatedContests([ended, endsToday, current, upcoming], current, today).map((item) => item.slug),
      ["ends-today"],
    );
  });

  it("excludes ended contests from the public ICS event stream", () => {
    const label = (phaseKey: string) => phaseKey;
    const events = catalogIcsEvents(publicContests(all, today), "zh", label);
    const uids = events.map((event) => event.uid);
    assert.ok(events.length > 0);
    assert.equal(uids.some((uid) => uid.startsWith("ended-")), false);
    assert.equal(uids.some((uid) => uid.startsWith("ends-today-")), true);
    assert.equal(uids.some((uid) => uid.startsWith("open-")), true);
  });
});

test("the 2026-12-24 seed hides the eight ended contests and keeps the ten public ones", () => {
  const slugs = publicContests(seedContests, "2026-12-24").map((contest) => contest.slug);
  assert.equal(slugs.length, 10);
  for (const slug of ["noi", "csp", "noip", "c4", "nscscc", "ciscn", "cnsoftbei", "baidu-star"]) {
    assert.equal(slugs.includes(slug), false, `${slug} should be auto-hidden`);
  }
  for (const slug of ["codeforces", "atcoder", "luogu", "nowcoder", "ctf-calendar"]) {
    assert.ok(slugs.includes(slug), `${slug} is periodic and never ended`);
  }
  for (const slug of ["icpc-asia-east", "icpc-ec-final", "ccpc", "lanqiao", "cccc"]) {
    assert.ok(slugs.includes(slug), `${slug} is upcoming/ongoing`);
  }
});

describe("nextUpcomingDeadline and nearest-DDL sort", () => {
  const today = "2026-12-24";
  const multi = contest("multi", [
    phase("2026-11-01", "2026-12-01", { phase: "registration" }),
    phase("2026-12-26", "2026-12-28", { phase: "workshop" }),
    phase("2026-12-29", "2026-12-30", { phase: "prelim" }),
    phase("2027-01-10", "2027-01-12", { phase: "final" }),
  ]);

  it("picks the earliest actionable end on or after today", () => {
    assert.equal(nextUpcomingDeadline(multi, today), "2026-12-30");
    // On the deadline day itself it is still upcoming.
    assert.equal(nextUpcomingDeadline(multi, "2026-12-30"), "2026-12-30");
    // Once past, the next phase's end takes over.
    assert.equal(nextUpcomingDeadline(multi, "2026-12-31"), "2027-01-12");
  });

  it("returns null for periodic, empty or already-ended seasons", () => {
    const periodic = contest("periodic", [phase("2027-01-01", "2027-01-02")], { periodic: true });
    assert.equal(nextUpcomingDeadline(periodic, today), null);
    assert.equal(nextUpcomingDeadline(contest("empty", []), today), null);
    const past = contest("past", [phase("2026-01-01", "2026-01-02", { phase: "final" })]);
    assert.equal(nextUpcomingDeadline(past, today), null);
    // Workshop-only phases are not actionable entry deadlines.
    const workshop = contest("workshop", [phase("2026-12-28", "2026-12-29", { phase: "workshop" })]);
    assert.equal(nextUpcomingDeadline(workshop, today), null);
  });

  it("sorts nearest-DDL first and pushes no-deadline/periodic contests last", () => {
    const soon = contest("soon", [phase("2026-12-20", "2026-12-28", { phase: "final" })], {
      popularity: 1,
    });
    const later = contest("later", [phase("2027-02-01", "2027-02-03", { phase: "final" })], {
      popularity: 99,
    });
    const periodic = contest("periodic", [], { periodic: true, popularity: 50 });
    const workshopOnly = contest(
      "workshop-only",
      [phase("2026-12-28", "2026-12-29", { phase: "workshop" })],
      { popularity: 40 },
    );
    const sorted = filterContests([periodic, later, workshopOnly, soon], { sort: "deadline" }, today).map(
      (item) => item.slug,
    );
    assert.deepEqual(sorted.slice(0, 2), ["soon", "later"]);
    assert.deepEqual(sorted.slice(2).sort(), ["periodic", "workshop-only"]);
  });
});

describe("prize and closing-days filters plus prize sort", () => {
  const today = "2026-12-26";
  const fiveDays = contest("five-days", [phase(today, "2026-12-31", { phase: "registration" })], {
    popularity: 10,
    prize_usd: 50000,
  });
  const tenDays = contest("ten-days", [phase("2026-12-27", "2027-01-05", { phase: "final" })], {
    popularity: 20,
    prize_usd: 10000,
  });
  const noDeadline = contest("periodic-prize", [], { periodic: true, popularity: 30, prize_usd: 50000 });
  const unpricedHot = contest("unpriced-hot", [phase("2027-02-01", "2027-02-02")], { popularity: 99 });
  const unpricedCold = contest("unpriced-cold", [phase("2027-02-01", "2027-02-02")], { popularity: 1 });
  const all = [unpricedCold, tenDays, noDeadline, fiveDays, unpricedHot];

  it("filters minPrize by structured prize_usd and treats unpriced contests as zero", () => {
    assert.deepEqual(
      filterContests(all, { minPrize: 1 }, today).map((item) => item.slug).sort(),
      ["five-days", "periodic-prize", "ten-days"],
    );
    assert.deepEqual(
      filterContests(all, { minPrize: 10000 }, today).map((item) => item.slug).sort(),
      ["five-days", "periodic-prize", "ten-days"],
    );
    assert.deepEqual(
      filterContests(all, { minPrize: 50000 }, today).map((item) => item.slug).sort(),
      ["five-days", "periodic-prize"],
    );
  });

  it("filters closingDays to actionable deadlines inside 0..N days from today", () => {
    assert.deepEqual(
      filterContests(all, { closingDays: 7 }, today).map((item) => item.slug),
      ["five-days"],
    );
    assert.deepEqual(
      filterContests(all, { closingDays: 10 }, today).map((item) => item.slug).sort(),
      ["five-days", "ten-days"],
    );
    assert.deepEqual(filterContests(all, { closingDays: 1 }, today), []);
  });

  it("sorts prize descending, keeps unpriced contests last, then tie-breaks by popularity and slug", () => {
    const tieA = contest("tie-a", [phase("2027-01-01", "2027-01-02")], { popularity: 5, prize_usd: 25000 });
    const tieB = contest("tie-b", [phase("2027-01-01", "2027-01-02")], { popularity: 5, prize_usd: 25000 });
    const tieHot = contest("tie-hot", [phase("2027-01-01", "2027-01-02")], { popularity: 50, prize_usd: 25000 });
    const sorted = filterContests(
      [unpricedCold, tieB, fiveDays, unpricedHot, tieA, tieHot, tenDays],
      { sort: "prize" },
      today,
    ).map((item) => item.slug);
    assert.deepEqual(sorted, [
      "five-days",
      "tie-hot",
      "tie-a",
      "tie-b",
      "ten-days",
      "unpriced-hot",
      "unpriced-cold",
    ]);
  });
});
