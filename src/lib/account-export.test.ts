import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, it } from "node:test";

/**
 * Regression coverage for the signed-in personal export's saved-contest slice.
 *
 * Runs against the in-memory PGLite seed with synthetic users, favorites and
 * contests. Bare-node tests cannot resolve the `@/` alias, so register the same
 * small resolve hook used by `contests-store.public.test.ts`.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/db") {
      return {
        url: new URL(`file://${resolve(ROOT, "tests/helpers/db-shim.mjs")}`).href,
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/")) {
      const base = resolve(ROOT, "src", specifier.slice(2));
      for (const candidate of [
        `${base}.ts`,
        `${base}.tsx`,
        `${base}/index.ts`,
        `${base}/index.tsx`,
      ]) {
        if (existsSync(candidate)) {
          return { url: new URL(`file://${candidate}`).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const TODAY = "2026-12-30";
const OWNER = "export-test-owner";
const OTHER = "export-test-other";
const EMPTY = "export-test-empty";

const OWNER_ENDED = "maint-export-ended";
const OWNER_ONGOING = "maint-export-ongoing";
const OWNER_HIDDEN = "maint-export-hidden";
const OWNER_DELETED = "maint-export-deleted";
const UNFAVORITED = "maint-export-unfavorited";
const OTHER_FAVORITE = "maint-export-other";

let store: typeof import("./contests-store.server.ts");
let sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
let buildPersonalSavedExport: typeof import("./account-export.server.ts").buildPersonalSavedExport;
let buildSavedExport: typeof import("./export.ts").buildSavedExport;
let statusOf: typeof import("./contest.ts").statusOf;

function contestInput(
  slug: string,
  opts: { start: string; end: string; hidden?: boolean; popularity?: number; marker?: string },
) {
  return store.validateContestInput({
    slug,
    name_zh: `合成赛事 ${slug}`,
    name_en: `Synthetic ${slug}`,
    category: "algorithm",
    audience: "college",
    format: { team: "individual", venue: "online" },
    organizer_zh: "合成主办方",
    organizer_en: "Synthetic Organizer",
    summary_zh: "合成简介",
    summary_en: opts.marker ?? "Synthetic summary",
    official_url: "https://example.test/",
    season: [
      {
        year: Number(opts.start.slice(0, 4)),
        phase: "final",
        start: opts.start,
        end: opts.end,
        note_zh: "",
        note_en: "",
      },
    ],
    popularity: opts.popularity ?? 50,
    hidden: opts.hidden ?? false,
  });
}

before(async () => {
  store = await import("./contests-store.server.ts");
  sql = await (await import("@/lib/db")).getSql();
  ({ buildPersonalSavedExport } = await import("./account-export.server.ts"));
  ({ buildSavedExport } = await import("./export.ts"));
  ({ statusOf } = await import("./contest.ts"));

  await store.ensureSeeded();
  await sql`
    insert into "user" (id, name, email, "emailVerified") values
      (${OWNER}, 'Export Owner', 'export-owner@example.test', true),
      (${OTHER}, 'Export Other', 'export-other@example.test', true),
      (${EMPTY}, 'Export Empty', 'export-empty@example.test', true)
    on conflict (id) do nothing
  `;

  const ended = await store.create(
    contestInput(OWNER_ENDED, { start: "2020-01-01", end: "2020-01-02", popularity: 91 }),
    "test",
  );
  const ongoing = await store.create(
    contestInput(OWNER_ONGOING, { start: "2020-01-01", end: "2999-12-31", popularity: 90 }),
    "test",
  );
  assert.equal(statusOf(ended, TODAY), "ended");
  assert.equal(statusOf(ongoing, TODAY), "ongoing");

  const hidden = await store.create(
    contestInput(OWNER_HIDDEN, {
      start: "2020-01-01",
      end: "2020-01-02",
      hidden: true,
      popularity: 99,
      marker: "HIDDEN-EXPORT-SECRET",
    }),
    "test",
  );
  const deleted = await store.create(
    contestInput(OWNER_DELETED, {
      start: "2020-01-01",
      end: "2999-12-31",
      popularity: 98,
      marker: "DELETED-EXPORT-SECRET",
    }),
    "test",
  );
  await store.remove(deleted.slug);
  await store.create(
    contestInput(UNFAVORITED, {
      start: "2020-01-01",
      end: "2999-12-31",
      popularity: 97,
      marker: "UNFAVORITED-EXPORT-SECRET",
    }),
    "test",
  );
  await store.create(
    contestInput(OTHER_FAVORITE, {
      start: "2020-01-01",
      end: "2999-12-31",
      popularity: 96,
      marker: "OTHER-USER-EXPORT-SECRET",
    }),
    "test",
  );

  for (const slug of [ended.slug, ongoing.slug, hidden.slug, deleted.slug]) {
    await sql`
      insert into favorites (user_id, contest_slug)
      values (${OWNER}, ${slug})
      on conflict do nothing
    `;
  }
  await sql`
    insert into favorites (user_id, contest_slug)
    values (${OTHER}, ${OTHER_FAVORITE})
    on conflict do nothing
  `;
});

describe("personal export saved contests", () => {
  it("includes the owner's visible ended and ongoing favorites", async () => {
    const saved = await buildPersonalSavedExport(OWNER);
    assert.equal(saved.schemaVersion, 1);
    assert.equal(saved.generator, "Contest Atlas");
    assert.equal(saved.lang, "en");
    assert.equal(saved.count, 2);
    assert.deepEqual(saved.slugs, [OWNER_ENDED, OWNER_ONGOING]);
    assert.deepEqual(
      saved.contests.map((contest) => contest.slug),
      [OWNER_ENDED, OWNER_ONGOING],
    );
    assert.deepEqual(
      saved.contests.map((contest) => contest.name.en),
      [`Synthetic ${OWNER_ENDED}`, `Synthetic ${OWNER_ONGOING}`],
    );
    assert.ok(saved.contests.every((contest) => contest.season.length === 1));
  });

  it("excludes hidden, deleted, unfavorited and other-account contests", async () => {
    const saved = await buildPersonalSavedExport(OWNER);
    const json = JSON.stringify(saved);
    for (const slug of [OWNER_HIDDEN, OWNER_DELETED, UNFAVORITED, OTHER_FAVORITE]) {
      assert.equal(saved.slugs.includes(slug), false, `${slug} leaked as a slug`);
      assert.equal(json.includes(slug), false, `${slug} leaked in payload`);
    }
    for (const marker of [
      "HIDDEN-EXPORT-SECRET",
      "DELETED-EXPORT-SECRET",
      "UNFAVORITED-EXPORT-SECRET",
      "OTHER-USER-EXPORT-SECRET",
    ]) {
      assert.equal(json.includes(marker), false, `${marker} leaked in payload`);
    }
  });

  it("keeps the empty-list shape unchanged", async () => {
    const saved = await buildPersonalSavedExport(EMPTY);
    const { exportedAt, ...rest } = saved;
    assert.match(exportedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(rest, {
      schemaVersion: 1,
      generator: "Contest Atlas",
      lang: "en",
      count: 0,
      slugs: [],
      contests: [],
    });
    const fixed = new Date("2026-10-01T08:00:00.000Z");
    assert.equal(buildSavedExport([], [], "en", fixed).count, 0);
  });

  it("does not change the public catalog: ended and hidden rows stay hidden there", async () => {
    const publicSlugs = (await store.listPublic({ today: TODAY })).map((contest) => contest.slug);
    assert.equal(publicSlugs.includes(OWNER_ENDED), false);
    assert.equal(publicSlugs.includes(OWNER_HIDDEN), false);
    assert.equal(publicSlugs.includes(OWNER_ONGOING), true);
  });
});
