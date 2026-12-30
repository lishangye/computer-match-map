import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { selectIcsContests } from "./ics-filter.ts";

function phase(start: string, end: string, phaseKey: SeasonPhase["phase"] = "contest"): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)),
    phase: phaseKey,
    start,
    end,
    note_zh: "",
    note_en: "",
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
