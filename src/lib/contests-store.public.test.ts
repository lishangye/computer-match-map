import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, it } from "node:test";

/**
 * Integration coverage for the public read paths in `contests-store.server.ts`.
 *
 * The store is the boundary both the public site (via `listPublic` /
 * `getPublicBySlug`) and the Admin Console + Agent API (via `listAll` /
 * `getBySlug`) share. This runs against the in-memory PGLite seed so it needs
 * no server, but exercises the real SQL seed + row mapping + ended filter.
 *
 * Bare-node tests cannot resolve the `@/` alias, so this registers a tiny
 * resolve hook for this file only (TS type stripping still does the rest).
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/db") {
      // The real db module uses Vite's import.meta.glob for migrations; use the
      // filesystem-backed PGLite shim under node --test instead.
      return { url: new URL(`file://${resolve(ROOT, "tests/helpers/db-shim.mjs")}`).href, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const base = resolve(ROOT, "src", specifier.slice(2));
      for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
        if (existsSync(candidate)) {
          return { url: new URL(`file://${candidate}`).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

type Store = typeof import("./contests-store.server.ts");
let store: Store;

before(async () => {
  store = await import("./contests-store.server.ts");
});


const ENDED_SEED = ["noi", "csp", "noip", "c4", "nscscc", "ciscn", "cnsoftbei", "baidu-star"];
const PERIODIC_SEED = ["codeforces", "atcoder", "luogu", "nowcoder", "ctf-calendar"];
const TODAY = "2026-12-24";

describe("public catalog excludes ended contests at request time", () => {
  it("listPublic drops ended rows while keeping periodic, upcoming and ongoing rows", async () => {
    const publicRows = await store.listPublic({ today: TODAY });
    const slugs = publicRows.map((row) => row.slug);
    assert.equal(slugs.length, 10);
    for (const slug of ENDED_SEED) assert.equal(slugs.includes(slug), false, `${slug} should be hidden`);
    for (const slug of PERIODIC_SEED) assert.equal(slugs.includes(slug), true, `${slug} is periodic`);
    assert.ok(slugs.includes("lanqiao"), "ongoing/open contest stays visible");
    assert.ok(slugs.includes("icpc-asia-east"), "upcoming contest stays visible");
    assert.ok(slugs.includes("ccpc"), "upcoming contest stays visible");
  });

  it("listPublic search/category filters also exclude ended rows", async () => {
    const q = await store.listPublic({ q: "noip", today: TODAY });
    assert.deepEqual(q, []);
    const algorithm = await store.listPublic({ category: "algorithm", today: TODAY });
    assert.equal(algorithm.some((row) => ENDED_SEED.includes(row.slug)), false);
    assert.ok(algorithm.some((row) => row.slug === "lanqiao"));
  });

  it("boundary: a final phase ending today stays public, next day it is hidden", async () => {
    const onFinalDay = await store.listPublic({ today: "2026-11-28" });
    assert.ok(onFinalDay.some((row) => row.slug === "noip"), "NOIP final day is still ongoing");
    const dayAfter = await store.listPublic({ today: "2026-11-29" });
    assert.equal(dayAfter.some((row) => row.slug === "noip"), false);
  });

  it("getPublicBySlug rejects ended/hidden rows but keeps the boundary day visible", async () => {
    assert.equal(await store.getPublicBySlug("noip", TODAY), null);
    assert.ok(await store.getPublicBySlug("noip", "2026-11-28"));
    assert.ok(await store.getPublicBySlug("lanqiao", TODAY));
    assert.ok(await store.getPublicBySlug("codeforces", TODAY));
  });
});

describe("admin console and Agent API store reads keep ended contests", () => {
  it("listAll without public filtering still returns all 18 seed rows including ended", async () => {
    const all = await store.listAll({ includeHidden: false });
    const slugs = all.map((row) => row.slug);
    assert.equal(slugs.length, 18);
    for (const slug of ENDED_SEED) assert.ok(slugs.includes(slug), `${slug} remains readable for admin/API`);
  });

  it("getBySlug returns an ended row for admin/API detail and upsert paths", async () => {
    const row = await store.getBySlug("noip", { includeHidden: true });
    assert.ok(row);
    assert.equal(row?.slug, "noip");
    assert.equal(store.toPublicContest(row!).slug, "noip");
  });
});

describe("prize_usd validation and clearing", () => {
  it("accepts positive numbers, rounds them, and rejects malformed values", () => {
    const created = store.validateContestInput({
      slug: "prize-demo",
      name_zh: "奖金示例赛",
      name_en: "Prize Demo",
      category: "ai",
      audience: "open",
      format: { team: "individual", venue: "online" },
      prize_usd: 12345.6,
    });
    assert.equal(created.prize_usd, 12346);
    const empty = store.validateContestInput({ slug: "prize-demo", prize_usd: "" }, { partial: true });
    assert.equal(empty.prize_usd, null);
    for (const bad of [0, -1, Number.NaN, "abc", true, {}]) {
      assert.throws(
        () => store.validateContestInput({ slug: "prize-demo", prize_usd: bad }, { partial: true }),
        /Invalid prize_usd/,
      );
    }
  });

  it("persists prize_usd, preserves it when omitted, and clears it with null", async () => {
    const created = await store.create(
      store.validateContestInput({
        slug: "prize-store-demo",
        name_zh: "奖金存储示例",
        name_en: "Prize Store Demo",
        category: "ai",
        audience: "open",
        format: { team: "individual", venue: "online" },
        prize_usd: 50000,
      }),
      "test",
    );
    assert.equal(created.prize_usd, 50000);
    assert.equal(store.toPublicContest(created).prize_usd, 50000);

    const omitted = store.validateContestInput(
      { slug: "prize-store-demo", summary_en: "updated" },
      { partial: true },
    );
    assert.equal("prize_usd" in omitted, false);
    const preserved = await store.update("prize-store-demo", omitted, "test");
    assert.equal(preserved.prize_usd, 50000);

    const clearedInput = store.validateContestInput(
      { slug: "prize-store-demo", prize_usd: null },
      { partial: true },
    );
    assert.equal(clearedInput.prize_usd, null);
    const cleared = await store.update("prize-store-demo", clearedInput, "test");
    assert.equal(cleared.prize_usd, undefined);
    assert.equal(store.toPublicContest(cleared).prize_usd, undefined);
  });
});

describe("category validation", () => {
  it("accepts ai on create and partial update, and rejects unknown categories", () => {
    const created = store.validateContestInput({
      slug: "ai-demo",
      name_zh: "AI 示例赛",
      name_en: "AI Demo",
      category: "ai",
      audience: "college",
      format: { team: "individual", venue: "online" },
    });
    assert.equal(created.category, "ai");
    const patched = store.validateContestInput({ slug: "ai-demo", category: "ai" }, { partial: true });
    assert.equal(patched.category, "ai");
    assert.throws(
      () =>
        store.validateContestInput({
          slug: "bad-demo",
          name_zh: "未知分类",
          name_en: "Unknown",
          category: "robotics",
          audience: "open",
          format: { team: "individual", venue: "online" },
        }),
      /Invalid category/,
    );
    assert.throws(
      () => store.validateContestInput({ slug: "bad-demo", category: "robotics" }, { partial: true }),
      /Invalid category/,
    );
  });
});
