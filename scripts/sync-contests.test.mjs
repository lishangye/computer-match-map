import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { contests as seedContests } from "../src/data/contests.ts";
import {
  SyncError,
  exportContests,
  importContests,
  openSql,
  validateContestDocument,
} from "./sync-contests.mjs";

let db;
let root;

function sampleDoc(slug, overrides = {}) {
  return {
    id: slug,
    slug,
    name_zh: "示例比赛",
    name_en: "Example Contest",
    short_zh: "示例",
    short_en: "Example",
    category: "ai",
    audience: "college",
    format: { team: "individual", venue: "online" },
    organizer_zh: "示例主办方",
    organizer_en: "Example Org",
    summary_zh: "一个用于同步测试的比赛。",
    summary_en: "A contest used for sync tests.",
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: "https://example.com/contest",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [
      {
        year: 2026,
        phase: "contest",
        start: "2026-05-01",
        end: "2026-05-02",
        note_zh: "",
        note_en: "",
      },
    ],
    periodic: false,
    featured: false,
    popularity: 42,
    tags: ["测试", "AI"],
    ...overrides,
  };
}

async function freshDir(name) {
  return mkdtemp(join(root, `${name}-`));
}

before(async () => {
  db = await openSql({});
  root = await mkdtemp(join(tmpdir(), "atlas-sync-test-"));
});

after(async () => {
  await db.close();
  await rm(root, { recursive: true, force: true });
});

describe("sync-contests export/import", () => {
  it("exports one deterministic JSON file per contest and round-trips", async () => {
    const dir = await freshDir("roundtrip");
    const catalog = seedContests.slice(0, 2);
    const exported = await exportContests({ sql: db.sql, outDir: dir, catalog });
    assert.equal(exported.exported, 2);
    const files = await readdir(dir);
    assert.deepEqual(files, [`${catalog[1].slug}.json`, `${catalog[0].slug}.json`].sort());

    const text = await readFile(join(dir, `${catalog[0].slug}.json`), "utf8");
    assert.ok(text.endsWith("\n"));
    const doc = JSON.parse(text);
    assert.equal(doc.slug, catalog[0].slug);
    assert.equal("hidden" in doc, false);
    assert.equal("verified_at" in doc, false);
    assert.equal("favorites" in doc, false);
    assert.equal("notes" in doc, false);
    // Canonical key order starts with id and slug.
    assert.deepEqual(Object.keys(doc).slice(0, 2), ["id", "slug"]);

    const first = await importContests({ sql: db.sql, dir });
    assert.equal(first.files, 2);
    assert.equal(first.created, 2);
    assert.equal(first.updated, 0);

    const second = await importContests({ sql: db.sql, dir });
    assert.equal(second.created, 0);
    assert.equal(second.updated, 0);
    assert.equal(second.unchanged, 2);
    const rows = await db.sql`select count(*)::int as n from contests`;
    assert.equal(Number(rows[0].n), 2);
  });

  it("dry-run validates and plans without writing rows", async () => {
    const dir = await freshDir("dry");
    await writeFile(join(dir, "dry-run-demo.json"), JSON.stringify(sampleDoc("dry-run-demo")), "utf8");
    const result = await importContests({ sql: db.sql, dir, dryRun: true });
    assert.equal(result.created, 1);
    assert.equal(result.dryRun, true);
    const rows = await db.sql`select count(*)::int as n from contests where slug = ${"dry-run-demo"}`;
    assert.equal(Number(rows[0].n), 0);
  });

  it("dry-run rejects two new contest files sharing the same id", async () => {
    const dir = await freshDir("dry-id-clash");
    const sharedId = "dry-clash-shared-id";
    await writeFile(
      join(dir, "dry-clash-one.json"),
      JSON.stringify(sampleDoc("dry-clash-one", { id: sharedId })),
      "utf8",
    );
    await writeFile(
      join(dir, "dry-clash-two.json"),
      JSON.stringify(sampleDoc("dry-clash-two", { id: sharedId })),
      "utf8",
    );
    await assert.rejects(
      () => importContests({ sql: db.sql, dir, dryRun: true }),
      (err) =>
        err instanceof SyncError &&
        err.message ===
          `Contest dry-clash-two uses id "${sharedId}" already owned by dry-clash-one`,
    );
    const rows = await db.sql`
      select count(*)::int as n from contests where slug in ('dry-clash-one', 'dry-clash-two')
    `;
    assert.equal(Number(rows[0].n), 0);
  });

  it("real import rejects two new contest files sharing the same id before inserting any row", async () => {
    const dir = await freshDir("import-id-clash");
    const sharedId = "import-clash-shared-id";
    await writeFile(
      join(dir, "import-clash-one.json"),
      JSON.stringify(sampleDoc("import-clash-one", { id: sharedId })),
      "utf8",
    );
    await writeFile(
      join(dir, "import-clash-two.json"),
      JSON.stringify(sampleDoc("import-clash-two", { id: sharedId })),
      "utf8",
    );
    await assert.rejects(
      () => importContests({ sql: db.sql, dir }),
      (err) =>
        err instanceof SyncError &&
        err.message ===
          `Contest import-clash-two uses id "${sharedId}" already owned by import-clash-one`,
    );
    const rows = await db.sql`
      select count(*)::int as n from contests where slug in ('import-clash-one', 'import-clash-two')
    `;
    assert.equal(Number(rows[0].n), 0);
  });

  it("updates data files but preserves hidden, verified stamps and user data", async () => {
    const dir = await freshDir("preserve");
    const doc = sampleDoc("preserve-demo");
    await writeFile(join(dir, "preserve-demo.json"), JSON.stringify(doc), "utf8");
    await importContests({ sql: db.sql, dir });

    await db.sql`
      update contests
      set hidden = true,
          note_zh = '运营备注保留',
          note_en = 'keep ops note',
          verified_at = '2026-12-01T00:00:00Z'::timestamptz,
          verified_by = 'admin-user'
      where slug = 'preserve-demo'
    `;
    await db.sql`
      insert into "user" (id, name, email, "emailVerified")
      values ('sync-user', 'Sync User', 'sync@example.invalid', true)
      on conflict (id) do nothing
    `;
    await db.sql`
      insert into favorites (user_id, contest_slug) values ('sync-user', 'preserve-demo')
      on conflict (user_id, contest_slug) do nothing
    `;
    await db.sql`
      insert into contest_notes (user_id, contest_slug, body)
      values ('sync-user', 'preserve-demo', 'private note body')
      on conflict (user_id, contest_slug) do update set body = excluded.body
    `;

    const changed = sampleDoc("preserve-demo", { summary_zh: "更新后的简介", popularity: 77 });
    await writeFile(join(dir, "preserve-demo.json"), JSON.stringify(changed), "utf8");
    const result = await importContests({ sql: db.sql, dir });
    assert.equal(result.updated, 1);

    const rows = await db.sql`
      select hidden, note_zh, note_en, verified_at::text as verified_at, verified_by,
             payload->>'summary_zh' as summary_zh, popularity
      from contests where slug = 'preserve-demo'
    `;
    assert.equal(rows[0].hidden, true);
    assert.equal(rows[0].note_zh, "运营备注保留");
    assert.equal(rows[0].note_en, "keep ops note");
    assert.ok(rows[0].verified_at);
    assert.equal(rows[0].verified_by, "admin-user");
    assert.equal(rows[0].summary_zh, "更新后的简介");
    assert.equal(Number(rows[0].popularity), 77);

    const fav = await db.sql`select count(*)::int as n from favorites where contest_slug = 'preserve-demo'`;
    const note = await db.sql`select body from contest_notes where contest_slug = 'preserve-demo'`;
    assert.equal(Number(fav[0].n), 1);
    assert.equal(note[0].body, "private note body");

    // Export never carries private/user or operational data.
    const out = await freshDir("preserve-export");
    await exportContests({ sql: db.sql, outDir: out });
    const exportedText = await readFile(join(out, "preserve-demo.json"), "utf8");
    assert.ok(exportedText.includes("更新后的简介"));
    assert.equal(exportedText.includes("private note body"), false);
    assert.equal(exportedText.includes("admin-user"), false);
    assert.equal(exportedText.includes("运营备注保留"), false);

    const again = await importContests({ sql: db.sql, dir });
    assert.equal(again.unchanged, 1);
    assert.equal(again.updated, 0);
  });

  it("rejects invalid JSON, invalid filename slug, slug mismatch and schema errors before writing", async () => {
    const badJson = await freshDir("bad-json");
    await writeFile(join(badJson, "broken.json"), "{not json", "utf8");
    await assert.rejects(
      () => importContests({ sql: db.sql, dir: badJson }),
      (err) => err instanceof SyncError && err.errors.some((line) => /invalid JSON/.test(line)),
    );

    const badSlug = await freshDir("bad-slug");
    await writeFile(join(badSlug, "Bad Slug.json"), JSON.stringify(sampleDoc("bad-slug")), "utf8");
    await assert.rejects(
      () => importContests({ sql: db.sql, dir: badSlug }),
      (err) => err instanceof SyncError && err.errors.some((line) => /invalid slug filename/.test(line)),
    );

    const mismatch = await freshDir("mismatch");
    await writeFile(join(mismatch, "demo.json"), JSON.stringify(sampleDoc("other")), "utf8");
    await assert.rejects(
      () => importContests({ sql: db.sql, dir: mismatch }),
      (err) => err instanceof SyncError && err.errors.some((line) => /does not match filename/.test(line)),
    );

    const schema = await freshDir("schema");
    const good = sampleDoc("good-doc");
    const badCategory = sampleDoc("bad-doc", { category: "robotics" });
    const badDate = sampleDoc("bad-date", {
      season: [{ year: 2026, phase: "contest", start: "2026-02-30", end: "2026-03-01", note_zh: "", note_en: "" }],
    });
    await writeFile(join(schema, "good-doc.json"), JSON.stringify(good), "utf8");
    await writeFile(join(schema, "bad-doc.json"), JSON.stringify(badCategory), "utf8");
    await writeFile(join(schema, "bad-date.json"), JSON.stringify(badDate), "utf8");
    await assert.rejects(
      () => importContests({ sql: db.sql, dir: schema }),
      (err) =>
        err instanceof SyncError &&
        err.errors.some((line) => /invalid category/.test(line)) &&
        err.errors.some((line) => /real YYYY-MM-DD/.test(line)),
    );
    const rows = await db.sql`select count(*)::int as n from contests where slug in ('good-doc', 'bad-doc', 'bad-date')`;
    assert.equal(Number(rows[0].n), 0, "validation failure must not partially import good files");

    assert.throws(
      () => validateContestDocument(sampleDoc("bad-slug-doc", { slug: "Bad Slug" }), "bad-slug-doc"),
      /invalid slug/,
    );
  });

  it("export removes stale JSON files so the directory mirrors the catalog", async () => {
    const dir = await freshDir("prune");
    await writeFile(join(dir, "stale.json"), "{}", "utf8");
    const result = await exportContests({ sql: db.sql, outDir: dir, catalog: [sampleDoc("fresh-doc")] });
    assert.deepEqual(result.removed, ["stale.json"]);
    assert.deepEqual(await readdir(dir), ["fresh-doc.json"]);
  });

  it("validates, exports, imports and clears structured prize_usd", async () => {
    const invalid = sampleDoc("prize-bad", { prize_usd: -5 });
    assert.throws(
      () => validateContestDocument(invalid, "prize-bad"),
      /prize_usd must be a positive number/,
    );
    assert.throws(
      () => validateContestDocument(sampleDoc("prize-bad", { prize_usd: "5000" }), "prize-bad"),
      /prize_usd must be a positive number/,
    );

    const dir = await freshDir("prize");
    const doc = sampleDoc("prize-demo", { prize_usd: 50000 });
    await writeFile(join(dir, "prize-demo.json"), JSON.stringify(doc), "utf8");
    const validated = validateContestDocument(doc, "prize-demo");
    assert.equal(validated.prize_usd, 50000);

    const first = await importContests({ sql: db.sql, dir });
    assert.equal(first.created, 1);
    const rows = await db.sql`
      select payload->>'prize_usd' as prize_usd from contests where slug = ${"prize-demo"}
    `;
    assert.equal(rows[0].prize_usd, "50000");

    const out = await freshDir("prize-export");
    await exportContests({ sql: db.sql, outDir: out, catalog: [doc] });
    const exported = JSON.parse(await readFile(join(out, "prize-demo.json"), "utf8"));
    assert.equal(exported.prize_usd, 50000);

    const unchanged = await importContests({ sql: db.sql, dir });
    assert.equal(unchanged.unchanged, 1);

    await writeFile(join(dir, "prize-demo.json"), JSON.stringify(sampleDoc("prize-demo")), "utf8");
    const cleared = await importContests({ sql: db.sql, dir });
    assert.equal(cleared.updated, 1);
    const after = await db.sql`
      select payload ? 'prize_usd' as has_prize from contests where slug = ${"prize-demo"}
    `;
    assert.equal(after[0].has_prize, false);
  });

  it("preserves event_id on import validation and export canonicalization", async () => {
    const dir = await freshDir("event-id");
    const doc = sampleDoc("event-id-demo", {
      season: [
        {
          year: 2027,
          phase: "contest",
          start: "2027-01-09",
          end: "2027-01-09",
          start_time: "14:00",
          end_time: "18:00",
          event_id: "ahc077",
          note_zh: "",
          note_en: "",
        },
      ],
    });
    const validated = validateContestDocument(doc, "event-id-demo");
    assert.equal(validated.season[0].event_id, "ahc077");
    assert.throws(
      () =>
        validateContestDocument(
          sampleDoc("event-id-bad", {
            season: [{ ...doc.season[0], event_id: "bad\nid" }],
          }),
          "event-id-bad",
        ),
      /event_id/,
    );
    await writeFile(join(dir, "event-id-demo.json"), JSON.stringify(doc), "utf8");
    const imported = await importContests({ sql: db.sql, dir });
    assert.equal(imported.created, 1);
    const out = await freshDir("event-id-export");
    await exportContests({ sql: db.sql, outDir: out, catalog: [doc] });
    const exported = JSON.parse(await readFile(join(out, "event-id-demo.json"), "utf8"));
    assert.equal(exported.season[0].event_id, "ahc077");
  });
});
