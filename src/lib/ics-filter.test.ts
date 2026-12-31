import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { buildIcs, type IcsEvent } from "./contest.ts";
import { selectIcsContests, selectIcsEvents, type IcsQuery } from "./ics-filter.ts";

function phase(
  start: string,
  end: string,
  phaseKey: SeasonPhase["phase"] = "contest",
  extra: Partial<SeasonPhase> = {},
): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)),
    phase: phaseKey,
    start,
    end,
    note_zh: "",
    note_en: "",
    ...extra,
  };
}

function contest(slug: string, season: SeasonPhase[], extra: Partial<Contest> = {}): Contest {
  return {
    id: slug,
    slug,
    name_zh: slug,
    name_en: slug,
    short_zh: slug,
    short_en: slug,
    category: "algorithm",
    audience: "college",
    format: { team: "team", venue: "online" },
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
    popularity: 50,
    tags: [],
    ...extra,
  };
}

const november = contest("november", [phase("2026-11-01", "2026-11-30")]);
const december = contest("december", [phase("2026-12-15", "2026-12-20")]);
const nextYear = contest("next-year", [phase("2027-11-05", "2027-11-06")], { category: "oi" });
const catalog = [november, december, nextYear];

test("month without year uses the current Shanghai year instead of year zero", () => {
  const slugs = selectIcsContests(catalog, { month: "11" }, "2026-12-25").map((c) => c.slug);
  assert.deepEqual(slugs, ["november"]);
  const next = selectIcsContests(catalog, { month: "11" }, "2027-01-01").map((c) => c.slug);
  assert.deepEqual(next, ["next-year"]);
});

test("month with an explicit year narrows to phases overlapping that month", () => {
  const slugs = selectIcsContests(catalog, { year: "2026", month: "12" }, "2026-12-25").map((c) => c.slug);
  assert.deepEqual(slugs, ["december"]);
});

test("year without month keeps phases starting in that year", () => {
  const slugs = selectIcsContests(catalog, { year: "2027" }, "2026-12-25").map((c) => c.slug);
  assert.deepEqual(slugs, ["next-year"]);
});

test("category narrows the feed unless a contest slug overrides it", () => {
  const byCategory = selectIcsContests(catalog, { category: "oi" }, "2026-12-25").map((c) => c.slug);
  assert.deepEqual(byCategory, ["next-year"]);
  const bySlug = selectIcsContests(
    catalog,
    { contest: "november", category: "oi", year: "2027", month: "11" },
    "2026-12-25",
  ).map((c) => c.slug);
  assert.deepEqual(bySlug, ["november"]);
});

test("a query with neither year nor month keeps every year", () => {
  const slugs = selectIcsContests(catalog, {}, "2026-12-25").map((c) => c.slug);
  assert.deepEqual(slugs, ["november", "december", "next-year"]);
});

test("category ai narrows the feed like every other category", () => {
  const aiContest = contest("ai-cup", [phase("2026-11-10", "2026-11-12")], { category: "ai" });
  const mixed = [november, aiContest, nextYear];
  assert.deepEqual(
    selectIcsContests(mixed, { category: "ai" }, "2026-12-25").map((c) => c.slug),
    ["ai-cup"],
  );
  assert.deepEqual(
    selectIcsContests(mixed, { category: "ai", contest: "november" }, "2026-12-25").map((c) => c.slug),
    ["november"],
  );
  assert.deepEqual(
    selectIcsContests(mixed, { category: "ai", year: "2027" }, "2026-12-25").map((c) => c.slug),
    [],
  );
});

test("invalid year or month values are ignored rather than emptying the feed", () => {
  for (const query of [
    { year: "abc" },
    { year: "0", month: "11" },
    { year: "2026.5" },
    { year: "2026.5", month: "11" },
    { month: "nope" },
    { month: "" },
    { month: "5.5" },
    { month: "0" },
    { month: "13" },
    { month: "-1" },
    { month: "  " },
  ]) {
    const slugs = selectIcsContests(catalog, query, "2026-12-25").map((c) => c.slug);
    assert.deepEqual(slugs, ["november", "december", "next-year"], JSON.stringify(query));
  }
  // An invalid month alongside a valid year falls back to the year filter,
  // matching the previous behavior.
  for (const month of ["99", "5.5", "0", "nope", ""]) {
    assert.deepEqual(
      selectIcsContests(catalog, { year: "2026", month }, "2026-12-25").map((c) => c.slug),
      ["november", "december"],
      month,
    );
  }
});

test("integer month and year boundaries are enforced without truncation", () => {
  assert.deepEqual(
    selectIcsContests(catalog, { year: "2026", month: "12" }, "2026-12-25").map((c) => c.slug),
    ["december"],
  );
  assert.deepEqual(
    selectIcsContests(catalog, { year: "2026", month: "1" }, "2026-12-25").map((c) => c.slug),
    [],
  );
  assert.deepEqual(
    selectIcsContests(catalog, { year: "2027", month: "1" }, "2026-12-25").map((c) => c.slug),
    [],
  );
  // The feed accepts years from 2000 onward; lower years are ignored.
  assert.deepEqual(selectIcsContests(catalog, { year: "2000" }, "2026-12-25").map((c) => c.slug), []);
  assert.deepEqual(
    selectIcsContests(catalog, { year: "1999" }, "2026-12-25").map((c) => c.slug),
    ["november", "december", "next-year"],
  );
});

test("month filters keep cross-month phases while periodic contests stay excluded", () => {
  const crossMonth = contest("cross-month", [phase("2026-05-28", "2026-06-03")]);
  const periodic = contest("periodic", [], { periodic: true });
  const mixed = [november, december, nextYear, crossMonth, periodic];
  assert.deepEqual(
    selectIcsContests(mixed, { year: "2026", month: "5" }, "2026-12-25").map((c) => c.slug),
    ["cross-month"],
  );
  assert.deepEqual(
    selectIcsContests(mixed, { year: "2026", month: "6" }, "2026-12-25").map((c) => c.slug),
    ["cross-month"],
  );
  assert.deepEqual(
    selectIcsContests(mixed, {}, "2026-12-25").map((c) => c.slug),
    ["november", "december", "next-year", "cross-month", "periodic"],
  );
});

const eventToday = "2027-01-01";
const eventLabel = (key: SeasonPhase["phase"]) => key;

function feedEvents(contests: Contest[], query: IcsQuery): IcsEvent[] {
  return selectIcsEvents(contests, query, "en", eventLabel, eventToday);
}

const crossYear = contest("cross-year", [
  phase("2026-12-20", "2026-12-21", "contest", { note_en: "December stage" }),
  phase("2027-01-10", "2027-01-11", "final", {
    start_time: "09:00",
    end_time: "12:30",
    event_id: "jan-final",
    note_en: "January stage",
  }),
]);
const straddle = contest("straddle", [
  phase("2026-12-30", "2027-01-02", "contest", { note_en: "New year sprint" }),
]);
const boundary = contest("boundary", [
  phase("2027-01-01", "2027-01-01", "registration", {
    end_time: "12:59",
    note_en: "New year deadline",
  }),
  phase("2026-12-31", "2026-12-31", "workshop", {
    start_time: "20:00",
    note_en: "Year end kickoff",
  }),
]);
const otherCategory = contest("other-category", [phase("2027-01-15", "2027-01-16")], {
  category: "oi",
});
const periodicEmpty = contest("periodic-empty", [], { periodic: true });
const periodCatalog = [crossYear, straddle, boundary, otherCategory, periodicEmpty];

const allEventUids = [
  "cross-year-2026-12-20-contest@contest-atlas",
  "straddle-2026-12-30-contest@contest-atlas",
  "boundary-2026-12-31-workshop@contest-atlas",
  "boundary-2027-01-01-registration@contest-atlas",
  "event:cross-year:jan-final@contest-atlas",
  "other-category-2027-01-15-contest@contest-atlas",
];

test("year/month filtering removes out-of-range phases of a multi-stage contest", () => {
  const jan = feedEvents(periodCatalog, { year: "2027", month: "1" });
  assert.deepEqual(
    jan.map((event) => [event.uid, event.start, event.end, event.startTime, event.endTime]),
    [
      ["straddle-2026-12-30-contest@contest-atlas", "2026-12-30", "2027-01-02", undefined, undefined],
      ["boundary-2027-01-01-registration@contest-atlas", "2027-01-01", "2027-01-01", undefined, "12:59"],
      ["event:cross-year:jan-final@contest-atlas", "2027-01-10", "2027-01-11", "09:00", "12:30"],
      ["other-category-2027-01-15-contest@contest-atlas", "2027-01-15", "2027-01-16", undefined, undefined],
    ],
  );
  const ics = buildIcs(jan);
  assert.ok(ics.includes("UID:event:cross-year:jan-final@contest-atlas"));
  assert.equal(ics.includes("UID:cross-year-2026-12-20-contest@contest-atlas"), false);
  // Timed phases keep their full Asia/Shanghai range converted to UTC.
  assert.match(ics, /DTSTART:20270110T010000Z/);
  assert.match(ics, /DTEND:20270111T043000Z/);
  // Date-only phases stay all-day with an exclusive DTEND one day after the inclusive end.
  assert.match(ics, /DTSTART;VALUE=DATE:20261230/);
  assert.match(ics, /DTEND;VALUE=DATE:20270103/);

  const dec = feedEvents(periodCatalog, { year: "2026", month: "12" });
  assert.deepEqual(
    dec.map((event) => event.uid),
    [
      "cross-year-2026-12-20-contest@contest-atlas",
      "straddle-2026-12-30-contest@contest-atlas",
      "boundary-2026-12-31-workshop@contest-atlas",
    ],
  );
  const decIcs = buildIcs(dec);
  assert.match(decIcs, /DTSTART;VALUE=DATE:20261220/);
  assert.match(decIcs, /DTEND;VALUE=DATE:20261222/);
});

test("a phase overlapping a month boundary stays in both month feeds", () => {
  const dec = feedEvents([straddle], { year: "2026", month: "12" });
  const jan = feedEvents([straddle], { year: "2027", month: "1" });
  assert.deepEqual(jan, dec);
  assert.deepEqual(jan.map((event) => event.uid), ["straddle-2026-12-30-contest@contest-atlas"]);
  assert.deepEqual(feedEvents([straddle], { year: "2027", month: "2" }), []);
  const ics = buildIcs(jan);
  assert.match(ics, /DTSTART;VALUE=DATE:20261230/);
  assert.match(ics, /DTEND;VALUE=DATE:20270103/);
});

test("month boundary deadlines and starts preserve exact instants", () => {
  const jan = feedEvents([boundary], { year: "2027", month: "1" });
  assert.deepEqual(
    jan.map((event) => [event.uid, event.start, event.end, event.startTime, event.endTime]),
    [["boundary-2027-01-01-registration@contest-atlas", "2027-01-01", "2027-01-01", undefined, "12:59"]],
  );
  const janIcs = buildIcs(jan);
  // 2027-01-01 12:59 Asia/Shanghai (UTC+8) is 04:59 UTC; one-sided time is an instant with no DTEND.
  assert.match(janIcs, /DTSTART:20270101T045900Z/);
  assert.equal(janIcs.includes("DTEND"), false);
  assert.match(janIcs, /Deadline/);

  const dec = feedEvents([boundary], { year: "2026", month: "12" });
  assert.deepEqual(
    dec.map((event) => [event.uid, event.start, event.end, event.startTime, event.endTime]),
    [["boundary-2026-12-31-workshop@contest-atlas", "2026-12-31", "2026-12-31", "20:00", undefined]],
  );
  const decIcs = buildIcs(dec);
  assert.match(decIcs, /DTSTART:20261231T120000Z/);
  assert.equal(decIcs.includes("DTEND"), false);
  assert.match(decIcs, /Starts/);
});

test("year-only filtering keeps phases that start in that year", () => {
  assert.deepEqual(
    feedEvents(periodCatalog, { year: "2027" }).map((event) => event.uid),
    [
      "boundary-2027-01-01-registration@contest-atlas",
      "event:cross-year:jan-final@contest-atlas",
      "other-category-2027-01-15-contest@contest-atlas",
    ],
  );
  // A phase starting 2026 and ending in 2027 is not in the 2027 year feed.
  assert.deepEqual(
    feedEvents(periodCatalog, { year: "2026" }).map((event) => event.uid),
    [
      "cross-year-2026-12-20-contest@contest-atlas",
      "straddle-2026-12-30-contest@contest-atlas",
      "boundary-2026-12-31-workshop@contest-atlas",
    ],
  );
});

test("no period query keeps every event and empty periodic contests emit none", () => {
  const all = feedEvents(periodCatalog, {});
  assert.deepEqual(all.map((event) => event.uid), allEventUids);
  assert.equal(buildIcs(all).match(/BEGIN:VEVENT/g)?.length, 6);
  assert.deepEqual(feedEvents([periodicEmpty], { year: "2027", month: "1" }), []);
  assert.deepEqual(feedEvents([periodicEmpty], {}), []);
  assert.deepEqual(feedEvents([periodicEmpty], {}), []);
});

test("invalid months and years keep the previous fallback behavior for events", () => {
  for (const query of [
    { month: "13" },
    { month: "0" },
    { month: "5.5" },
    { month: "nope" },
    { year: "abc" },
    { year: "2027.5" },
    { year: "2027.5", month: "1" },
  ]) {
    assert.deepEqual(
      feedEvents(periodCatalog, query).map((event) => event.uid),
      allEventUids,
      JSON.stringify(query),
    );
  }
  // An invalid month with a valid year falls back to the year filter.
  assert.deepEqual(
    feedEvents(periodCatalog, { year: "2027", month: "13" }).map((event) => event.uid),
    feedEvents(periodCatalog, { year: "2027" }).map((event) => event.uid),
  );
  // A month without a year uses the current Asia/Shanghai year.
  assert.deepEqual(
    feedEvents(periodCatalog, { month: "1" }).map((event) => event.uid),
    feedEvents(periodCatalog, { year: "2027", month: "1" }).map((event) => event.uid),
  );
});

test("category and contest filters intersect with period filters as before", () => {
  assert.deepEqual(
    feedEvents(periodCatalog, { year: "2027", month: "1", category: "algorithm" }).map((event) => event.uid),
    [
      "straddle-2026-12-30-contest@contest-atlas",
      "boundary-2027-01-01-registration@contest-atlas",
      "event:cross-year:jan-final@contest-atlas",
    ],
  );
  assert.deepEqual(
    feedEvents(periodCatalog, { year: "2027", month: "1", category: "oi" }).map((event) => event.uid),
    ["other-category-2027-01-15-contest@contest-atlas"],
  );
  assert.deepEqual(
    feedEvents(periodCatalog, { year: "2027", month: "1", category: "all" }).map((event) => event.uid),
    feedEvents(periodCatalog, { year: "2027", month: "1" }).map((event) => event.uid),
  );
  // contest=<slug> overrides category/year/month and returns every phase of that contest.
  assert.deepEqual(
    feedEvents(periodCatalog, {
      contest: "cross-year",
      category: "oi",
      year: "2026",
      month: "12",
    }).map((event) => event.uid),
    [
      "cross-year-2026-12-20-contest@contest-atlas",
      "event:cross-year:jan-final@contest-atlas",
    ],
  );
});

test("filtering events never rewrites UIDs assigned from the complete season", () => {
  const collision = contest("collision-pair", [
    phase("2027-01-31", "2027-01-31", "contest", { note_zh: "Alpha", note_en: "Alpha" }),
    phase("2027-01-31", "2027-02-01", "contest", { note_zh: "Beta", note_en: "Beta" }),
  ]);
  const all = feedEvents([collision], {});
  assert.deepEqual(all.map((event) => event.description), ["Alpha", "Beta"]);
  assert.equal(new Set(all.map((event) => event.uid)).size, 2);
  assert.equal(all[0]!.uid, "collision-pair-2027-01-31-contest@contest-atlas");
  assert.match(all[1]!.uid, /^phase:collision-pair:contest:/);

  const jan = feedEvents([collision], { year: "2027", month: "1" });
  assert.deepEqual(jan.map((event) => event.uid), all.map((event) => event.uid));

  // February keeps only Beta. If filtering trimmed the season before generating
  // UIDs, Beta would fall back to the legacy UID instead of keeping its full-seed UID.
  const feb = feedEvents([collision], { year: "2027", month: "2" });
  assert.deepEqual(
    feb.map((event) => [event.uid, event.start, event.end]),
    [[all[1]!.uid, "2027-01-31", "2027-02-01"]],
  );
  assert.ok(buildIcs(feb).includes(`UID:${all[1]!.uid}`));
});

test("filtered outputs preserve every field and UID from the unfiltered feed", () => {
  const full = feedEvents(periodCatalog, {});
  const byUid = new Map(full.map((event) => [event.uid, event]));
  for (const query of [
    { year: "2027", month: "1" },
    { year: "2026", month: "12" },
    { year: "2027" },
    { year: "2026" },
    { category: "oi", year: "2027", month: "1" },
  ]) {
    for (const event of feedEvents(periodCatalog, query)) {
      assert.deepEqual(event, byUid.get(event.uid), JSON.stringify(query));
    }
  }
});
