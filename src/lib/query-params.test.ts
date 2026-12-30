import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { filterContests, publicContests } from "./contest.ts";
import { selectIcsContests } from "./ics-filter.ts";
import { parseIntegerInRange, readContestQuery } from "./query-params.ts";

function phase(start: string, end: string): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)),
    phase: "contest",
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

const today = "2026-12-31";
const may2027 = contest("may-2027", [phase("2027-05-10", "2027-05-20")]);
const dec2027 = contest("dec-2027", [phase("2027-12-10", "2027-12-20")]);
const crossMonth2027 = contest("cross-month-2027", [phase("2027-05-28", "2027-06-03")]);
const may2028 = contest("may-2028", [phase("2028-05-10", "2028-05-20")]);
const dec2026 = contest("dec-2026", [phase("2026-12-31", "2026-12-31")]);
const periodic = contest("periodic", [], { periodic: true });
const catalog = [may2027, dec2027, crossMonth2027, may2028, dec2026, periodic];
const allSlugs = catalog.map((item) => item.slug).sort();

function directorySlugs(search: Record<string, unknown>): string[] {
  const query = readContestQuery(search);
  return filterContests(publicContests(catalog, today), query, today)
    .map((item) => item.slug)
    .sort();
}

function icsSlugs(query: { year?: string | null; month?: string | null }): string[] {
  return selectIcsContests(catalog, query, today)
    .map((item) => item.slug)
    .sort();
}

describe("parseIntegerInRange", () => {
  it("accepts only integers within the inclusive range", () => {
    assert.equal(parseIntegerInRange("1", 1, 12), 1);
    assert.equal(parseIntegerInRange("12", 1, 12), 12);
    assert.equal(parseIntegerInRange(5, 1, 12), 5);
    assert.equal(parseIntegerInRange("0", 1, 12), undefined);
    assert.equal(parseIntegerInRange("13", 1, 12), undefined);
    assert.equal(parseIntegerInRange("5.5", 1, 12), undefined);
    assert.equal(parseIntegerInRange("5.0", 1, 12), 5);
    assert.equal(parseIntegerInRange("2026.5", 2020, 2035), undefined);
  });

  it("rejects blanks, non-numbers and non-numeric strings", () => {
    for (const value of [undefined, null, "", "  ", "abc", "Infinity", Number.NaN, Infinity, {}, ["5"]]) {
      assert.equal(parseIntegerInRange(value, 1, 12), undefined, JSON.stringify(value));
    }
  });
});

describe("contest directory route query", () => {
  it("ignores non-integer, non-numeric and out-of-range month/year values", () => {
    for (const search of [
      { month: "5.5" },
      { month: "nope" },
      { month: "0" },
      { month: "13" },
      { year: "2026.5" },
      { year: "abc" },
      { year: "2019" },
      { year: "2036" },
    ]) {
      const query = readContestQuery(search);
      assert.equal(query.month, undefined, `month: ${JSON.stringify(search)}`);
      assert.equal(query.year, undefined, `year: ${JSON.stringify(search)}`);
    }
  });

  it("keeps valid boundaries, ordinary values and the other query fields", () => {
    assert.deepEqual(readContestQuery({ month: "1", year: "2020" }), {
      q: undefined,
      category: undefined,
      audience: undefined,
      team: undefined,
      venue: undefined,
      status: undefined,
      month: 1,
      year: 2020,
      minPrize: undefined,
      closingDays: undefined,
      sort: undefined,
      saved: undefined,
      lang: undefined,
    });
    const query = readContestQuery({ month: "12", year: "2035", category: "oi", sort: "hot", lang: "zh" });
    assert.equal(query.month, 12);
    assert.equal(query.year, 2035);
    assert.equal(query.category, "oi");
    assert.equal(query.sort, "hot");
    assert.equal(query.lang, "zh");
    const ordinary = readContestQuery({ month: "5", year: "2027" });
    assert.equal(ordinary.month, 5);
    assert.equal(ordinary.year, 2027);
  });

  it("parses minPrize and closingDays as positive integers only", () => {
    for (const field of ["minPrize", "closingDays"] as const) {
      assert.equal(readContestQuery({ [field]: "1" })[field], 1);
      assert.equal(readContestQuery({ [field]: "2500" })[field], 2500);
      assert.equal(readContestQuery({ [field]: 7 })[field], 7);
      for (const value of ["0", 0, "", "  ", "5.5", 5.5, "-1", "abc", undefined, null]) {
        assert.equal(
          readContestQuery({ [field]: value })[field],
          undefined,
          `${field}=${JSON.stringify(value)}`,
        );
      }
    }
  });

  it("drops only the invalid half when month and year are mixed", () => {
    const invalidMonth = readContestQuery({ year: "2027", month: "5.5" });
    assert.equal(invalidMonth.month, undefined);
    assert.equal(invalidMonth.year, 2027);
    const invalidYear = readContestQuery({ year: "2027.5", month: "5" });
    assert.equal(invalidYear.month, 5);
    assert.equal(invalidYear.year, undefined);
    assert.deepEqual(invalidYear, readContestQuery({ year: "nope", month: "5" }));
  });

  it("filters the real directory entry point with synthetic years, months, periodic and cross-month contests", () => {
    // Non-integer month/year are ignored just like any other invalid value, so
    // they no longer empty the catalog down to periodic entries.
    assert.deepEqual(directorySlugs({ month: "5.5" }), allSlugs);
    assert.deepEqual(directorySlugs({ year: "2027.5" }), allSlugs);
    assert.deepEqual(directorySlugs({ year: "2027", month: "5.5" }), allSlugs);
    assert.deepEqual(directorySlugs({ month: "5", year: "2027" }), ["cross-month-2027", "may-2027", "periodic"]);
    assert.deepEqual(directorySlugs({ month: "6", year: "2027" }), ["cross-month-2027", "periodic"]);
    assert.deepEqual(directorySlugs({ month: "5", year: "2028" }), ["may-2028", "periodic"]);
    assert.deepEqual(directorySlugs({ month: "12" }), ["dec-2026", "periodic"]);
    // Invalid year is ignored, so month falls back to the current year (2026).
    assert.deepEqual(directorySlugs({ year: "2027.5", month: "5" }), ["periodic"]);
    assert.deepEqual(
      directorySlugs({ year: "2027.5", month: "5" }),
      directorySlugs({ year: "nope", month: "5" }),
    );
  });

  it("filters the real ICS entry point with the same synthetic catalog", () => {
    assert.deepEqual(icsSlugs({ month: "5.5" }), allSlugs);
    assert.deepEqual(icsSlugs({ year: "2027.5" }), allSlugs);
    // Invalid month alongside a valid year still falls back to the year filter.
    assert.deepEqual(icsSlugs({ year: "2027", month: "5.5" }), [
      "cross-month-2027",
      "dec-2027",
      "may-2027",
    ]);
    assert.deepEqual(icsSlugs({ year: "2027", month: "5" }), ["cross-month-2027", "may-2027"]);
    assert.deepEqual(icsSlugs({ year: "2027", month: "6" }), ["cross-month-2027"]);
    assert.deepEqual(icsSlugs({ year: "2028", month: "5" }), ["may-2028"]);
    assert.deepEqual(icsSlugs({ month: "12" }), ["dec-2026"]);
    assert.deepEqual(icsSlugs({ year: "2027.5", month: "5" }), allSlugs);
    assert.deepEqual(icsSlugs({ year: "2027.5", month: "5" }), icsSlugs({ year: "nope", month: "5" }));
  });
});
