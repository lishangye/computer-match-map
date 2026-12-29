#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import process from "node:process";
import { defaultCacheDir } from "./lib/cache.mjs";
import { PatrolInputError, runPatrol, sanitizeInput, writeReportAtomic } from "./lib/patrol.mjs";
import { digestValue } from "./lib/util.mjs";

const USAGE = `Contest Atlas incremental patrol (read-only public sources, no credentials)

Usage:
  node scripts/patrol/cli.mjs validate --input <file>
  node scripts/patrol/cli.mjs plan     --input <file> [options]
  node scripts/patrol/cli.mjs run      --input <file> [options]

Commands:
  validate  Validate and sanitize input JSON without network or cache writes.
  plan      Offline schedule preview: due/skipped sources and cached pending items.
  run       Fetch due trusted sources (or local fixtures), classify changes, write report.

Common options:
  --input <file|->         Sanitized catalog JSON array, { contests: [...] }, or single contest.
  --cache-dir <dir>        Cache directory OUTSIDE any git worktree. Default: ${defaultCacheDir()}
  --now <ISO timestamp>    Deterministic clock for tests/backfills.
  --force                  Ignore freshness TTL and failure backoff (not 403/429 stops).
  --official               Also check https official_url pages (http:// sites are skipped and listed for manual review).
  --sources <ids>          Comma-separated source ids (trusted registry / official:<slug>).
  --max-sources <n>        Cap sources fetched in one run (priority: periodic/urgent first).
  --ttl-hours <n>          Freshness TTL for feeds; official pages use Shanghai-day tiers. Default 24.
  --max-items <n>          Rotating report window per observation source (full feed parsed). Default 10.
  --timeout-ms <n>         Per-request timeout. Default 15000.
  --max-bytes <n>          Per-response byte cap. Default 1048576.
  --concurrency <n>        Concurrent source fetches. Default 2.
  --fixture-dir <dir>      Offline fixed fixtures (<source-key>.body/.json), no network.
  --dry-run                Run/fetch/classify but do not write cache (report still emits).
  --out <file>             Write JSON report atomically (run/plan). Without it, print JSON.

Exit codes: 0 ok, 2 invalid input/usage, 3 cache locked, 4 output write failed.
`;

function parseArgs(argv) {
  const args = argv.slice();
  const command = args.shift();
  const options = {
    input: null,
    out: null,
    cacheDir: null,
    now: null,
    force: false,
    official: false,
    dryRun: false,
    planOnly: false,
    sources: null,
    maxSources: 8,
    ttlHours: 24,
    maxItems: 10,
    timeoutMs: 15000,
    maxBytes: 1024 * 1024,
    concurrency: 2,
    fixtureDir: null,
    help: false,
  };
  const numericFlags = new Map([
    ["--max-sources", "maxSources"],
    ["--ttl-hours", "ttlHours"],
    ["--max-items", "maxItems"],
    ["--timeout-ms", "timeoutMs"],
    ["--max-bytes", "maxBytes"],
    ["--concurrency", "concurrency"],
  ]);
  while (args.length > 0) {
    const raw = args.shift();
    if (raw === "--help" || raw === "-h") {
      options.help = true;
      continue;
    }
    if (raw === "--force") {
      options.force = true;
      continue;
    }
    if (raw === "--official") {
      options.official = true;
      continue;
    }
    if (raw === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    const eqIndex = raw.indexOf("=");
    const flag = eqIndex > 0 ? raw.slice(0, eqIndex) : raw;
    let value = eqIndex > 0 ? raw.slice(eqIndex + 1) : null;
    if (numericFlags.has(flag)) {
      if (value === null) {
        if (args.length === 0) throw new Error(`Missing value for ${flag}`);
        value = args.shift();
      }
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) throw new Error(`Invalid number for ${flag}: ${value}`);
      options[numericFlags.get(flag)] = parsed;
      continue;
    }
    if (["--input", "--out", "--cache-dir", "--now", "--sources", "--fixture-dir"].includes(flag)) {
      if (value === null) {
        if (args.length === 0) throw new Error(`Missing value for ${flag}`);
        value = args.shift();
      }
      if (flag === "--input") options.input = value;
      else if (flag === "--out") options.out = value;
      else if (flag === "--cache-dir") options.cacheDir = value;
      else if (flag === "--now") options.now = value;
      else if (flag === "--sources") {
        options.sources = value
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
      } else if (flag === "--fixture-dir") options.fixtureDir = value;
      continue;
    }
    throw new Error(`Unknown argument: ${raw}`);
  }
  return { command, options };
}

async function readInput(path) {
  if (!path) throw new Error("--input is required");
  let text;
  if (path === "-") {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    text = Buffer.concat(chunks).toString("utf8");
  } else {
    text = await readFile(path, "utf8");
  }
  if (text.length > 5 * 1024 * 1024) throw new Error("Input file exceeds 5 MiB limit");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new PatrolInputError(`Input is not valid JSON: ${error.message}`, [
      { field: "$", error: "invalid_json" },
    ]);
  }
}

async function emitReport(report, outPath) {
  if (outPath) {
    await writeReportAtomic(report, outPath);
    const summary = {
      out: outPath,
      dry_run: report.dry_run,
      summary: report.summary || null,
      error: report.error || null,
    };
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } else {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}`);
    process.exit(2);
  }
  const { command, options } = parsed;
  if (options.help || !command) {
    process.stdout.write(USAGE);
    process.exit(options.help ? 0 : 2);
  }
  if (!["validate", "plan", "run"].includes(command)) {
    process.stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
    process.exit(2);
  }
  try {
    if (command === "validate") {
      const raw = await readInput(options.input);
      const contests = sanitizeInput(raw);
      const result = {
        ok: true,
        contests: contests.length,
        input_digest: digestValue(contests),
        slugs: contests.map((contest) => contest.slug).sort(),
      };
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    const input = await readInput(options.input);
    const report = await runPatrol({
      input,
      cacheDir: options.cacheDir || defaultCacheDir(),
      now: options.now || undefined,
      force: options.force,
      official: options.official,
      dryRun: command === "plan" ? true : options.dryRun,
      planOnly: command === "plan",
      sources: options.sources,
      maxSources: options.maxSources,
      ttlHours: options.ttlHours,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
      concurrency: options.concurrency,
      maxItems: options.maxItems,
      fixtureDir: options.fixtureDir,
    });
    if (report.error === "cache_locked" || report.summary?.cache_locked) {
      await emitReport(report, options.out);
      process.exitCode = 3;
      return;
    }
    await emitReport(report, options.out);
  } catch (error) {
    if (error instanceof PatrolInputError) {
      process.stderr.write(
        `${JSON.stringify({ error: error.code, message: error.message, details: error.details }, null, 2)}\n`,
      );
      process.exitCode = 2;
      return;
    }
    if (error?.code === "cache_dir_inside_repo") {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 2;
      return;
    }
    if (error?.code === "EACCES" || error?.code === "EROFS" || error?.code === "ENOSPC") {
      process.stderr.write(`Output/cache write failed: ${error.message}\n`);
      process.exitCode = 4;
      return;
    }
    process.stderr.write(`Patrol failed: ${error?.message || String(error)}\n`);
    process.exitCode = 1;
  }
}

await main();
