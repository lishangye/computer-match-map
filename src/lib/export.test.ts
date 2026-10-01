import assert from "node:assert/strict";
import { test } from "node:test";
import { contests } from "../data/contests.ts";
import { catalogIcsEvents } from "./contest.ts";
import {
  EXPORT_SCHEMA_VERSION,
  buildSavedExport,
  buildSavedJson,
  exportFilename,
  importSavedJson,
  pickContests,
  savedIcsEvents,
} from "./export.ts";

const label = (phase: string) => phase;
const at = new Date("2026-10-01T08:00:00.000Z");

test("pickContests keeps catalog order and drops unknown slugs", () => {
  const picked = pickContests(["noip", "does-not-exist", "ccpc"], contests);
  assert.deepEqual(
    picked.map((c) => c.slug),
    // Catalog order, not the order the caller listed them in.
    contests.filter((c) => ["noip", "ccpc"].includes(c.slug)).map((c) => c.slug),
  );
  assert.equal(picked.some((c) => c.slug === "does-not-exist"), false);
});

test("a saved slug with no catalog entry does not abort the export", () => {
  const doc = buildSavedExport(["noip", "deleted-contest"], contests, "zh", at);
  assert.equal(doc.count, 1);
  assert.deepEqual(doc.slugs, ["noip"]);
});

test("the export carries enough to be useful offline", () => {
  const doc = buildSavedExport(["noip"], contests, "zh", at);
  assert.equal(doc.schemaVersion, EXPORT_SCHEMA_VERSION);
  assert.equal(doc.exportedAt, "2026-10-01T08:00:00.000Z");
  assert.equal(doc.lang, "zh");
  const entry = doc.contests[0]!;
  assert.equal(entry.slug, "noip");
  assert.ok(entry.name.zh.length > 0 && entry.name.en.length > 0);
  assert.ok(entry.season.length > 0);
  assert.ok(entry.season.every((phase) => /^\d{4}-\d{2}-\d{2}$/.test(phase.start)));
  assert.ok(entry.officialUrl.length > 0);
});

test("export -> import round-trips the saved list", () => {
  const saved = ["noip", "ccpc", "acm-icpc"];
  const json = buildSavedJson(saved, contests, "zh", at);
  const back = importSavedJson(json, contests);
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.unknown, []);
  assert.deepEqual(back.slugs.slice().sort(), pickContests(saved, contests).map((c) => c.slug).sort());
});

test("an empty saved list round-trips to empty", () => {
  const back = importSavedJson(buildSavedJson([], contests, "en", at), contests);
  assert.deepEqual(back.slugs, []);
  assert.deepEqual(back.errors, []);
});

test("import rejects slugs that are not in the catalog", () => {
  const json = JSON.stringify({
    schemaVersion: EXPORT_SCHEMA_VERSION,
    slugs: ["noip", "never-existed"],
  });
  const back = importSavedJson(json, contests);
  assert.deepEqual(back.slugs, ["noip"]);
  assert.deepEqual(back.unknown, ["never-existed"]);
  assert.deepEqual(back.errors, []);
});

test("import refuses slugs that would be dangerous in a route param", () => {
  const json = JSON.stringify({
    schemaVersion: EXPORT_SCHEMA_VERSION,
    slugs: ["../../admin", "noip", "UPPER CASE", "double--dash", "ok-slug", ""],
  });
  const back = importSavedJson(json, contests);
  // Only well-formed, catalog-known slugs survive.
  assert.ok(!back.slugs.includes("../../admin"));
  assert.ok(!back.slugs.includes("UPPER CASE"));
  assert.ok(!back.slugs.includes("double--dash"));
  assert.ok(!back.slugs.includes(""));
  assert.ok(back.errors.length >= 3, "malformed slugs must be reported, not silently dropped");
});

test("import de-duplicates", () => {
  const json = JSON.stringify({ schemaVersion: EXPORT_SCHEMA_VERSION, slugs: ["noip", "noip", "noip"] });
  assert.deepEqual(importSavedJson(json, contests).slugs, ["noip"]);
});

test("import falls back to contests[].slug when slugs is absent", () => {
  const json = JSON.stringify({
    schemaVersion: EXPORT_SCHEMA_VERSION,
    contests: [{ slug: "noip" }, { slug: "ccpc" }],
  });
  assert.deepEqual(importSavedJson(json, contests).slugs, ["noip", "ccpc"]);
});

test("import rejects a bad schema version instead of guessing", () => {
  const json = JSON.stringify({ schemaVersion: 999, slugs: ["noip"] });
  const back = importSavedJson(json, contests);
  assert.deepEqual(back.slugs, []);
  assert.match(back.errors[0]!, /schemaVersion/);
});

test("import survives garbage input", () => {
  assert.equal(importSavedJson("not json", contests).slugs.length, 0);
  assert.equal(importSavedJson("null", contests).slugs.length, 0);
  assert.equal(importSavedJson("[]", contests).slugs.length, 0);
  assert.equal(importSavedJson("42", contests).slugs.length, 0);
  assert.equal(importSavedJson('{"schemaVersion":1,"slugs":"nope"}', contests).slugs.length, 0);
});

test("saved ICS matches what the catalog feed emits for the same contests", () => {
  const saved = ["noip", "ccpc"];
  const mine = savedIcsEvents(saved, contests, "zh", label as never);
  const theirs = catalogIcsEvents(pickContests(saved, contests), "zh", label as never);
  assert.deepEqual(mine, theirs);
  assert.ok(mine.length > 0);
});

test("export filename sorts chronologically and carries the language", () => {
  assert.equal(exportFilename("json", "zh", at), "contest-atlas-saved-zh-2026-10-01.json");
  assert.equal(exportFilename("ics", "en", at), "contest-atlas-saved-en-2026-10-01.ics");
});

test("the JSON is newline-terminated so it diffs cleanly in a repo", () => {
  assert.ok(buildSavedJson(["noip"], contests, "zh", at).endsWith("}\n"));
});
