#!/usr/bin/env node
/**
 * Auto-discover and run the unit/integration test suites.
 *
 * `scripts/**\/*.test.mjs` run as plain Node ESM; `src/**\/*.test.ts` run with
 * Node's type stripping. New test files are picked up automatically — a
 * hardcoded file list in package.json is how a test silently stops running
 * after a rename or a new module lands.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

function walk(dir, suffix, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, suffix, out);
    else if (entry.isFile() && entry.name.endsWith(suffix)) out.push(relative(ROOT, full));
  }
  return out;
}

const mjsTests = walk(join(ROOT, "scripts"), ".test.mjs").sort();
const tsTests = walk(join(ROOT, "src"), ".test.ts").sort();

const suites = [];
if (mjsTests.length > 0) {
  suites.push({
    label: `${mjsTests.length} scripts/**/*.test.mjs`,
    args: ["--test", ...mjsTests],
  });
}
if (tsTests.length > 0) {
  suites.push({
    label: `${tsTests.length} src/**/*.test.ts`,
    args: ["--experimental-strip-types", "--test", ...tsTests],
  });
}

if (suites.length === 0) {
  console.error("[test] no test files discovered");
  process.exit(1);
}

let failed = 0;
for (const suite of suites) {
  console.log(`\n[test] running ${suite.label}`);
  const result = spawnSync(process.execPath, suite.args, { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0) failed += 1;
  if (result.error) console.error(`[test] failed to launch: ${result.error.message}`);
}

console.log(
  `\n[test] discovered ${mjsTests.length} mjs + ${tsTests.length} ts test file(s); ` +
    `${failed === 0 ? "all suites passed" : `${failed} suite(s) failed`}`,
);
process.exit(failed === 0 ? 0 : 1);
