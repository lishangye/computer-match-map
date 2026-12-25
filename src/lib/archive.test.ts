import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contests as seedContests } from "../data/contests.ts";
import type { Contest } from "../data/types.ts";
import {
  archiveContests,
  archiveLabel,
  archiveYear,
  archiveYears,
  filterArchive,
} from "./archive.ts";

const TODAY = "2026-12-24";
const ENDED_SEED = ["noi", "csp", "noip", "c4", "nscscc", "ciscn", "cnsoftbei", "baidu-star"];
const PERIODIC_SEED = ["codeforces", "atcoder", "luogu", "nowcoder", "ctf-calendar"];

describe("archive filtering", () => {
  it("keeps only ended, non-periodic, non-hidden contests", () => {
    const rows = archiveContests(seedContests, TODAY);
    const slugs = rows.map((contest) => contest.slug).sort();
    assert.deepEqual(slugs, [...ENDED_SEED].sort());
    for (const periodic of PERIODIC_SEED) assert.equal(slugs.includes(periodic), false);
  });

  it("excludes hidden ended contests", () => {
    const ended = seedContests.find((contest) => contest.slug === "noi")!;
    const hidden = { ...ended, hidden: true };
    assert.deepEqual(archiveContests([hidden], TODAY), []);
    assert.deepEqual(archiveContests([{ ...ended, hidden: false }], TODAY).map((c) => c.slug), ["noi"]);
  });

  it("filters by year and category and reports available years newest first", () => {
    const rows = archiveContests(seedContests, TODAY);
    const years = archiveYears(seedContests, TODAY);
    assert.ok(years.length > 0);
    assert.deepEqual(years, [...years].sort((a, b) => b - a));
    const firstYear = years[0]!;
    const byYear = filterArchive(seedContests, { year: firstYear }, TODAY);
    assert.ok(byYear.length > 0);
    assert.ok(byYear.every((contest) => archiveYear(contest) === firstYear));
    const oi = filterArchive(seedContests, { category: "oi" }, TODAY);
    assert.ok(oi.length > 0);
    assert.ok(oi.every((contest) => contest.category === "oi"));
    assert.deepEqual(filterArchive(seedContests, { category: "no-such" }, TODAY), []);
    assert.equal(rows.length, archiveContests(seedContests, TODAY).length);
  });

  it("sorts archived contests by latest season date descending", () => {
    const mk = (slug: string, end: string): Contest => ({
      ...seedContests.find((contest) => contest.slug === "noi")!,
      id: slug,
      slug,
      season: [{ year: Number(end.slice(0, 4)), phase: "contest", start: end, end, note_zh: "", note_en: "" }],
    });
    const rows = filterArchive([mk("older", "2024-05-01"), mk("newer", "2026-05-01")], {}, TODAY);
    assert.deepEqual(rows.map((row) => row.slug), ["newer", "older"]);
  });

  it("labels an undated archive row as past instead of inventing a year", () => {
    const base = seedContests.find((contest) => contest.slug === "noi")!;
    const undated = { ...base, season: [] };
    assert.equal(archiveLabel(undated, "zh"), "往届");
    assert.equal(archiveLabel(undated, "en"), "Past");
  });
});
