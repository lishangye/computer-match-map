#!/usr/bin/env node
// @ts-check
/**
 * Deployment database preflight + post-migration check.
 *
 *   node deploy/db-preflight.mjs --package <release-dir> [--expect-migrated]
 *
 * Requires DATABASE_URL to be non-empty (an unset/blank value would make
 * scripts/migrate.mjs silently skip with exit 0, so it must fail before any
 * switch). Uses the package's own bundled pg dependency and never prints the
 * connection string.
 */
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function fail(message) {
  console.error(`[preflight] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { packageDir: null, migrationsDir: null, expectMigrated: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log("Usage: node deploy/db-preflight.mjs --package <release-dir> [--migrations <dir>] [--expect-migrated]");
      process.exit(0);
    } else if (arg === "--package") {
      opts.packageDir = resolve(argv[++i] ?? "");
    } else if (arg === "--migrations") {
      opts.migrationsDir = resolve(argv[++i] ?? "");
    } else if (arg === "--expect-migrated") {
      opts.expectMigrated = true;
    } else {
      fail(`Unknown option: ${arg}`);
    }
  }
  if (!opts.packageDir) fail("--package is required");
  opts.migrationsDir = opts.migrationsDir ?? join(opts.packageDir, "migrations");
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    fail("DATABASE_URL is empty/unset — refusing to release (migration would silently skip)");
  }

  let pg;
  try {
    const require = createRequire(join(opts.packageDir, "package.json"));
    pg = require("pg");
  } catch (err) {
    fail(`cannot load pg from package: ${err?.message || err}`);
  }

  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
  } catch (err) {
    try {
      await client.end();
    } catch {
      // ignore
    }
    fail(`database connection failed: ${err?.code || err?.name || "error"}`);
  }

  try {
    let applied = [];
    try {
      const rows = await client.query("SELECT name FROM _migrations");
      applied = rows.rows.map((row) => row.name);
    } catch (err) {
      if (err?.code !== "42P01") throw err; // undefined_table: fresh DB
    }

    let pending = null;
    if (opts.expectMigrated) {
      const { pendingMigrations } = await import(pathToFileURL(join(opts.packageDir, "scripts", "migration-plan.mjs")).href);
      let entries = [];
      try {
        entries = readdirSync(opts.migrationsDir);
      } catch {
        fail(`migrations directory missing: ${opts.migrationsDir}`);
      }
      pending = pendingMigrations(entries, applied);
      if (pending.length > 0) {
        fail(`migrations still pending after migrate: ${pending.map((m) => m.name).join(", ")}`);
      }
    }
    console.log(
      `[preflight] ok: connected; applied=${applied.length}` +
        (pending ? `; pending=${pending.length}` : ""),
    );
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch((err) => {
  fail(err?.message || String(err));
});
