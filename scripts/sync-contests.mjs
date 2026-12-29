#!/usr/bin/env node
/**
 * Declarative contest data sync between the database (`contests` table) and
 * `data/contests/<slug>.json`.
 *
 *   node scripts/sync-contests.mjs export [--out data/contests] [--dry-run]
 *   node scripts/sync-contests.mjs import [--dir data/contests] [--dry-run]
 *
 * Export writes one deterministic JSON document per contest (the public contest
 * document only — never favorites, notes, or other per-user rows) so a data
 * change can be reviewed as a normal pull request. Import validates every file
 * first, then upserts idempotently. On an existing row it deliberately leaves
 * `hidden`, `note_zh`, `note_en`, `verified_at` and `verified_by` untouched: an
 * operator's local moderation/verification state is not something a data file
 * should erase.
 *
 * Database backend matches the app: `pg` when `DATABASE_URL` is set, otherwise
 * the embedded PGLite fallback with `migrations/*.sql` applied.
 */
import { readFileSync, readdirSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { contests as seedContests } from "../src/data/contests.ts";
import { normalizePrizeUsd } from "../src/lib/prize.ts";
import {
  AUDIENCES,
  CATEGORIES,
  PHASE_KEYS,
  TEAM_FORMATS,
  VENUE_FORMATS,
} from "../src/data/enums.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_DATA_DIR = join(ROOT, "data", "contests");
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CATEGORY_SET = new Set(CATEGORIES);
const AUDIENCE_SET = new Set(AUDIENCES);
const TEAM_SET = new Set(TEAM_FORMATS);
const VENUE_SET = new Set(VENUE_FORMATS);
const PHASE_SET = new Set(PHASE_KEYS);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const HTTP_RE = /^https?:\/\//i;
function isValidEventId(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

const OID_INT8 = 20;
const OID_DATE = 1082;
const OID_INTERVAL = 1186;

function toSql(run) {
  const sql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run(text, values);
  };
  sql.query = (text, params = []) => run(text, params);
  return sql;
}

/** Database handle: `pg` when DATABASE_URL is set, in-memory PGLite otherwise. */
export async function openSql(env = process.env) {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (databaseUrl) {
    const { Pool, types } = await import("pg");
    types.setTypeParser(OID_INT8, Number);
    types.setTypeParser(OID_DATE, (value) => value);
    types.setTypeParser(OID_INTERVAL, (value) => value);
    const pool = new Pool({ connectionString: databaseUrl, max: 1 });
    return {
      sql: toSql(async (text, params) => (await pool.query(text, params)).rows),
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite({
    ...(env.ATLAS_PGLITE_DIR ? { dataDir: env.ATLAS_PGLITE_DIR } : {}),
    parsers: {
      [OID_INT8]: Number,
      [OID_DATE]: (value) => value,
      [OID_INTERVAL]: (value) => value,
    },
  });
  await pg.waitReady;
  const migrationsDir = join(ROOT, "migrations");
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of files) {
    await pg.exec(readFileSync(join(migrationsDir, name), "utf8"));
  }
  return {
    sql: toSql(async (text, params) => (await pg.query(text, params)).rows),
    close: () => pg.close(),
  };
}

export class SyncError extends Error {
  constructor(message, errors = []) {
    super(message);
    this.name = "SyncError";
    this.errors = errors;
  }
}

export function parseArgs(argv) {
  const args = { command: "", dir: "", out: "", dryRun: false, help: false };
  const rest = [...argv];
  const first = rest[0];
  if (first && !first.startsWith("-")) {
    args.command = first;
    rest.shift();
  }
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg === "--dir") {
      const value = rest[i + 1];
      if (!value || value.startsWith("-")) throw new SyncError("--dir requires a path");
      args.dir = value;
      i += 1;
    } else if (arg.startsWith("--dir=")) args.dir = arg.slice("--dir=".length);
    else if (arg === "--out") {
      const value = rest[i + 1];
      if (!value || value.startsWith("-")) throw new SyncError("--out requires a path");
      args.out = value;
      i += 1;
    } else if (arg.startsWith("--out=")) args.out = arg.slice("--out=".length);
    else throw new SyncError(`Unknown option: ${arg}`);
  }
  return args;
}

function asObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      /* fall through */
    }
  }
  return {};
}

function text(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function strList(value, max = 40) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, max);
}

function isValidDate(value) {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function optionalString(raw, key, max) {
  if (raw[key] === undefined || raw[key] === null) return "";
  if (typeof raw[key] !== "string") throw new Error(`${key} must be a string`);
  const value = raw[key].trim();
  if (value.length > max) throw new Error(`${key} must be at most ${max} characters`);
  return value;
}

function requiredString(raw, key, max) {
  const value = optionalString(raw, key, max);
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function validateExtraLinks(raw) {
  if (raw.extra_links === undefined) return [];
  if (!Array.isArray(raw.extra_links)) throw new Error("extra_links must be an array");
  return raw.extra_links.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`extra_links[${index}] must be an object`);
    }
    const href = text(entry.href);
    if (!HTTP_RE.test(href)) throw new Error(`extra_links[${index}].href must be an http(s) URL`);
    return {
      label_zh: text(entry.label_zh).slice(0, 80),
      label_en: text(entry.label_en).slice(0, 80),
      href: href.slice(0, 500),
    };
  });
}

function validateSeason(raw) {
  if (raw.season === undefined) return [];
  if (!Array.isArray(raw.season)) throw new Error("season must be an array");
  return raw.season.map((phase, index) => {
    if (!phase || typeof phase !== "object" || Array.isArray(phase)) {
      throw new Error(`season[${index}] must be an object`);
    }
    if (!PHASE_SET.has(phase.phase)) {
      throw new Error(`season[${index}].phase is invalid: ${JSON.stringify(phase.phase)}`);
    }
    const start = text(phase.start);
    const end = text(phase.end);
    if (!isValidDate(start)) throw new Error(`season[${index}].start must be a real YYYY-MM-DD date`);
    if (!isValidDate(end)) throw new Error(`season[${index}].end must be a real YYYY-MM-DD date`);
    if (end < start) throw new Error(`season[${index}].end must not be before start`);
    const year =
      typeof phase.year === "number" && Number.isInteger(phase.year) ? phase.year : Number(start.slice(0, 4));
    if (!Number.isInteger(year) || year < 1900 || year > 3000) {
      throw new Error(`season[${index}].year is invalid`);
    }
    const out = {
      year,
      phase: phase.phase,
      start,
      end,
      note_zh: text(phase.note_zh).slice(0, 1000),
      note_en: text(phase.note_en).slice(0, 1000),
    };
    for (const key of ["start_time", "end_time"]) {
      if (phase[key] === undefined || phase[key] === null || phase[key] === "") continue;
      const value = text(phase[key]);
      if (!TIME_RE.test(value)) throw new Error(`season[${index}].${key} must be HH:mm`);
      out[key] = value;
    }
    if (phase.event_id !== undefined && phase.event_id !== null && text(phase.event_id)) {
      const value = text(phase.event_id);
      if (!isValidEventId(value)) {
        throw new Error(`season[${index}].event_id must be 1-200 printable characters`);
      }
      out.event_id = value;
    }
    return out;
  });
}

/**
 * Validate one imported document and return a canonical, fixed-key-order copy.
 * Throws with a human-readable reason; callers collect errors across files.
 */
export function validateContestDocument(raw, expectedSlug) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("document must be a JSON object");
  }
  const slug = text(raw.slug);
  if (!SLUG_RE.test(slug)) throw new Error(`invalid slug: ${JSON.stringify(raw.slug)}`);
  if (expectedSlug && slug !== expectedSlug) {
    throw new Error(`slug "${slug}" does not match filename "${expectedSlug}.json"`);
  }
  const idRaw = text(raw.id) || slug;
  if (!SLUG_RE.test(idRaw) || idRaw.length > 64) {
    throw new Error(`invalid id: ${JSON.stringify(raw.id)}`);
  }
  const name_zh = requiredString(raw, "name_zh", 200);
  const name_en = requiredString(raw, "name_en", 200);
  if (!CATEGORY_SET.has(raw.category)) {
    throw new Error(`invalid category: ${JSON.stringify(raw.category)}`);
  }
  if (!AUDIENCE_SET.has(raw.audience)) {
    throw new Error(`invalid audience: ${JSON.stringify(raw.audience)}`);
  }
  const formatRaw = raw.format === undefined ? {} : raw.format;
  if (!formatRaw || typeof formatRaw !== "object" || Array.isArray(formatRaw)) {
    throw new Error("format must be an object");
  }
  const team = formatRaw.team === undefined ? "individual" : formatRaw.team;
  const venue = formatRaw.venue === undefined ? "online" : formatRaw.venue;
  if (!TEAM_SET.has(team)) throw new Error(`invalid format.team: ${JSON.stringify(team)}`);
  if (!VENUE_SET.has(venue)) throw new Error(`invalid format.venue: ${JSON.stringify(venue)}`);
  const official_url = text(raw.official_url);
  if (!HTTP_RE.test(official_url)) throw new Error("official_url must be an http(s) URL");
  if (official_url.length > 500) throw new Error("official_url must be at most 500 characters");

  let popularity = 50;
  if (raw.popularity !== undefined) {
    if (typeof raw.popularity !== "number" || !Number.isFinite(raw.popularity)) {
      throw new Error("popularity must be a number");
    }
    popularity = Math.max(0, Math.min(100, Math.round(raw.popularity)));
  }
  for (const key of ["periodic", "featured"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "boolean") {
      throw new Error(`${key} must be a boolean`);
    }
  }
  let prize_usd;
  if (raw.prize_usd !== undefined && raw.prize_usd !== null) {
    prize_usd = normalizePrizeUsd(raw.prize_usd);
    if (prize_usd === undefined) throw new Error("prize_usd must be a positive number");
  }
  for (const key of ["tags", "sites_zh", "sites_en"]) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) throw new Error(`${key} must be an array`);
  }

  const season = validateSeason(raw).sort(
    (a, b) => a.start.localeCompare(b.start) || a.phase.localeCompare(b.phase) || a.end.localeCompare(b.end),
  );

  return {
    id: idRaw,
    slug,
    name_zh,
    name_en,
    short_zh: optionalString(raw, "short_zh", 80) || name_zh.slice(0, 80),
    short_en: optionalString(raw, "short_en", 80) || name_en.slice(0, 80),
    category: raw.category,
    audience: raw.audience,
    format: { team, venue },
    organizer_zh: optionalString(raw, "organizer_zh", 200),
    organizer_en: optionalString(raw, "organizer_en", 200),
    summary_zh: optionalString(raw, "summary_zh", 4000),
    summary_en: optionalString(raw, "summary_en", 4000),
    rules_zh: optionalString(raw, "rules_zh", 4000),
    rules_en: optionalString(raw, "rules_en", 4000),
    focus_zh: optionalString(raw, "focus_zh", 2000),
    focus_en: optionalString(raw, "focus_en", 2000),
    awards_zh: optionalString(raw, "awards_zh", 2000),
    awards_en: optionalString(raw, "awards_en", 2000),
    weight_zh: optionalString(raw, "weight_zh", 2000),
    weight_en: optionalString(raw, "weight_en", 2000),
    official_url,
    extra_links: validateExtraLinks(raw),
    sites_zh: strList(raw.sites_zh),
    sites_en: strList(raw.sites_en),
    season,
    periodic: raw.periodic === true,
    featured: raw.featured === true,
    popularity,
    ...(prize_usd !== undefined ? { prize_usd } : {}),
    tags: [...new Set(strList(raw.tags))].sort((a, b) => a.localeCompare(b)),
  };
}

/**
 * Lenient canonicalization used when exporting rows that were written through
 * older paths / admin edits. Missing optional fields fall back to safe defaults
 * rather than refusing to export the row.
 */
export function canonicalizeContest(raw, fallbackSlug = "") {
  const o = asObject(raw);
  const slugRaw = text(o.slug) || fallbackSlug;
  if (!SLUG_RE.test(slugRaw)) throw new Error(`Cannot export invalid slug: ${JSON.stringify(slugRaw)}`);
  const category = CATEGORY_SET.has(o.category) ? o.category : "online";
  const audience = AUDIENCE_SET.has(o.audience) ? o.audience : "open";
  const formatRaw = asObject(o.format);
  const team = TEAM_SET.has(formatRaw.team) ? formatRaw.team : "individual";
  const venue = VENUE_SET.has(formatRaw.venue) ? formatRaw.venue : "online";
  const name_zh = text(o.name_zh);
  const name_en = text(o.name_en);
  const season = Array.isArray(o.season)
    ? o.season
        .filter((phase) => phase && typeof phase === "object")
        .map((phase) => {
          const start = text(phase.start);
          const end = text(phase.end) || start;
          const out = {
            year:
              typeof phase.year === "number" && Number.isInteger(phase.year)
                ? phase.year
                : Number(start.slice(0, 4)) || 0,
            phase: PHASE_SET.has(phase.phase) ? phase.phase : "contest",
            start,
            end,
            note_zh: text(phase.note_zh),
            note_en: text(phase.note_en),
          };
          if (TIME_RE.test(text(phase.start_time))) out.start_time = text(phase.start_time);
          if (TIME_RE.test(text(phase.end_time))) out.end_time = text(phase.end_time);
          const eventId = text(phase.event_id);
          if (isValidEventId(eventId)) out.event_id = eventId;
          return out;
        })
        .filter((phase) => isValidDate(phase.start) && isValidDate(phase.end) && phase.end >= phase.start)
        .sort(
          (a, b) =>
            a.start.localeCompare(b.start) ||
            a.phase.localeCompare(b.phase) ||
            a.end.localeCompare(b.end),
        )
    : [];
  const extra_links = Array.isArray(o.extra_links)
    ? o.extra_links
        .filter((entry) => entry && typeof entry === "object" && HTTP_RE.test(text(entry.href)))
        .map((entry) => ({
          label_zh: text(entry.label_zh),
          label_en: text(entry.label_en),
          href: text(entry.href),
        }))
    : [];
  const idRaw = text(o.id) || slugRaw;
  const popularityRaw =
    typeof o.popularity === "number" && Number.isFinite(o.popularity) ? o.popularity : 50;
  const prize_usd = normalizePrizeUsd(o.prize_usd);

  return {
    id: SLUG_RE.test(idRaw) && idRaw.length <= 64 ? idRaw : slugRaw,
    slug: slugRaw,
    name_zh,
    name_en,
    short_zh: text(o.short_zh) || name_zh,
    short_en: text(o.short_en) || name_en,
    category,
    audience,
    format: { team, venue },
    organizer_zh: text(o.organizer_zh),
    organizer_en: text(o.organizer_en),
    summary_zh: text(o.summary_zh),
    summary_en: text(o.summary_en),
    rules_zh: text(o.rules_zh),
    rules_en: text(o.rules_en),
    focus_zh: text(o.focus_zh),
    focus_en: text(o.focus_en),
    awards_zh: text(o.awards_zh),
    awards_en: text(o.awards_en),
    weight_zh: text(o.weight_zh),
    weight_en: text(o.weight_en),
    official_url: text(o.official_url),
    extra_links,
    sites_zh: strList(o.sites_zh),
    sites_en: strList(o.sites_en),
    season,
    periodic: o.periodic === true,
    featured: o.featured === true,
    popularity: Math.max(0, Math.min(100, Math.round(popularityRaw))),
    ...(prize_usd !== undefined ? { prize_usd } : {}),
    tags: [...new Set(strList(o.tags))].sort((a, b) => a.localeCompare(b)),
  };
}

function rowToDocument(row) {
  const payload = asObject(row.payload);
  const merged = {
    ...payload,
    id: row.id || payload.id,
    slug: row.slug || payload.slug,
    category: CATEGORY_SET.has(row.category) ? row.category : payload.category,
    audience: AUDIENCE_SET.has(row.audience) ? row.audience : payload.audience,
    featured: row.featured === undefined ? payload.featured : Boolean(row.featured),
    popularity: row.popularity === undefined ? payload.popularity : Number(row.popularity),
    periodic: row.periodic === undefined ? payload.periodic : Boolean(row.periodic),
  };
  return canonicalizeContest(merged, row.slug);
}

function stableStringify(doc) {
  return JSON.stringify(doc, null, 2);
}

async function loadContestRows(sql) {
  return sql`
    select id, slug, category, audience, featured, popularity, periodic, payload
    from contests
    order by slug asc
  `;
}

/**
 * Export every contest row to `<outDir>/<slug>.json` in deterministic order.
 * Falls back to the seed catalog when the DB has no rows yet (same behavior as
 * the app's first-boot seed). User favorites/notes live in other tables and are
 * never read here.
 */
export async function exportContests({
  sql,
  outDir = DEFAULT_DATA_DIR,
  dryRun = false,
  catalog,
  log = () => undefined,
}) {
  let docs;
  if (catalog) {
    docs = catalog.map((contest) => canonicalizeContest(contest, contest.slug));
  } else {
    if (!sql) throw new SyncError("exportContests requires sql or catalog");
    const rows = await loadContestRows(sql);
    docs =
      rows.length > 0
        ? rows.map(rowToDocument)
        : seedContests.map((contest) => canonicalizeContest(contest, contest.slug));
  }
  docs.sort((a, b) => a.slug.localeCompare(b.slug));
  const seen = new Set();
  for (const doc of docs) {
    if (seen.has(doc.slug)) throw new SyncError(`Duplicate slug in export: ${doc.slug}`);
    seen.add(doc.slug);
  }

  if (!dryRun) await mkdir(outDir, { recursive: true });
  for (const doc of docs) {
    const file = join(outDir, `${doc.slug}.json`);
    const body = `${stableStringify(doc)}\n`;
    if (dryRun) {
      log(`[dry-run] would write ${file}`);
    } else {
      await writeFile(file, body, "utf8");
    }
  }

  // Remove stale JSON files so the directory mirrors the catalog exactly.
  const existing = await readdir(outDir).catch(() => []);
  const removed = [];
  for (const name of existing.filter((entry) => entry.endsWith(".json")).sort()) {
    const slug = name.slice(0, -".json".length);
    if (seen.has(slug)) continue;
    const file = join(outDir, name);
    if (dryRun) {
      log(`[dry-run] would remove stale ${file}`);
    } else {
      await rm(file, { force: true });
    }
    removed.push(name);
  }
  log(
    `${dryRun ? "[dry-run] " : ""}exported ${docs.length} contest(s) to ${outDir}` +
      (removed.length ? `, removed ${removed.length} stale file(s)` : ""),
  );
  return { exported: docs.length, files: docs.map((doc) => `${doc.slug}.json`), removed, dryRun };
}

/** Read and validate every `*.json` under `dir`. Throws SyncError listing all bad files. */
export async function readContestFiles(dir = DEFAULT_DATA_DIR) {
  let names;
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      throw new SyncError(`Contest data directory not found: ${dir}`);
    }
    throw err;
  }
  const docs = [];
  const errors = [];
  for (const name of names) {
    const expectedSlug = name.slice(0, -".json".length);
    if (!SLUG_RE.test(expectedSlug)) {
      errors.push(`${name}: invalid slug filename (expected a-z0-9 and hyphens)`);
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(await readFile(join(dir, name), "utf8"));
    } catch (err) {
      errors.push(`${name}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }
    try {
      docs.push(validateContestDocument(parsed, expectedSlug));
    } catch (err) {
      errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (errors.length > 0) {
    throw new SyncError(`Invalid contest data (${errors.length} file(s))`, errors);
  }
  return docs;
}

function sameDocument(existingPayload, existingColumns, doc) {
  // Existing rows keep their primary key; compare every editable field other
  // than `id` so a custom legacy id does not make every import look "changed".
  const canonicalExisting = {
    ...canonicalizeContest(
      {
        ...asObject(existingPayload),
        slug: existingColumns.slug,
        category: existingColumns.category,
        audience: existingColumns.audience,
        featured: existingColumns.featured,
        popularity: existingColumns.popularity,
        periodic: existingColumns.periodic,
      },
      existingColumns.slug,
    ),
    id: doc.id,
  };
  return (
    canonicalExisting.category === doc.category &&
    canonicalExisting.audience === doc.audience &&
    canonicalExisting.featured === doc.featured &&
    canonicalExisting.popularity === doc.popularity &&
    canonicalExisting.periodic === doc.periodic &&
    stableStringify(canonicalExisting) === stableStringify(doc)
  );
}

/**
 * Validate and idempotently upsert every JSON file in `dir` into `contests`.
 * Existing rows keep `hidden`, `note_zh`, `note_en`, `verified_at`, `verified_by`
 * and every user-owned table (`favorites`, `contest_notes`) untouched.
 */
export async function importContests({
  sql,
  dir = DEFAULT_DATA_DIR,
  dryRun = false,
  log = () => undefined,
}) {
  if (!sql) throw new SyncError("importContests requires sql");
  const docs = await readContestFiles(dir);
  if (docs.length === 0) {
    log(`${dryRun ? "[dry-run] " : ""}no contest JSON files in ${dir}`);
    return { files: 0, created: 0, updated: 0, unchanged: 0, dryRun };
  }

  const existingRows = await sql`
    select id, slug, category, audience, featured, popularity, periodic, payload
    from contests
  `;
  const bySlug = new Map(existingRows.map((row) => [row.slug, row]));
  const byId = new Map(existingRows.map((row) => [row.id, row]));
  const plannedSlugs = new Set(bySlug.keys());
  const plannedIds = new Map(byId);

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  const actions = [];

  // Preflight every document against existing rows and planned inserts before
  // any DB write so collisions never leave a partially imported state.
  for (const doc of docs) {
    const existing = bySlug.get(doc.slug);
    if (existing) {
      if (sameDocument(existing.payload, existing, doc)) {
        unchanged += 1;
        actions.push({ kind: "unchanged", doc });
      } else {
        updated += 1;
        actions.push({ kind: "updated", doc });
      }
      continue;
    }

    const idClash = plannedIds.get(doc.id);
    if (idClash && idClash.slug !== doc.slug) {
      throw new SyncError(
        `Contest ${doc.slug} uses id "${doc.id}" already owned by ${idClash.slug}`,
      );
    }
    if (plannedSlugs.has(doc.slug)) {
      throw new SyncError(`Duplicate slug in import: ${doc.slug}`);
    }
    created += 1;
    plannedSlugs.add(doc.slug);
    plannedIds.set(doc.id, doc);
    actions.push({ kind: "created", doc });
  }

  for (const { kind, doc } of actions) {
    if (kind === "unchanged") continue;
    if (kind === "updated") {
      if (dryRun) {
        log(`[dry-run] would update ${doc.slug}`);
        continue;
      }
      // Deliberately does NOT touch hidden / note_zh / note_en / verified_at /
      // verified_by: those are operational state, not data-file content.
      await sql`
        update contests
        set category = ${doc.category},
            audience = ${doc.audience},
            featured = ${doc.featured},
            popularity = ${doc.popularity},
            periodic = ${doc.periodic},
            payload = ${JSON.stringify(doc)}::jsonb,
            updated_at = now(),
            updated_by = ${"sync"}
        where slug = ${doc.slug}
      `;
      continue;
    }
    if (dryRun) {
      log(`[dry-run] would create ${doc.slug}`);
      continue;
    }
    await sql`
      insert into contests (
        id, slug, category, audience, featured, popularity, periodic,
        hidden, note_zh, note_en, payload, updated_by
      )
      values (
        ${doc.id}, ${doc.slug}, ${doc.category}, ${doc.audience},
        ${doc.featured}, ${doc.popularity}, ${doc.periodic},
        ${false}, ${""}, ${""}, ${JSON.stringify(doc)}::jsonb, ${"sync"}
      )
    `;
    bySlug.set(doc.slug, { ...doc });
    byId.set(doc.id, doc);
  }

  log(
    `${dryRun ? "[dry-run] " : ""}imported ${docs.length} file(s): ` +
      `${created} created, ${updated} updated, ${unchanged} unchanged`,
  );
  return { files: docs.length, created, updated, unchanged, dryRun };
}

function usage() {
  return [
    "Usage:",
    "  node scripts/sync-contests.mjs export [--out data/contests] [--dry-run]",
    "  node scripts/sync-contests.mjs import [--dir data/contests] [--dry-run]",
  ].join("\n");
}

async function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error(usage());
    process.exit(2);
  }
  if (args.help || !args.command) {
    console.log(usage());
    process.exit(args.help ? 0 : 2);
  }
  if (args.command !== "export" && args.command !== "import") {
    console.error(`Unknown command: ${args.command}`);
    console.error(usage());
    process.exit(2);
  }

  const db = await openSql(process.env);
  try {
    if (args.command === "export") {
      await exportContests({
        sql: db.sql,
        outDir: args.out ? resolve(args.out) : DEFAULT_DATA_DIR,
        dryRun: args.dryRun,
        log: console.log,
      });
    } else {
      await importContests({
        sql: db.sql,
        dir: args.dir ? resolve(args.dir) : DEFAULT_DATA_DIR,
        dryRun: args.dryRun,
        log: console.log,
      });
    }
  } finally {
    await db.close();
  }
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    if (err instanceof SyncError && err.errors.length > 0) {
      for (const line of err.errors) console.error(`  - ${line}`);
    }
    process.exit(1);
  });
}
