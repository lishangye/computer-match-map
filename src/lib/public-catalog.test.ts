import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import {
  PUBLIC_CATALOG_DEFAULT_LIMIT,
  PUBLIC_CATALOG_MAX_LIMIT,
  buildPublicCatalog,
  daysUntil,
  parsePublicCatalogQuery,
  publicCatalogUrl,
  type PublicCatalogQuery,
} from "./public-catalog.ts";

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
    name_zh: `${slug} 中文名`,
    name_en: `${slug} EN`,
    short_zh: `${slug} 简介`,
    short_en: `${slug} short`,
    category: "ai",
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
    official_url: `https://example.com/${slug}`,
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

function query(overrides: Partial<PublicCatalogQuery> = {}): PublicCatalogQuery {
  return { lang: "zh", limit: PUBLIC_CATALOG_DEFAULT_LIMIT, ...overrides };
}

describe("parsePublicCatalogQuery", () => {
  it("applies safe defaults for an empty querystring", () => {
    const parsed = parsePublicCatalogQuery(new URLSearchParams());
    assert.equal(parsed.lang, "zh");
    assert.equal(parsed.limit, PUBLIC_CATALOG_DEFAULT_LIMIT);
    assert.equal(parsed.category, undefined);
    assert.equal(parsed.status, undefined);
    assert.equal(parsed.closingDays, undefined);
    assert.equal(parsed.sort, undefined);
  });

  it("normalizes case, ignores unknown enum values and clamps the limit", () => {
    const parsed = parsePublicCatalogQuery(
      new URLSearchParams(
        "lang=en&category=AI&status=OPEN&audience=all&venue=onsite&sort=DEADLINE&limit=9999&q=%20%20",
      ),
    );
    assert.equal(parsed.lang, "en");
    assert.equal(parsed.category, "ai");
    assert.equal(parsed.status, "open");
    assert.equal(parsed.audience, undefined);
    assert.equal(parsed.venue, "onsite");
    assert.equal(parsed.sort, "deadline");
    assert.equal(parsed.limit, PUBLIC_CATALOG_MAX_LIMIT);
    assert.equal(parsed.q, undefined);
  });

  it("accepts `days` as an alias of `closingDays` and drops non-numeric values", () => {
    assert.equal(parsePublicCatalogQuery(new URLSearchParams("days=7")).closingDays, 7);
    assert.equal(
      parsePublicCatalogQuery(new URLSearchParams("closingDays=3&days=7")).closingDays,
      3,
    );
    assert.equal(parsePublicCatalogQuery(new URLSearchParams("closingDays=abc")).closingDays, undefined);
    assert.equal(parsePublicCatalogQuery(new URLSearchParams("limit=0")).limit, PUBLIC_CATALOG_DEFAULT_LIMIT);
    assert.equal(parsePublicCatalogQuery(new URLSearchParams("minPrize=abc")).minPrize, undefined);
  });

  it("ignores an unknown sort and reports it", () => {
    const parsed = parsePublicCatalogQuery(new URLSearchParams("sort=random"));
    assert.equal(parsed.sort, undefined);
    assert.equal(parsed.sortIgnored, "random");
  });
});

describe("buildPublicCatalog", () => {
  const today = "2026-12-31";
  const list = [
    contest("soon", [phase("2026-12-20", "2027-01-02")], { prize_usd: 500, popularity: 70 }),
    contest("later", [phase("2027-01-05", "2027-02-01")], { prize_usd: 1000, popularity: 60 }),
    contest("ended", [phase("2026-01-01", "2026-01-10")]),
    contest("periodic-hub", [phase("2020-01-01", "2030-01-01", "contest")], {
      periodic: true,
      category: "algorithm",
      format: { team: "team", venue: "hybrid" },
    }),
  ];

  it("drops ended contests, sorts by soonest deadline by default and never leaks ended rows", () => {
    const body = buildPublicCatalog(list, query(), today, new Date("2026-12-31T08:00:00Z"));
    assert.equal(body.ok, true);
    assert.equal(body.today, today);
    assert.equal(body.generatedAt, "2026-12-31T08:00:00.000Z");
    assert.deepEqual(
      body.items.map((item) => item.slug),
      ["soon", "later", "periodic-hub"],
    );
    assert.equal(body.total, 3);
    assert.equal(body.query.sort, "deadline");
  });

  it("projects slim item fields in the requested language", () => {
    const body = buildPublicCatalog(list, query({ lang: "en" }), today);
    const first = body.items[0]!;
    assert.equal(first.name, "soon EN");
    assert.equal(first.short, "soon short");
    assert.equal(first.deadline, "2027-01-02");
    assert.equal(first.deadlinePhase, "registration");
    assert.equal(first.daysLeft, 2);
    assert.equal(first.prizeUsd, 500);
    assert.equal(first.url, "/contest/soon?lang=en");
    assert.equal(first.officialUrl, "https://example.com/soon");
    assert.equal(first.status, "open");
    assert.equal(first.updatedAt, null);

    const periodic = body.items[2]!;
    assert.equal(periodic.deadline, null);
    assert.equal(periodic.daysLeft, null);
    assert.equal(periodic.status, "periodic");
  });

  it("filters by closing window, category, venue and minimum prize like the site", () => {
    assert.deepEqual(
      buildPublicCatalog(list, query({ closingDays: 7 }), today).items.map((i) => i.slug),
      ["soon"],
    );
    assert.deepEqual(
      buildPublicCatalog(list, query({ venue: "onsite" }), today).items.map((i) => i.slug),
      ["periodic-hub"], // hybrid also matches an onsite query
    );
    assert.deepEqual(
      buildPublicCatalog(list, query({ minPrize: 800 }), today).items.map((i) => i.slug),
      ["later"],
    );
    const ongoing = contest("ongoing", [phase("2026-12-25", "2027-01-05", "contest")]);
    assert.deepEqual(
      buildPublicCatalog([...list, ongoing], query({ status: "ongoing" }), today).items.map(
        (i) => i.slug,
      ),
      ["ongoing"],
    );
  });

  it("returns an empty, non-error payload when nothing matches", () => {
    const body = buildPublicCatalog(list, query({ category: "ctf" }), today);
    assert.equal(body.ok, true);
    assert.equal(body.count, 0);
    assert.equal(body.total, 0);
    assert.deepEqual(body.items, []);
  });

  it("caps items at `limit` while reporting the full match total", () => {
    const body = buildPublicCatalog(list, query({ limit: 1 }), today);
    assert.equal(body.count, 1);
    assert.equal(body.total, 3);
    assert.deepEqual(body.items.map((i) => i.slug), ["soon"]);
  });

  it("uses relevance for a search query unless the caller picks a sort", () => {
    const search = buildPublicCatalog(list, query({ q: "later" }), today);
    assert.equal(search.query.sort, "relevance");
    assert.deepEqual(search.items.map((i) => i.slug), ["later"]);
    const explicit = buildPublicCatalog(list, query({ q: "later", sort: "deadline" }), today);
    assert.equal(explicit.query.sort, "deadline");
    assert.deepEqual(explicit.items.map((i) => i.slug), ["later"]);
  });

  it("truncates long short text to keep payloads small", () => {
    const long = contest("long", [phase("2027-01-01", "2027-01-02")], {
      short_zh: "很长的简介".repeat(80),
    });
    const item = buildPublicCatalog([long], query(), today).items[0]!;
    assert.ok(item.short.length <= 140, `short length ${item.short.length}`);
    assert.ok(item.short.endsWith("…"));
  });
});

describe("helpers", () => {
  it("daysUntil handles bad input", () => {
    assert.equal(daysUntil("2026-12-31", "2027-01-02"), 2);
    assert.equal(daysUntil("bad", "2027-01-02"), null);
  });

  it("publicCatalogUrl builds the documented querystring", () => {
    const url = publicCatalogUrl("https://atlas.ztyrlsy.site/", {
      category: "ai",
      closingDays: 7,
      limit: 8,
    });
    assert.equal(
      url,
      "https://atlas.ztyrlsy.site/api/public/catalog.json?lang=zh&category=ai&closingDays=7&limit=8",
    );
  });
});
