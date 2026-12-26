import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { contests as seedContests } from "../data/contests.ts";
import { closingSoonStrip, catalogKpis } from "./closing-soon.ts";

function phase(
  start: string,
  end: string,
  key: SeasonPhase["phase"] = "registration",
): SeasonPhase {
  return { year: Number(start.slice(0, 4)) || 2026, phase: key, start, end, note_zh: "", note_en: "" };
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
    format: { team: "individual", venue: "online" },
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
    official_url: "https://example.com/",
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

describe("closing soon strip", () => {
  const today = "2026-12-26";

  it("uses the 7-day window when at least three deadlines fall inside it", () => {
    const list = [
      contest("today", [phase("2026-12-20", "2026-12-26")]),
      contest("tomorrow", [phase("2026-12-20", "2026-12-27")]),
      contest("week", [phase("2026-12-20", "2027-01-02")]),
      contest("later", [phase("2027-01-10", "2027-01-10")]),
    ];
    const strip = closingSoonStrip(list, today);
    assert.equal(strip.mode, "7d");
    assert.equal(strip.windowDays, 7);
    assert.deepEqual(strip.items.map((i) => i.slug), ["today", "tomorrow", "week"]);
    assert.deepEqual(strip.items.map((i) => i.daysLeft), [0, 1, 7]);
    assert.equal(catalogKpis(list, today).closingWithin7, 3);
  });

  it("widens to 14 days when the 7-day window has fewer than three items", () => {
    const list = [
      contest("week", [phase("2026-12-20", "2026-12-28")]),
      contest("tennish", [phase("2027-01-01", "2027-01-05")]),
      contest("fortnight", [phase("2027-01-01", "2027-01-09")]),
      contest("later", [phase("2027-02-01", "2027-02-01")]),
    ];
    const strip = closingSoonStrip(list, today);
    assert.equal(strip.mode, "14d");
    assert.equal(strip.windowDays, 14);
    assert.deepEqual(strip.items.map((i) => i.slug), ["week", "tennish", "fortnight"]);
    // The KPI still counts only the primary 0..7 day window.
    assert.equal(catalogKpis(list, today).closingWithin7, 1);
  });

  it("falls back to the six soonest actionable contests with an explicit soonest mode", () => {
    const list = Array.from({ length: 8 }, (_, index) =>
      contest(`c${index}`, [phase("2027-02-01", `2027-03-0${index + 1}`)]),
    );
    const strip = closingSoonStrip(list, today);
    assert.equal(strip.mode, "soonest");
    assert.equal(strip.windowDays, null);
    assert.equal(strip.items.length, 6);
    assert.deepEqual(strip.items.map((i) => i.daysLeft), [...strip.items.map((i) => i.daysLeft)].sort((a, b) => a - b));
  });

  it("excludes ended, periodic and workshop-only contests from items and KPIs", () => {
    const list = [
      contest("ended", [phase("2026-01-01", "2026-01-02")]),
      contest("recurring", [], { periodic: true }),
      contest("workshop", [phase("2026-12-30", "2026-12-31", "workshop")]),
      contest("open", [phase("2026-12-01", "2027-01-30")]),
    ];
    const strip = closingSoonStrip(list, today);
    assert.deepEqual(strip.items.map((i) => i.slug), ["open"]);
    const kpis = catalogKpis(list, today);
    assert.equal(kpis.active, 3); // open + workshop + recurring; ended excluded
    assert.equal(kpis.open, 1);
    assert.equal(kpis.closingWithin7, 0);
  });

  it("orders ties by popularity then slug and respects the six-card cap", () => {
    const list = [
      contest("b", [phase("2026-12-27", "2026-12-28")], { popularity: 10 }),
      contest("a", [phase("2026-12-27", "2026-12-28")], { popularity: 10 }),
      contest("hot", [phase("2026-12-27", "2026-12-28")], { popularity: 99 }),
    ];
    const strip = closingSoonStrip(list, today);
    assert.equal(strip.mode, "7d");
    assert.deepEqual(strip.items.map((i) => i.slug), ["hot", "a", "b"]);
  });

  it("derives real numbers from the seed catalog without throwing", () => {
    const kpis = catalogKpis(seedContests, today);
    assert.ok(kpis.active > 0);
    assert.ok(kpis.open >= 0);
    assert.ok(kpis.closingWithin7 >= 0);
    assert.equal(kpis.totalPrizeUsd, 0);
    const strip = closingSoonStrip(seedContests, today);
    assert.ok(strip.items.length > 0);
    assert.ok(strip.items.every((item) => item.daysLeft >= 0 && item.date >= today));
  });

  it("carries structured prizes onto strip items and totals the active prize pool", () => {
    const list = [
      contest("prize-closing", [phase("2026-12-26", "2026-12-29")], { prize_usd: 50000 }),
      contest("prize-later", [phase("2027-02-01", "2027-02-05")], { prize_usd: 12500 }),
      contest("prize-ended", [phase("2026-01-01", "2026-01-02")], { prize_usd: 999999 }),
      contest("no-prize", [phase("2026-12-26", "2026-12-28")]),
    ];
    const strip = closingSoonStrip(list, today);
    const closing = strip.items.find((item) => item.slug === "prize-closing");
    assert.equal(closing?.prizeUsd, 50000);
    assert.equal(strip.items.find((item) => item.slug === "no-prize")?.prizeUsd, undefined);
    assert.equal(catalogKpis(list, today).totalPrizeUsd, 62500);
  });
});
