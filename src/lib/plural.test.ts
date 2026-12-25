import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { resultsCount } from "./plural.ts";

test("English uses the singular only for exactly one contest", () => {
  assert.equal(resultsCount(0, "en", "contests"), "0 contests");
  assert.equal(resultsCount(1, "en", "contests"), "1 contest");
  assert.equal(resultsCount(2, "en", "contests"), "2 contests");
  assert.equal(resultsCount(43, "en", "contests"), "43 contests");
});

test("Chinese keeps its measure word unchanged for every count", () => {
  assert.equal(resultsCount(1, "zh", "场"), "1 场");
  assert.equal(resultsCount(2, "zh", "场"), "2 场");
});

test("the contest list and archive use the plural-aware count helper", () => {
  for (const file of ["../routes/contest/index.tsx", "../routes/archive.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /resultsCount\(/, `${file} does not use resultsCount`);
    assert.doesNotMatch(source, /\}\s*\{t\.results\}/, `${file} still renders a bare count noun`);
  }
});
