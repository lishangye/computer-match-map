import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { buildContestGoogleEventUrl, buildFeedLinks, feedPath } from "./calendar-links.ts";

function phase(start: string, end: string, extra: Partial<SeasonPhase> = {}): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)) || 2026,
    phase: "registration",
    start,
    end,
    note_zh: "说明",
    note_en: "Note",
    ...extra,
  };
}

function contest(season: SeasonPhase[], extra: Partial<Contest> = {}): Contest {
  return {
    id: "sample",
    slug: "sample",
    name_zh: "样例赛",
    name_en: "Sample Cup",
    short_zh: "样例",
    short_en: "Sample",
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
    official_url: "https://example.com/sample",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season,
    periodic: false,
    featured: false,
    popularity: 1,
    tags: [],
    ...extra,
  };
}

const label = (key: string) => `label:${key}`;

describe("feed links", () => {
  it("keeps the English feed URL bare and marks Chinese with ?lang=zh", () => {
    assert.equal(feedPath("en"), "/api/ics");
    assert.equal(feedPath("zh"), "/api/ics?lang=zh");
    assert.equal(feedPath("en", { slug: "lanqiao" }), "/api/ics?contest=lanqiao");
    assert.equal(feedPath("zh", { slug: "lanqiao" }), "/api/ics?contest=lanqiao&lang=zh");
  });

  it("builds Google, Apple, Outlook and direct .ics links from one feed URL", () => {
    const links = buildFeedLinks({
      origin: "https://atlas.example/",
      lang: "en",
      name: "Contest Atlas",
    });
    assert.equal(links.ics, "https://atlas.example/api/ics");

    const google = new URL(links.google);
    assert.equal(google.origin + google.pathname, "https://calendar.google.com/calendar/render");
    assert.equal(google.searchParams.get("cid"), links.ics);

    assert.equal(links.apple, "webcal://atlas.example/api/ics");

    const outlook = new URL(links.outlook);
    assert.equal(outlook.origin + outlook.pathname, "https://outlook.live.com/calendar/0/addfromweb");
    assert.equal(outlook.searchParams.get("url"), links.ics);
    assert.equal(outlook.searchParams.get("name"), "Contest Atlas");
  });

  it("carries ?lang=zh into every subscribed link", () => {
    const links = buildFeedLinks({ origin: "https://atlas.example", lang: "zh", name: "赛图" });
    assert.equal(links.ics, "https://atlas.example/api/ics?lang=zh");
    assert.match(links.google, /cid=https%3A%2F%2Fatlas\.example%2Fapi%2Fics%3Flang%3Dzh/);
    assert.equal(links.apple, "webcal://atlas.example/api/ics?lang=zh");
    assert.match(links.outlook, /name=%E8%B5%9B%E5%9B%BE/);
  });

  it("supports a narrower contest or month feed", () => {
    const contestLinks = buildFeedLinks({ origin: "https://atlas.example", lang: "zh", slug: "lanqiao" });
    assert.equal(contestLinks.ics, "https://atlas.example/api/ics?contest=lanqiao&lang=zh");
    const monthLinks = buildFeedLinks({ origin: "https://atlas.example", lang: "en", year: 2027, month: 1 });
    assert.equal(monthLinks.ics, "https://atlas.example/api/ics?year=2027&month=1");
  });
});

describe("single-contest Google Calendar event", () => {
  it("creates an all-day TEMPLATE event for the next actionable phase", () => {
    const c = contest([
      phase("2026-01-01", "2026-01-10", { phase: "registration" }),
      phase("2027-01-09", "2027-01-10", { phase: "regional", note_en: "Regional round", note_zh: "区域赛" }),
      phase("2027-04-17", "2027-04-19", { phase: "final" }),
    ]);
    const url = buildContestGoogleEventUrl({ contest: c, lang: "en", phaseLabel: label, today: "2026-12-26" });
    assert.ok(url);
    const parsed = new URL(url);
    assert.equal(parsed.origin + parsed.pathname, "https://calendar.google.com/calendar/render");
    assert.equal(parsed.searchParams.get("action"), "TEMPLATE");
    assert.equal(parsed.searchParams.get("text"), "Sample · label:regional");
    // End date is exclusive: Jan 9–10 inclusive becomes 20270109/20270111.
    assert.equal(parsed.searchParams.get("dates"), "20270109/20270111");
    assert.match(parsed.searchParams.get("details") ?? "", /Regional round/);
    assert.equal(parsed.searchParams.get("location"), "https://example.com/sample");
  });

  it("uses a one-day range for a single-day phase", () => {
    const c = contest([phase("2027-02-01", "2027-02-01", { phase: "contest" })]);
    const url = buildContestGoogleEventUrl({ contest: c, lang: "zh", phaseLabel: label, today: "2027-01-01" });
    assert.ok(url);
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("dates"), "20270201/20270202");
    assert.equal(parsed.searchParams.get("text"), "样例 · label:contest");
  });

  it("returns null for periodic contests and contests with no upcoming actionable phase", () => {
    const recurring = contest([], { periodic: true });
    assert.equal(buildContestGoogleEventUrl({ contest: recurring, lang: "en", phaseLabel: label, today: "2026-12-26" }), null);
    const ended = contest([phase("2026-01-01", "2026-01-02")]);
    assert.equal(buildContestGoogleEventUrl({ contest: ended, lang: "en", phaseLabel: label, today: "2026-12-26" }), null);
    const workshopOnly = contest([phase("2027-02-01", "2027-02-02", { phase: "workshop" })]);
    assert.equal(buildContestGoogleEventUrl({ contest: workshopOnly, lang: "en", phaseLabel: label, today: "2026-12-26" }), null);
  });
});
