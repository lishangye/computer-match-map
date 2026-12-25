import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import {
  PERSONAL_ICS_TOKEN_PREFIX,
  hashPersonalIcsToken,
  isPersonalIcsToken,
  mintPersonalIcsToken,
  personalIcsContests,
  personalIcsSubscribePath,
  personalIcsTokenPrefix,
} from "./personal-ics.ts";
import {
  PERSONAL_ICS_CACHE_CONTROL,
  PUBLIC_ICS_CACHE_CONTROL,
  personalIcsFeedResponse,
} from "./personal-ics-response.ts";

function phase(slug: string, start: string, end: string): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)),
    phase: "contest",
    start,
    end,
    note_zh: `${slug} 中文节点`,
    note_en: `${slug} node`,
  };
}

function contest(slug: string, extra: Partial<Contest> = {}): Contest {
  return {
    id: slug,
    slug,
    name_zh: `赛事 ${slug}`,
    name_en: `Contest ${slug}`,
    short_zh: slug,
    short_en: slug,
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
    official_url: "https://example.com/",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [phase(slug, "2026-11-01", "2026-11-02")],
    periodic: false,
    featured: false,
    popularity: 50,
    tags: [],
    ...extra,
  };
}

const favoriteContest = contest("favorite-one");
const otherContest = contest("not-favorited");
const catalog = [favoriteContest, otherContest];
const label = (key: string) => key;

describe("personal ICS tokens", () => {
  it("mints random, URL-safe tokens that do not leak the hash", () => {
    const a = mintPersonalIcsToken();
    const b = mintPersonalIcsToken();
    assert.ok(a.startsWith(PERSONAL_ICS_TOKEN_PREFIX));
    assert.ok(isPersonalIcsToken(a));
    assert.notEqual(a, b);
    assert.match(a, /^atlas_ics_[A-Za-z0-9_-]+$/);
    const hash = hashPersonalIcsToken(a);
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.notEqual(hash, hashPersonalIcsToken(b));
    assert.equal(hash.includes(a), false);
    assert.ok(a.startsWith(personalIcsTokenPrefix(a)));
  });

  it("builds a path with an encoded token and language", () => {
    assert.equal(
      personalIcsSubscribePath("atlas_ics_abc", "en"),
      "/api/ics?token=atlas_ics_abc&lang=en",
    );
  });
});

describe("personalIcsContests", () => {
  it("keeps only favorites that the public catalog still knows, in catalog order", () => {
    assert.deepEqual(
      personalIcsContests(catalog, ["not-favorited", "missing", "favorite-one"]).map((c) => c.slug),
      ["favorite-one", "not-favorited"],
    );
    assert.deepEqual(personalIcsContests(catalog, ["missing"]), []);
    assert.deepEqual(personalIcsContests(catalog, []), []);
  });
});

describe("personalIcsFeedResponse", () => {
  it("exports only the token owner's public favorites with private cache headers", async () => {
    const result = await personalIcsFeedResponse({
      token: "atlas_ics_valid_token",
      lang: "zh",
      catalog,
      phaseLabel: label,
      lookup: async (token) =>
        token === "atlas_ics_valid_token"
          ? { userId: "user-1", favoriteSlugs: ["favorite-one", "missing"] }
          : null,
    });
    assert.equal(result.status, 200);
    assert.equal(result.headers["cache-control"], PERSONAL_ICS_CACHE_CONTROL);
    assert.equal(result.headers["cache-control"], "private, no-store");
    assert.match(result.headers["content-type"] ?? "", /text\/calendar/);
    assert.ok(result.body.startsWith("BEGIN:VCALENDAR"));
    assert.ok(result.body.includes("favorite-one-"));
    assert.equal(result.body.includes("not-favorited-"), false, "must not export a non-favorite contest");
    assert.equal(result.body.includes("missing-"), false);
  });

  it("returns 401 for invalid or missing tokens and never caches the refusal publicly", async () => {
    const invalid = await personalIcsFeedResponse({
      token: "wrong-token",
      lang: "zh",
      catalog,
      phaseLabel: label,
      lookup: async () => null,
    });
    assert.equal(invalid.status, 401);
    assert.equal(invalid.headers["cache-control"], "private, no-store");
    assert.equal(invalid.body.includes("BEGIN:VCALENDAR"), false);

    const missing = await personalIcsFeedResponse({
      token: "",
      lang: "zh",
      catalog,
      phaseLabel: label,
      lookup: async () => ({ userId: "user-1", favoriteSlugs: ["favorite-one"] }),
    });
    assert.equal(missing.status, 401);
    assert.equal(missing.headers["cache-control"], "private, no-store");

    const lookupThrows = await personalIcsFeedResponse({
      token: "atlas_ics_valid_token",
      lang: "zh",
      catalog,
      phaseLabel: label,
      lookup: async () => {
        throw new Error("db down");
      },
    });
    assert.equal(lookupThrows.status, 401);
  });

  it("keeps the public feed cache policy distinct from the private one", () => {
    assert.equal(PUBLIC_ICS_CACHE_CONTROL, "public, max-age=3600");
    assert.notEqual(PUBLIC_ICS_CACHE_CONTROL, PERSONAL_ICS_CACHE_CONTROL);
  });
});
