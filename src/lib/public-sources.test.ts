import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPublicSourcesDashboard,
  emptyPublicSourcesDashboard,
  type PublicSourcesContestInput,
  type PublicSourcesSourceInput,
} from "./public-sources.ts";
import { SOURCE_KINDS, SOURCE_KIND_ORDER } from "./sources.ts";

const TODAY = "2026-06-15";

function makeContest(
  slug: string,
  overrides: Partial<PublicSourcesContestInput> = {},
): PublicSourcesContestInput {
  return {
    slug,
    name_zh: `赛事 ${slug}`,
    name_en: `Contest ${slug}`,
    short_zh: `短 ${slug}`,
    short_en: `Short ${slug}`,
    periodic: false,
    season: [
      {
        year: 2026,
        phase: "registration",
        start: TODAY,
        end: "2026-06-20",
        note_zh: "",
        note_en: "",
      },
    ],
    ...overrides,
  };
}

function makeSource(
  id: number,
  contestSlug: string,
  kind: string,
  overrides: Partial<PublicSourcesSourceInput> = {},
): PublicSourcesSourceInput {
  return {
    id,
    contestSlug,
    kind,
    labelZh: `来源 ${id}`,
    labelEn: `Source ${id}`,
    href: `https://source${id}.example/`,
    checkedAt: null,
    broken: false,
    ...overrides,
  };
}

function allKeys(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) allKeys(item, out);
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      out.add(key);
      allKeys(item, out);
    }
  }
  return out;
}

describe("public sources sanitization", () => {
  it("excludes hidden and ended contests and their sources", () => {
    const hiddenSecret = "HIDDEN-ADMIN-SECRET-MARKER";
    const endedSecret = "ENDED-ADMIN-SECRET-MARKER";
    const hiddenContest = makeContest("hidden-probe", {
      hidden: true,
      name_en: hiddenSecret,
      note_zh: hiddenSecret,
      verifiedAt: "2026-06-14 00:00:00+00",
      updated_by: "admin-secret-user",
      email: "admin-secret@example.invalid",
    });
    const endedContest = makeContest("ended-probe", {
      name_en: endedSecret,
      note_en: endedSecret,
      season: [
        {
          year: 2026,
          phase: "registration",
          start: "2026-05-01",
          end: "2026-05-02",
          note_zh: "",
          note_en: "",
        },
      ],
    });
    const publicContest = makeContest("public-probe");
    const dashboard = buildPublicSourcesDashboard(
      {
        contests: [hiddenContest, endedContest, publicContest],
        sources: [
          makeSource(1, "hidden-probe", "official", { href: "https://hidden.example/" }),
          makeSource(2, "ended-probe", "official", { href: "https://ended.example/" }),
          makeSource(3, "public-probe", "official", { href: "https://public.example/" }),
        ],
      },
      TODAY,
    );
    const json = JSON.stringify(dashboard);
    assert.ok(!json.includes("hidden-probe"), "hidden slug leaked");
    assert.ok(!json.includes(hiddenSecret), "hidden contest/admin marker leaked");
    assert.ok(!json.includes("ended-probe"), "ended slug leaked");
    assert.ok(!json.includes(endedSecret), "ended contest/admin marker leaked");
    assert.ok(!json.includes("https://hidden.example/"), "hidden source leaked");
    assert.ok(!json.includes("https://ended.example/"), "ended source leaked");
    assert.deepEqual(
      dashboard.sources.map((source) => source.href),
      ["https://public.example/"],
    );
    assert.deepEqual(
      dashboard.contests.map((contest) => contest.slug),
      ["public-probe"],
    );
    assert.equal(dashboard.contestsTracked, 1);
    assert.equal(dashboard.totalSources, 1);
  });

  it("never emits admin note, actor, user id or email fields", () => {
    const contest = makeContest("private-fields-probe", {
      note_zh: "PRIVATE-CONTEST-NOTE-ZH",
      note_en: "PRIVATE-CONTEST-NOTE-EN",
      noteZh: "PRIVATE-CAMEL-NOTE-ZH",
      noteEn: "PRIVATE-CAMEL-NOTE-EN",
      verified_by: "user-verified-secret",
      updated_by: "user-updated-secret",
      verifiedBy: "camel-verified-secret",
      updatedBy: "camel-updated-secret",
      email: "owner-secret@example.invalid",
    });
    const source = makeSource(7, "private-fields-probe", "official", {
      checkedAt: "2026-06-14 00:00:00+00",
      noteZh: "SOURCE-NOTE-ZH-SECRET",
      noteEn: "SOURCE-NOTE-EN-SECRET",
      verifiedBy: "source-verified-secret",
      updatedBy: "source-updated-secret",
      email: "source-email@example.invalid",
    });
    const dashboard = buildPublicSourcesDashboard(
      { contests: [contest], sources: [source] },
      TODAY,
    );
    const json = JSON.stringify(dashboard);
    for (const marker of [
      "PRIVATE-CONTEST-NOTE-ZH",
      "PRIVATE-CONTEST-NOTE-EN",
      "PRIVATE-CAMEL-NOTE-ZH",
      "PRIVATE-CAMEL-NOTE-EN",
      "user-verified-secret",
      "user-updated-secret",
      "camel-verified-secret",
      "camel-updated-secret",
      "owner-secret@example.invalid",
      "SOURCE-NOTE-ZH-SECRET",
      "SOURCE-NOTE-EN-SECRET",
      "source-verified-secret",
      "source-updated-secret",
      "source-email@example.invalid",
      "/admin-console",
    ]) {
      assert.ok(!json.includes(marker), `${marker} leaked into public payload`);
    }
    const keys = allKeys(dashboard);
    for (const forbidden of [
      "note_zh",
      "note_en",
      "noteZh",
      "noteEn",
      "verified_by",
      "updated_by",
      "verifiedBy",
      "updatedBy",
      "email",
      "userId",
      "user_id",
      "hidden",
      "sortOrder",
    ]) {
      assert.ok(!keys.has(forbidden), `forbidden field ${forbidden} present`);
    }
  });

  it("rejects non-http(s) source hrefs instead of rendering them", () => {
    const dashboard = buildPublicSourcesDashboard(
      {
        contests: [makeContest("href-probe")],
        sources: [
          makeSource(1, "href-probe", "official", { href: "javascript:alert(1)" }),
          makeSource(2, "href-probe", "official", { href: "data:text/html,hi" }),
          makeSource(3, "href-probe", "official", { href: "https://ok.example/" }),
        ],
      },
      TODAY,
    );
    assert.deepEqual(
      dashboard.sources.map((source) => source.href),
      ["https://ok.example/"],
    );
    assert.equal(dashboard.totalSources, 1);
  });
});

describe("public sources KPIs and breakdown", () => {
  it("counts verified contests, percentages and latest Shanghai dates honestly", () => {
    const dashboard = buildPublicSourcesDashboard(
      {
        contests: [
          makeContest("verified-a", {
            verifiedAt: "2026-06-10 23:30:00+00",
            updatedAt: "2026-06-02 16:30:00+00",
          }),
          makeContest("verified-b", {
            verifiedAt: "2026-06-12 01:00:00+00",
            updatedAt: "2026-06-11 17:00:00+00",
          }),
          makeContest("unverified", {
            updatedAt: "2026-06-01 00:00:00+00",
          }),
          makeContest("hidden-verified", {
            hidden: true,
            verifiedAt: "2026-06-14 00:00:00+00",
          }),
        ],
        sources: [],
      },
      TODAY,
    );
    assert.equal(dashboard.contestsTracked, 3);
    assert.equal(dashboard.verifiedContests, 2);
    assert.equal(dashboard.verifiedContestPct, 67);
    // 2026-06-10 23:30 UTC is already June 11 in Asia/Shanghai.
    assert.equal(dashboard.latestVerifiedAt, "2026-06-12");
    // 2026-06-11 17:00 UTC is June 12 in Asia/Shanghai.
    assert.equal(dashboard.latestUpdatedAt, "2026-06-12");
    assert.deepEqual(
      dashboard.contests.map((contest) => ({
        slug: contest.slug,
        verifiedAt: contest.verifiedAt,
        updatedAt: contest.updatedAt,
      })),
      [
        { slug: "unverified", verifiedAt: null, updatedAt: "2026-06-01" },
        { slug: "verified-a", verifiedAt: "2026-06-11", updatedAt: "2026-06-03" },
        { slug: "verified-b", verifiedAt: "2026-06-12", updatedAt: "2026-06-12" },
      ],
    );
  });

  it("reports all eight source kinds with verified/stale/unchecked/broken counts", () => {
    const contest = makeContest("breakdown-probe");
    const dashboard = buildPublicSourcesDashboard(
      {
        contests: [contest],
        sources: [
          makeSource(1, "breakdown-probe", "official", { checkedAt: TODAY }),
          makeSource(2, "breakdown-probe", "registration", { checkedAt: "2025-10-01" }),
          makeSource(3, "breakdown-probe", "schedule", { checkedAt: null }),
          makeSource(4, "breakdown-probe", "rules", { checkedAt: TODAY, broken: true }),
          makeSource(5, "breakdown-probe", "results", { checkedAt: TODAY }),
          makeSource(6, "breakdown-probe", "archive", { checkedAt: null }),
          makeSource(7, "breakdown-probe", "aggregator", { checkedAt: TODAY }),
          makeSource(8, "breakdown-probe", "other", { checkedAt: "2025-01-01" }),
          makeSource(9, "breakdown-probe", "unknown-kind", { checkedAt: null }),
        ],
      },
      TODAY,
    );
    assert.deepEqual(
      dashboard.kinds.map((row) => row.kind),
      [...SOURCE_KINDS],
    );
    assert.deepEqual(
      dashboard.kinds.map((row) => row.kind),
      [...SOURCE_KIND_ORDER],
    );
    const byKind = new Map(dashboard.kinds.map((row) => [row.kind, row]));
    assert.deepEqual(byKind.get("official"), {
      kind: "official",
      total: 1,
      verified: 1,
      stale: 0,
      unchecked: 0,
      broken: 0,
    });
    assert.deepEqual(byKind.get("registration"), {
      kind: "registration",
      total: 1,
      verified: 0,
      stale: 1,
      unchecked: 0,
      broken: 0,
    });
    assert.deepEqual(byKind.get("schedule"), {
      kind: "schedule",
      total: 1,
      verified: 0,
      stale: 0,
      unchecked: 1,
      broken: 0,
    });
    assert.deepEqual(byKind.get("rules"), {
      kind: "rules",
      total: 1,
      verified: 0,
      stale: 0,
      unchecked: 0,
      broken: 1,
    });
    assert.deepEqual(byKind.get("aggregator"), {
      kind: "aggregator",
      total: 1,
      verified: 1,
      stale: 0,
      unchecked: 0,
      broken: 0,
    });
    // Unknown kinds normalize to "other" rather than borrowing a trusted label.
    assert.deepEqual(byKind.get("other"), {
      kind: "other",
      total: 2,
      verified: 0,
      stale: 1,
      unchecked: 1,
      broken: 0,
    });
    assert.equal(dashboard.totalSources, 9);
    assert.equal(dashboard.firstPartySources, 6);
    assert.equal(dashboard.thirdPartySources, 3);
    assert.equal(dashboard.aggregatorSources, 1);
  });

  it("keeps a null checked_at unchecked with no invented date", () => {
    const dashboard = buildPublicSourcesDashboard(
      {
        contests: [makeContest("null-check-probe")],
        sources: [makeSource(1, "null-check-probe", "official", { checkedAt: null })],
      },
      TODAY,
    );
    assert.equal(dashboard.sources[0]?.state, "unchecked");
    assert.equal(dashboard.sources[0]?.checkedAt, null);
    const schedule = dashboard.kinds.find((row) => row.kind === "official");
    assert.equal(schedule?.unchecked, 1);
    assert.equal(schedule?.verified, 0);
  });

  it("returns an empty dashboard safely", () => {
    const empty = emptyPublicSourcesDashboard();
    assert.equal(empty.contestsTracked, 0);
    assert.equal(empty.totalSources, 0);
    assert.equal(empty.latestVerifiedAt, null);
    assert.equal(empty.latestUpdatedAt, null);
    assert.equal(empty.kinds.length, SOURCE_KINDS.length);
    assert.deepEqual(empty.contests, []);
    assert.deepEqual(empty.sources, []);
    const built = buildPublicSourcesDashboard({ contests: [], sources: [] }, TODAY);
    assert.deepEqual(built, empty);
  });
});
