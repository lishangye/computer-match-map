#!/usr/bin/env node
// @ts-check
/**
 * Local/scratch Postgres backup + restore verification helper.
 *
 *   SOURCE_DATABASE_URL=... SCRATCH_DATABASE_URL=... \
 *     node deploy/pg-backup-verify.mjs --package <release-dir> --backup-file <new.sql.gz>
 *
 * - refuses a missing/blank URL and refuses when source and scratch resolve to
 *   the same database (never restore over the live source)
 * - requires the scratch database to contain no public tables (empty scratch)
 * - takes a compressed plain-SQL dump with mode 600 via pg_dump
 * - restores into scratch with psql -v ON_ERROR_STOP=1
 * - compares public table sets, column definitions and row counts, plus
 *   _migrations rows when present
 * - never prints connection strings or row contents; counts only
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

function fail(message) {
  console.error(`[backup-verify] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { packageDir: null, backupFile: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log("Usage: SOURCE_DATABASE_URL=... SCRATCH_DATABASE_URL=... node deploy/pg-backup-verify.mjs --package <release-dir> --backup-file <new.sql.gz>");
      process.exit(0);
    } else if (arg === "--package") opts.packageDir = resolve(argv[++i] ?? "");
    else if (arg === "--backup-file") opts.backupFile = resolve(argv[++i] ?? "");
    else fail(`Unknown option: ${arg}`);
  }
  if (!opts.packageDir) fail("--package is required");
  if (!opts.backupFile) fail("--backup-file is required");
  return opts;
}

function libpqEnv(databaseUrl) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    fail("database URL is not a valid URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    fail("database URL must use postgres:// or postgresql://");
  }
  const env = { ...process.env, PGAPPNAME: "atlas-backup-verify", LC_ALL: "C" };
  delete env.PGHOST;
  delete env.PGPORT;
  delete env.PGUSER;
  delete env.PGPASSWORD;
  delete env.PGDATABASE;
  delete env.PGSERVICE;
  delete env.PGSERVICEFILE;
  if (url.hostname) env.PGHOST = decodeURIComponent(url.hostname.replace(/^\[|\]$/g, ""));
  if (url.port) env.PGPORT = url.port;
  if (url.username) env.PGUSER = decodeURIComponent(url.username);
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) fail("database URL has no database name");
  env.PGDATABASE = database;
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  return env;
}

function pgBin(name) {
  const dir = process.env.PG_BIN;
  if (dir) return join(dir, name);
  return name;
}

function runOrFail(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: null,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) fail(`cannot run ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    const err = result.stderr ? result.stderr.toString("utf8").trim() : "";
    fail(`${command} failed (exit ${result.status}): ${err}`);
  }
  return result.stdout;
}

async function connect(pg, databaseUrl) {
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return client;
  } catch (err) {
    await client.end().catch(() => undefined);
    fail(`database connection failed: ${err?.code || err?.name || "error"}`);
  }
}

async function tableList(client) {
  const result = await client.query(
    `select table_name
       from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'
      order by table_name`,
  );
  return result.rows.map((row) => row.table_name);
}

async function columnMap(client) {
  const result = await client.query(
    `select table_name, column_name, data_type, is_nullable, ordinal_position
       from information_schema.columns
      where table_schema = 'public'
      order by table_name, ordinal_position`,
  );
  const map = new Map();
  for (const row of result.rows) {
    const key = `${row.column_name}|${row.data_type}|${row.is_nullable}|${row.ordinal_position}`;
    const list = map.get(row.table_name) ?? [];
    list.push(key);
    map.set(row.table_name, list);
  }
  return map;
}

function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}

async function snapshot(client, tables) {
  const counts = new Map();
  let totalRows = 0;
  for (const table of tables) {
    const result = await client.query(`select count(*)::text as n from public.${quoteIdent(table)}`);
    const n = Number(result.rows[0]?.n ?? "0");
    counts.set(table, n);
    totalRows += n;
  }
  return { counts, totalRows };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const sourceUrl = process.env.SOURCE_DATABASE_URL?.trim();
  const scratchUrl = process.env.SCRATCH_DATABASE_URL?.trim();
  if (!sourceUrl) fail("SOURCE_DATABASE_URL is empty/unset");
  if (!scratchUrl) fail("SCRATCH_DATABASE_URL is empty/unset");
  if (existsSync(opts.backupFile)) fail(`backup file already exists (refusing to overwrite): ${opts.backupFile}`);

  let pg;
  try {
    const require = createRequire(join(opts.packageDir, "package.json"));
    pg = require("pg");
  } catch (err) {
    fail(`cannot load pg from package: ${err?.message || err}`);
  }

  const source = await connect(pg, sourceUrl);
  let scratch;
  try {
    const sourceInfo = (await source.query("select current_database() as db, inet_server_addr()::text as addr, inet_server_port() as port")).rows[0];
    scratch = await connect(pg, scratchUrl);
    const scratchInfo = (await scratch.query("select current_database() as db, inet_server_addr()::text as addr, inet_server_port() as port")).rows[0];
    if (
      sourceInfo?.db === scratchInfo?.db &&
      sourceInfo?.addr === scratchInfo?.addr &&
      sourceInfo?.port === scratchInfo?.port
    ) {
      fail("scratch database resolves to the same database as source; refusing to restore over source");
    }
    const existingTables = await tableList(scratch);
    if (existingTables.length > 0) {
      fail("scratch database is not empty; use a fresh empty database for restore verification");
    }

    const sourceEnv = libpqEnv(sourceUrl);
    const scratchEnv = libpqEnv(scratchUrl);

    runOrFail(pgBin("pg_dump"), ["--version"]);
    runOrFail(pgBin("psql"), ["--version"]);

    const dump = runOrFail(
      pgBin("pg_dump"),
      ["--no-owner", "--no-privileges", "--format=plain", "--encoding=UTF8"],
      { env: sourceEnv },
    );
    if (!dump || dump.length === 0) fail("pg_dump produced an empty dump");
    const compressed = gzipSync(dump, { level: 9 });
    writeFileSync(opts.backupFile, compressed, { flag: "wx", mode: 0o600 });
    chmodSync(opts.backupFile, 0o600);
    const backupStat = statSync(opts.backupFile);
    if ((backupStat.mode & 0o777) !== 0o600) fail("backup file mode is not 600");
    if (backupStat.size === 0) fail("backup file is empty");

    const restoredSql = gunzipSync(readFileSync(opts.backupFile));
    runOrFail(pgBin("psql"), ["-v", "ON_ERROR_STOP=1", "-X", "--quiet", "--no-psqlrc"], {
      input: restoredSql,
      env: scratchEnv,
    });

    const sourceTables = await tableList(source);
    const scratchTables = await tableList(scratch);
    if (JSON.stringify(sourceTables) !== JSON.stringify(scratchTables)) {
      fail(`restored table set differs: source=${sourceTables.length} scratch=${scratchTables.length}`);
    }
    const sourceColumns = await columnMap(source);
    const scratchColumns = await columnMap(scratch);
    for (const table of sourceTables) {
      if (JSON.stringify(sourceColumns.get(table) ?? []) !== JSON.stringify(scratchColumns.get(table) ?? [])) {
        fail(`restored column definitions differ for table ${table}`);
      }
    }
    const sourceRows = await snapshot(source, sourceTables);
    const scratchRows = await snapshot(scratch, scratchTables);
    for (const table of sourceTables) {
      if (sourceRows.counts.get(table) !== scratchRows.counts.get(table)) {
        fail(`restored row count differs for table ${table}: ${sourceRows.counts.get(table)} != ${scratchRows.counts.get(table)}`);
      }
    }
    if (sourceTables.includes("_migrations")) {
      const a = (await source.query("select name from _migrations order by name")).rows.map((r) => r.name);
      const b = (await scratch.query("select name from _migrations order by name")).rows.map((r) => r.name);
      if (JSON.stringify(a) !== JSON.stringify(b)) fail("restored _migrations rows differ from source");
    }
    console.log(
      `[backup-verify] OK: backup=${backupStat.size} bytes mode=600 tables=${sourceTables.length} ` +
        `rows=${sourceRows.totalRows} restored_rows=${scratchRows.totalRows}`,
    );
  } finally {
    await source.end().catch(() => undefined);
    if (scratch) await scratch.end().catch(() => undefined);
  }
}

main().catch((err) => {
  fail(err?.message || String(err));
});
