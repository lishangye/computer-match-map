import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { catalogAfterRefreshFailure, catalogForRender, contestForDetail } from "./catalog-source.ts";
import {
  contestsInMonth,
  formatPhaseWhen,
  overlapsMonth,
  phasesInMonth,
  statusOf,
  timelinePhases,
  todayISO,
} from "./contest.ts";
import { monthEvents } from "./month-grid.ts";
import { parseSeasonInput } from "./season-schedule.ts";

/** A day before any of the 2026 fixtures below end, so schedule membership is tested. */
const DURING_2026 = "2026-10-01";

function phase(
  start: string,
  end: string,
  extra: Partial<SeasonPhase> = {},
): SeasonPhase {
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

function contest(slug: string, season: SeasonPhase[], periodic = false): Contest {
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
    periodic,
    featured: false,
    popularity: 1,
    tags: [],
  };
}

test("the rendered catalog follows the store, not the seed the server used to paint", () => {
  const seed = [
    contest("noip", [phase("2026-10-08", "2026-11-12", { phase: "registration" }), phase("2026-11-28", "2026-11-28")]),
    contest("lanqiao", [phase("2026-10-20", "2027-03-20", { phase: "final" })]),
    contest("codeforces", [], true),
  ];
  const updated = parseSeasonInput([
    {
      year: 2026,
      phase: "registration",
      start: "2026-10-12",
      end: "2026-11-09T14:00:00+08:00",
      note_zh: "11/9 14:00 截止。备注里的 2026-12-01 不是赛程。",
      note_en: "14:00 deadline. 2026-12-01 in this note is not a phase.",
    },
    {
      year: 2026,
      phase: "contest",
      start: "2026-11-28T08:30:00+08:00",
      end: "2026-11-28T13:00:00+08:00",
      note_zh: "08:30–13:00",
      note_en: "08:30-13:00",
    },
  ]);
  const store = [
    contest("noip", updated),
    contest("lanqiao", [phase("2026-04-11", "2026-06-14", { phase: "final" })]),
    contest("codeforces", [phase("2026-11-08", "2026-11-08")], true),
  ];

  // The seed is what the old server HTML counted: NOIP plus the long Lanqiao
  // window, in both November and December.
  assert.deepEqual(
    contestsInMonth(seed, 2026, 11, DURING_2026).map((item) => item.slug),
    ["noip", "lanqiao"],
  );
  assert.deepEqual(
    contestsInMonth(seed, 2026, 12, DURING_2026).map((item) => item.slug),
    ["lanqiao"],
  );

  const shown = catalogForRender(store, seed);
  assert.equal(shown.fromStore, true);
  const noip = shown.catalog.find((item) => item.slug === "noip")!;
  assert.equal(timelinePhases(noip)[0]?.end, "2026-11-09");
  assert.equal(timelinePhases(noip)[1]?.start_time, "08:30");
  assert.equal(formatPhaseWhen(timelinePhases(noip)[0]!, "zh"), "2026年10月12日 – 11月9日 14:00");
  assert.equal(formatPhaseWhen(timelinePhases(noip)[1]!, "zh"), "2026年11月28日 08:30–13:00");

  // December membership comes from the structured range. The decoy date in the
  // note does not add a month, and the periodic platform's stray phase does not
  // either. November keeps NOIP; Lanqiao's shortened window leaves both months.
  assert.deepEqual(
    contestsInMonth(shown.catalog, 2026, 11, DURING_2026).map((item) => item.slug),
    ["noip"],
  );
  assert.deepEqual(contestsInMonth(shown.catalog, 2026, 12, DURING_2026), []);
  const onEighth = monthEvents(shown.catalog, 2026, 11).get("2026-11-08") ?? [];
  assert.deepEqual(
    onEighth.map((event) => event.contest.slug),
    ["noip"],
    "the periodic platform's stray phase does not share the day",
  );
  assert.equal(monthEvents(shown.catalog, 2026, 11).has("2026-11-09"), true);
  assert.equal(monthEvents(shown.catalog, 2026, 11).has("2026-11-28"), true);

  // Every contest the month badge counts has a timeline phase in that month,
  // and a periodic platform is on neither side.
  for (const month of [11, 12]) {
    for (const item of contestsInMonth(shown.catalog, 2026, month, DURING_2026)) {
      assert.equal(item.periodic, false);
      assert.ok(phasesInMonth(item, 2026, month, DURING_2026).length > 0);
      assert.ok(timelinePhases(item).some((entry) => overlapsMonth(entry, 2026, month)));
    }
  }
});

test("an empty store is not replaced with the seed, and a failed refresh keeps the store", () => {
  const seed = [contest("noip", [phase("2026-10-08", "2026-11-12")])];
  const store = [contest("noip", [phase("2026-10-12", "2026-11-09")])];
  assert.equal(catalogForRender(null, seed).fromStore, false);
  assert.equal(catalogForRender(null, seed).catalog[0]?.season[0]?.end, "2026-11-12");
  assert.deepEqual(catalogForRender([], seed).catalog, []);
  assert.equal(catalogForRender([], seed).fromStore, true);
  assert.equal(catalogAfterRefreshFailure(store, true, seed)[0]?.season[0]?.end, "2026-11-09");
  assert.equal(catalogAfterRefreshFailure(seed, false, seed)[0]?.season[0]?.end, "2026-11-12");
});

test("the detail row beats a seed copy of the same slug", () => {
  const seed = [contest("noip", [phase("2026-10-08", "2026-11-12", { phase: "registration" })])];
  const loaded = contest("noip", [
    phase("2026-10-12", "2026-11-09", { phase: "registration", end_time: "14:00" }),
  ]);
  const shown = contestForDetail(loaded, seed, "noip");
  assert.equal(shown?.season[0]?.end, "2026-11-09");
  assert.equal(contestForDetail(null, seed, "noip")?.season[0]?.end, "2026-11-12");
  assert.equal(contestForDetail(null, seed, "missing"), undefined);
});

test("a registration that ends on a Shanghai evening is still open that evening", () => {
  const noip = contest("noip", [
    phase("2026-10-12", "2026-11-09", { phase: "registration" }),
  ]);
  // 15:30Z is 23:30 in Shanghai, still the 9th. 16:30Z is 00:30 on the 10th.
  assert.equal(todayISO(new Date("2026-11-09T15:30:00Z")), "2026-11-09");
  assert.equal(todayISO(new Date("2026-11-09T16:30:00Z")), "2026-11-10");
  assert.equal(statusOf(noip, todayISO(new Date("2026-11-09T15:30:00Z"))), "open");
  assert.equal(statusOf(noip, todayISO(new Date("2026-11-09T16:30:00Z"))), "ended");
});

test("February keeps its last day, including the leap day", () => {
  const leap = phase("2024-02-29", "2024-02-29");
  const plain = phase("2025-02-28", "2025-02-28");
  const march = phase("2025-03-01", "2025-03-01");
  assert.equal(overlapsMonth(leap, 2024, 2), true);
  assert.equal(overlapsMonth(leap, 2024, 3), false);
  assert.equal(overlapsMonth(plain, 2025, 2), true);
  assert.equal(overlapsMonth(march, 2025, 2), false);
  assert.equal(overlapsMonth(phase("2026-11-30", "2026-11-30"), 2026, 11), true);
  assert.equal(overlapsMonth(phase("2026-12-01", "2026-12-01"), 2026, 11), false);
});
