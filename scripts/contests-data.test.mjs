import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { test } from "node:test";
import { DEFAULT_DATA_DIR, readContestFiles } from "./sync-contests.mjs";

test("data/contests holds all 43 exported contests and every file validates", async () => {
  const names = (await readdir(DEFAULT_DATA_DIR)).filter((name) => name.endsWith(".json")).sort();
  assert.equal(names.length, 43, `expected 43 contest JSON files, found ${names.length}`);

  const docs = await readContestFiles(DEFAULT_DATA_DIR);
  assert.equal(docs.length, 43);
  const slugs = new Set(docs.map((doc) => doc.slug));
  assert.equal(slugs.size, 43, "duplicate slug in data/contests");

  const byCategory = {};
  for (const doc of docs) {
    byCategory[doc.category] = (byCategory[doc.category] ?? 0) + 1;
    assert.equal(doc.slug, doc.id, `${doc.slug}: expected filename slug to match id`);
    assert.ok(doc.name_zh.trim() && doc.name_en.trim(), `${doc.slug}: missing bilingual name`);
    assert.ok(/^https?:\/\//.test(doc.official_url), `${doc.slug}: bad official_url`);
  }
  assert.equal(byCategory.ai, 18, `expected 18 ai contests, saw ${byCategory.ai}`);
});
