/**
 * Server-only contests document store.
 * Seed source: src/data/contests.ts (static catalog). Runtime source of truth: DB `contests`.
 */
import { contests as seedContests } from "@/data/contests";
import type {
  Audience,
  Category,
  Contest,
  ExtraLink,
  TeamFormat,
  VenueFormat,
} from "@/data/types";
import { getSql } from "@/lib/db";
import { publicContests } from "@/lib/contest";
import { ensureContestSources } from "@/lib/sources-backfill.server";
import { relevance, tokenize } from "@/lib/search";
import { normalizePrizeUsd } from "@/lib/prize";
import { normalizeSeason, parseSeasonInput, seasonFieldFromInput } from "@/lib/season-schedule";

import {
  AUDIENCES as AUDIENCE_VALUES,
  CATEGORIES as CATEGORY_VALUES,
  TEAM_FORMATS as TEAM_FORMAT_VALUES,
  VENUE_FORMATS as VENUE_FORMAT_VALUES,
} from "@/data/enums";

// Canonical home is `slug.ts` (browser-safe). Imported for local use AND
// re-exported so the existing `import { SLUG_RE } from
// "@/lib/contests-store.server"` call sites keep resolving unchanged.
import { SLUG_RE } from "@/lib/slug";
export { SLUG_RE };

export type StoredContest = Contest & {
  hidden: boolean;
  note_zh: string;
  note_en: string;
  updated_at?: string;
  /** Human verification stamp — see `contests.verified_at` in migration 0007. */
  verified_at?: string | null;
  verified_by?: string | null;
  updated_by?: string | null;
};

export type ContestInput = Omit<Partial<Contest>, "prize_usd"> & {
  slug: string;
  name_zh: string;
  name_en: string;
  short_zh?: string;
  short_en?: string;
  category: Category;
  audience: Audience;
  /** Optional USD cash prize. `null` or an empty string clears it on update. */
  prize_usd?: number | null;
  hidden?: boolean;
  note_zh?: string;
  note_en?: string;
};

// Derived from the single runtime lists in `src/data/enums.ts`, so adding a
// category there cannot leave the write validator (or a seed normalizer) out
// of step.
const CATEGORIES = new Set<Category>(CATEGORY_VALUES);
const AUDIENCES = new Set<Audience>(AUDIENCE_VALUES);
const TEAMS = new Set<TeamFormat>(TEAM_FORMAT_VALUES);
const VENUES = new Set<VenueFormat>(VENUE_FORMAT_VALUES);

const globalRef = globalThis as typeof globalThis & {
  __atlasContestsSeedPromise__?: Promise<void>;
};

function asObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* ignore */
    }
  }
  return {};
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function strList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function normalizePayload(raw: unknown, fallbackSlug: string): Contest {
  const o = asObject(raw);
  const formatRaw = asObject(o.format);
  const team = TEAMS.has(formatRaw.team as TeamFormat) ? (formatRaw.team as TeamFormat) : "individual";
  const venue = VENUES.has(formatRaw.venue as VenueFormat) ? (formatRaw.venue as VenueFormat) : "online";
  const category = CATEGORIES.has(o.category as Category) ? (o.category as Category) : "online";
  const audience = AUDIENCES.has(o.audience as Audience) ? (o.audience as Audience) : "open";
  const id = str(o.id) || str(o.slug) || fallbackSlug;
  const slug = str(o.slug) || fallbackSlug;
  const season = normalizeSeason(o.season);
  const extra_links = Array.isArray(o.extra_links)
    ? (o.extra_links.filter((p) => p && typeof p === "object") as ExtraLink[])
    : [];
  const prize_usd = normalizePrizeUsd(o.prize_usd);
  return {
    id,
    slug,
    name_zh: str(o.name_zh),
    name_en: str(o.name_en),
    short_zh: str(o.short_zh) || str(o.name_zh),
    short_en: str(o.short_en) || str(o.name_en),
    category,
    audience,
    format: { team, venue },
    organizer_zh: str(o.organizer_zh),
    organizer_en: str(o.organizer_en),
    summary_zh: str(o.summary_zh),
    summary_en: str(o.summary_en),
    rules_zh: str(o.rules_zh),
    rules_en: str(o.rules_en),
    focus_zh: str(o.focus_zh),
    focus_en: str(o.focus_en),
    awards_zh: str(o.awards_zh),
    awards_en: str(o.awards_en),
    weight_zh: str(o.weight_zh),
    weight_en: str(o.weight_en),
    official_url: str(o.official_url),
    extra_links,
    sites_zh: strList(o.sites_zh),
    sites_en: strList(o.sites_en),
    season,
    periodic: bool(o.periodic),
    featured: bool(o.featured),
    popularity: num(o.popularity),
    ...(prize_usd !== undefined ? { prize_usd } : {}),
    tags: strList(o.tags),
  };
}

type ContestRow = {
  id: string;
  slug: string;
  category: string;
  audience: string;
  featured: boolean;
  popularity: number;
  periodic: boolean;
  hidden: boolean;
  note_zh: string;
  note_en: string;
  payload: unknown;
  updated_at?: string;
  updated_by?: string | null;
  verified_at?: string | null;
  verified_by?: string | null;
};

function rowToStored(row: ContestRow): StoredContest {
  const payload = normalizePayload(row.payload, row.slug);
  return {
    ...payload,
    id: row.id || payload.id,
    slug: row.slug || payload.slug,
    category: (CATEGORIES.has(row.category as Category) ? row.category : payload.category) as Category,
    audience: (AUDIENCES.has(row.audience as Audience) ? row.audience : payload.audience) as Audience,
    featured: Boolean(row.featured),
    popularity: Number(row.popularity) || 0,
    periodic: Boolean(row.periodic),
    hidden: Boolean(row.hidden),
    note_zh: row.note_zh ?? "",
    note_en: row.note_en ?? "",
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
    updated_by: row.updated_by ?? null,
    verified_at: row.verified_at ? String(row.verified_at) : null,
    verified_by: row.verified_by ?? null,
  };
}

export function contestPayload(contest: Contest): Contest {
  return {
    id: contest.id,
    slug: contest.slug,
    name_zh: contest.name_zh,
    name_en: contest.name_en,
    short_zh: contest.short_zh,
    short_en: contest.short_en,
    category: contest.category,
    audience: contest.audience,
    format: { ...contest.format },
    organizer_zh: contest.organizer_zh,
    organizer_en: contest.organizer_en,
    summary_zh: contest.summary_zh,
    summary_en: contest.summary_en,
    rules_zh: contest.rules_zh,
    rules_en: contest.rules_en,
    focus_zh: contest.focus_zh,
    focus_en: contest.focus_en,
    awards_zh: contest.awards_zh,
    awards_en: contest.awards_en,
    weight_zh: contest.weight_zh,
    weight_en: contest.weight_en,
    official_url: contest.official_url,
    extra_links: contest.extra_links ?? [],
    sites_zh: contest.sites_zh ?? [],
    sites_en: contest.sites_en ?? [],
    season: contest.season ?? [],
    periodic: Boolean(contest.periodic),
    featured: Boolean(contest.featured),
    popularity: Number(contest.popularity) || 0,
    ...(contest.prize_usd !== undefined ? { prize_usd: contest.prize_usd } : {}),
    tags: contest.tags ?? [],
  };
}

export function validateContestInput(input: unknown, { partial = false } = {}): ContestInput {
  if (!input || typeof input !== "object") throw new Error("Bad input");
  const raw = input as Record<string, unknown>;
  const slugRaw = typeof raw.slug === "string" ? raw.slug.trim().toLowerCase() : "";
  if (!SLUG_RE.test(slugRaw)) throw new Error("Invalid slug");

  const has = (key: string) => Object.prototype.hasOwnProperty.call(raw, key);

  if (!partial) {
    const name_zh = typeof raw.name_zh === "string" ? raw.name_zh.trim() : "";
    const name_en = typeof raw.name_en === "string" ? raw.name_en.trim() : "";
    if (!name_zh || !name_en) throw new Error("Missing names");
    if (name_zh.length > 200 || name_en.length > 200) throw new Error("Name too long");
    const category = raw.category as Category;
    const audience = raw.audience as Audience;
    if (!CATEGORIES.has(category)) throw new Error("Invalid category");
    if (!AUDIENCES.has(audience)) throw new Error("Invalid audience");
    const formatRaw = asObject(raw.format);
    const team = (formatRaw.team as TeamFormat) || "individual";
    const venue = (formatRaw.venue as VenueFormat) || "online";
    if (!TEAMS.has(team) || !VENUES.has(venue)) throw new Error("Invalid format");
    const id =
      typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 64) : slugRaw;
    const prize_usd = has("prize_usd") ? parsePrizeUsdInput(raw.prize_usd) : null;

    return {
      id,
      slug: slugRaw,
      name_zh: name_zh.slice(0, 200),
      name_en: name_en.slice(0, 200),
      short_zh: typeof raw.short_zh === "string" ? raw.short_zh.trim().slice(0, 80) : name_zh.slice(0, 80),
      short_en: typeof raw.short_en === "string" ? raw.short_en.trim().slice(0, 80) : name_en.slice(0, 80),
      category,
      audience,
      format: { team, venue },
      organizer_zh: typeof raw.organizer_zh === "string" ? raw.organizer_zh.trim().slice(0, 200) : "",
      organizer_en: typeof raw.organizer_en === "string" ? raw.organizer_en.trim().slice(0, 200) : "",
      summary_zh: typeof raw.summary_zh === "string" ? raw.summary_zh.trim().slice(0, 4000) : "",
      summary_en: typeof raw.summary_en === "string" ? raw.summary_en.trim().slice(0, 4000) : "",
      rules_zh: typeof raw.rules_zh === "string" ? raw.rules_zh.trim().slice(0, 4000) : "",
      rules_en: typeof raw.rules_en === "string" ? raw.rules_en.trim().slice(0, 4000) : "",
      focus_zh: typeof raw.focus_zh === "string" ? raw.focus_zh.trim().slice(0, 2000) : "",
      focus_en: typeof raw.focus_en === "string" ? raw.focus_en.trim().slice(0, 2000) : "",
      awards_zh: typeof raw.awards_zh === "string" ? raw.awards_zh.trim().slice(0, 2000) : "",
      awards_en: typeof raw.awards_en === "string" ? raw.awards_en.trim().slice(0, 2000) : "",
      weight_zh: typeof raw.weight_zh === "string" ? raw.weight_zh.trim().slice(0, 2000) : "",
      weight_en: typeof raw.weight_en === "string" ? raw.weight_en.trim().slice(0, 2000) : "",
      official_url: typeof raw.official_url === "string" ? raw.official_url.trim().slice(0, 500) : "",
      tags: parseTags(raw.tags),
      sites_zh: parseSites(raw.sites_zh),
      sites_en: parseSites(raw.sites_en),
      season: parseSeasonInput(seasonFieldFromInput(raw, false).value),
      extra_links: Array.isArray(raw.extra_links) ? (raw.extra_links as ExtraLink[]) : [],
      popularity: clampPopularity(raw.popularity) ?? 50,
      ...(typeof prize_usd === "number" ? { prize_usd } : {}),
      featured: Boolean(raw.featured),
      periodic: Boolean(raw.periodic),
      hidden: Boolean(raw.hidden),
      note_zh: typeof raw.note_zh === "string" ? raw.note_zh.trim().slice(0, 400) : "",
      note_en: typeof raw.note_en === "string" ? raw.note_en.trim().slice(0, 400) : "",
    };
  }

  // Partial patch: only include provided keys (slug always present).
  const result = { slug: slugRaw } as ContestInput;
  if (has("id") && typeof raw.id === "string" && raw.id.trim()) result.id = raw.id.trim().slice(0, 64);
  if (has("name_zh")) {
    const v = typeof raw.name_zh === "string" ? raw.name_zh.trim() : "";
    if (!v) throw new Error("Missing names");
    result.name_zh = v.slice(0, 200);
  }
  if (has("name_en")) {
    const v = typeof raw.name_en === "string" ? raw.name_en.trim() : "";
    if (!v) throw new Error("Missing names");
    result.name_en = v.slice(0, 200);
  }
  if (has("short_zh") && typeof raw.short_zh === "string") result.short_zh = raw.short_zh.trim().slice(0, 80);
  if (has("short_en") && typeof raw.short_en === "string") result.short_en = raw.short_en.trim().slice(0, 80);
  if (has("category")) {
    if (!CATEGORIES.has(raw.category as Category)) throw new Error("Invalid category");
    result.category = raw.category as Category;
  }
  if (has("audience")) {
    if (!AUDIENCES.has(raw.audience as Audience)) throw new Error("Invalid audience");
    result.audience = raw.audience as Audience;
  }
  if (has("format")) {
    const formatRaw = asObject(raw.format);
    const team = formatRaw.team as TeamFormat;
    const venue = formatRaw.venue as VenueFormat;
    if (!TEAMS.has(team) || !VENUES.has(venue)) throw new Error("Invalid format");
    result.format = { team, venue };
  }
  for (const key of [
    "organizer_zh",
    "organizer_en",
    "summary_zh",
    "summary_en",
    "rules_zh",
    "rules_en",
    "focus_zh",
    "focus_en",
    "awards_zh",
    "awards_en",
    "weight_zh",
    "weight_en",
    "official_url",
  ] as const) {
    if (has(key) && typeof raw[key] === "string") {
      const max = key.startsWith("official") ? 500 : key.startsWith("summary") || key.startsWith("rules") ? 4000 : 2000;
      (result as Record<string, unknown>)[key] = (raw[key] as string).trim().slice(0, key.startsWith("organizer") ? 200 : max);
    }
  }
  if (has("tags")) result.tags = parseTags(raw.tags);
  if (has("sites_zh")) result.sites_zh = parseSites(raw.sites_zh);
  if (has("sites_en")) result.sites_en = parseSites(raw.sites_en);
  const seasonField = seasonFieldFromInput(raw, true);
  if (seasonField.present) result.season = parseSeasonInput(seasonField.value);
  if (has("extra_links") && Array.isArray(raw.extra_links)) result.extra_links = raw.extra_links as ExtraLink[];
  if (has("popularity")) result.popularity = clampPopularity(raw.popularity) ?? 0;
  if (has("prize_usd")) result.prize_usd = parsePrizeUsdInput(raw.prize_usd);
  if (has("featured")) result.featured = Boolean(raw.featured);
  if (has("periodic")) result.periodic = Boolean(raw.periodic);
  if (has("hidden")) result.hidden = Boolean(raw.hidden);
  if (has("note_zh") && typeof raw.note_zh === "string") result.note_zh = raw.note_zh.trim().slice(0, 400);
  if (has("note_en") && typeof raw.note_en === "string") result.note_en = raw.note_en.trim().slice(0, 400);
  return result;
}

function parseTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean).slice(0, 40);
  }
  if (typeof value === "string") {
    return value.split(/[,，]/).map((t) => t.trim()).filter(Boolean).slice(0, 40);
  }
  return [];
}

function parseSites(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean).slice(0, 40);
  }
  if (typeof value === "string") {
    return value.split(/\n|,/).map((t) => t.trim()).filter(Boolean).slice(0, 40);
  }
  return [];
}

function clampPopularity(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.min(100, Math.round(value)));
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
  }
  return undefined;
}

function parsePrizeUsdInput(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    if (!value.trim()) return null;
    const normalized = normalizePrizeUsd(Number(value));
    if (normalized === undefined) throw new Error("Invalid prize_usd");
    return normalized;
  }
  if (typeof value === "number") {
    const normalized = normalizePrizeUsd(value);
    if (normalized === undefined) throw new Error("Invalid prize_usd");
    return normalized;
  }
  throw new Error("Invalid prize_usd");
}

function mergeContest(base: Contest, patch: ContestInput): Contest {
  return contestPayload({
    ...base,
    ...Object.fromEntries(
      Object.entries(patch).filter(
        ([k, v]) => v !== undefined && k !== "hidden" && k !== "note_zh" && k !== "note_en" && k !== "prize_usd",
      ),
    ),
    id: patch.id || base.id,
    slug: patch.slug || base.slug,
    format: patch.format ?? base.format,
    tags: patch.tags ?? base.tags,
    sites_zh: patch.sites_zh ?? base.sites_zh,
    sites_en: patch.sites_en ?? base.sites_en,
    season: patch.season ?? base.season,
    extra_links: patch.extra_links ?? base.extra_links,
    prize_usd: patch.prize_usd === null ? undefined : (patch.prize_usd ?? base.prize_usd),
  } as Contest);
}

async function upsertRow(
  contest: Contest,
  opts: { hidden?: boolean; note_zh?: string; note_en?: string; updated_by?: string | null },
): Promise<void> {
  const sql = await getSql();
  const payload = contestPayload(contest);
  const payloadJson = JSON.stringify(payload);
  const hidden = Boolean(opts.hidden);
  const note_zh = opts.note_zh ?? "";
  const note_en = opts.note_en ?? "";
  const updated_by = opts.updated_by ?? null;
  await sql`
    insert into contests (
      id, slug, category, audience, featured, popularity, periodic,
      hidden, note_zh, note_en, payload, updated_by
    )
    values (
      ${payload.id}, ${payload.slug}, ${payload.category}, ${payload.audience},
      ${payload.featured}, ${payload.popularity}, ${payload.periodic},
      ${hidden}, ${note_zh}, ${note_en}, ${payloadJson}::jsonb, ${updated_by}
    )
    on conflict (id) do update set
      slug = excluded.slug,
      category = excluded.category,
      audience = excluded.audience,
      featured = excluded.featured,
      popularity = excluded.popularity,
      periodic = excluded.periodic,
      hidden = excluded.hidden,
      note_zh = excluded.note_zh,
      note_en = excluded.note_en,
      payload = excluded.payload,
      updated_by = excluded.updated_by,
      updated_at = now()
  `;

  // Register whatever links this payload declares. Insert-only and idempotent, so
  // it runs on every seed and every console save without disturbing a label, kind,
  // `checked_at` or `broken` flag a person set. See sources-backfill.server.ts for
  // why this cannot live in migration 0008 alone.
  await ensureContestSources(payload.slug);
}

async function seedOnce(): Promise<void> {
  const sql = await getSql();
  const [countRow] = await sql<{ n: number }>`select count(*)::int as n from contests`;
  const count = Number(countRow?.n ?? 0);
  if (count > 0) return;

  // No legacy override merge. `contest_overrides` used to be folded in here, but
  // the admin write path moved `hidden` / `note_zh` / `note_en` onto `contests`
  // itself, and the table was dropped in migrations/0006_admin_completion.sql.
  // `contests` is the single source of truth for those three fields.
  for (const contest of seedContests) {
    await upsertRow(contest, {
      // `Contest` has no hidden/note fields: the seed ships contests visible and
      // unannotated, and every later change to those lives in the database.
      hidden: false,
      note_zh: "",
      note_en: "",
      updated_by: "seed",
    });
  }
}

/** Idempotent seed when `contests` is empty. */
export function ensureSeeded(): Promise<void> {
  globalRef.__atlasContestsSeedPromise__ ??= seedOnce().catch((err) => {
    globalRef.__atlasContestsSeedPromise__ = undefined;
    console.error("[contests] seed failed:", err);
    throw err;
  });
  return globalRef.__atlasContestsSeedPromise__;
}

export async function listAll(opts?: {
  includeHidden?: boolean;
  q?: string;
  category?: string;
}): Promise<StoredContest[]> {
  await ensureSeeded();
  const sql = await getSql();
  const rows = await sql<ContestRow>`
    select id, slug, category, audience, featured, popularity, periodic,
           hidden, note_zh, note_en, payload,
           updated_at::text as updated_at, updated_by,
           verified_at::text as verified_at, verified_by
    from contests
    order by popularity desc, slug asc
  `;
  let list = rows.map(rowToStored);
  if (!opts?.includeHidden) list = list.filter((c) => !c.hidden);
  if (opts?.category && opts.category !== "all") {
    list = list.filter((c) => c.category === opts.category);
  }
  // Same tokenizer/scorer as the public list, so a query typed into the admin
  // console and into /contest cannot rank the same catalog two different ways.
  const tokens = tokenize(opts?.q ?? "");
  if (tokens.length > 0) {
    list = list
      .filter((c) => relevance(c, tokens) > 0)
      .sort((a, b) => relevance(b, tokens) - relevance(a, tokens) || b.popularity - a.popularity);
  }
  return list;
}

/**
 * Public catalog at request time: hidden rows and contests whose last phase
 * has ended (Asia/Shanghai calendar day) are excluded without mutating the DB.
 * Admin console and Agent API deliberately keep using `listAll`/`getBySlug` so
 * they can still inspect, edit and maintenance ended rows.
 */
export async function listPublic(opts?: {
  q?: string;
  category?: string;
  today?: string;
}): Promise<StoredContest[]> {
  const rows = await listAll({
    includeHidden: false,
    q: opts?.q,
    category: opts?.category,
  });
  return publicContests(rows, opts?.today);
}

export async function getBySlug(
  slug: string,
  opts?: { includeHidden?: boolean },
): Promise<StoredContest | null> {
  await ensureSeeded();
  const sql = await getSql();
  const rows = await sql<ContestRow>`
    select id, slug, category, audience, featured, popularity, periodic,
           hidden, note_zh, note_en, payload,
           updated_at::text as updated_at, updated_by,
           verified_at::text as verified_at, verified_by
    from contests
    where slug = ${slug}
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  const stored = rowToStored(row);
  if (stored.hidden && !opts?.includeHidden) return null;
  return stored;
}

/** Public detail lookup: hidden or ended contests are not reachable. */
export async function getPublicBySlug(
  slug: string,
  today?: string,
): Promise<StoredContest | null> {
  const stored = await getBySlug(slug);
  if (!stored) return null;
  return publicContests([stored], today)[0] ?? null;
}

export async function create(
  input: ContestInput,
  updatedBy?: string | null,
): Promise<StoredContest> {
  await ensureSeeded();
  const existing = await getBySlug(input.slug, { includeHidden: true });
  if (existing) throw new Error("Slug exists");
  const sql = await getSql();
  const idClash = await sql<{ id: string }>`select id from contests where id = ${input.id || input.slug}`;
  if (idClash[0]) throw new Error("Id exists");

  const blank: Contest = {
    id: input.id || input.slug,
    slug: input.slug,
    name_zh: input.name_zh,
    name_en: input.name_en,
    short_zh: input.short_zh || input.name_zh,
    short_en: input.short_en || input.name_en,
    category: input.category,
    audience: input.audience,
    format: input.format ?? { team: "individual", venue: "online" },
    organizer_zh: input.organizer_zh ?? "",
    organizer_en: input.organizer_en ?? "",
    summary_zh: input.summary_zh ?? "",
    summary_en: input.summary_en ?? "",
    rules_zh: input.rules_zh ?? "",
    rules_en: input.rules_en ?? "",
    focus_zh: input.focus_zh ?? "",
    focus_en: input.focus_en ?? "",
    awards_zh: input.awards_zh ?? "",
    awards_en: input.awards_en ?? "",
    weight_zh: input.weight_zh ?? "",
    weight_en: input.weight_en ?? "",
    official_url: input.official_url ?? "",
    extra_links: input.extra_links ?? [],
    sites_zh: input.sites_zh ?? [],
    sites_en: input.sites_en ?? [],
    season: input.season ?? [],
    periodic: Boolean(input.periodic),
    featured: Boolean(input.featured),
    popularity: input.popularity ?? 50,
    ...(typeof input.prize_usd === "number" ? { prize_usd: input.prize_usd } : {}),
    tags: input.tags ?? [],
  };
  await upsertRow(blank, {
    hidden: Boolean(input.hidden),
    note_zh: input.note_zh ?? "",
    note_en: input.note_en ?? "",
    updated_by: updatedBy ?? null,
  });
  const created = await getBySlug(blank.slug, { includeHidden: true });
  if (!created) throw new Error("Create failed");
  return created;
}

export async function update(
  slug: string,
  patch: ContestInput,
  updatedBy?: string | null,
): Promise<StoredContest> {
  await ensureSeeded();
  const current = await getBySlug(slug, { includeHidden: true });
  if (!current) throw new Error("Not found");

  const nextSlug = patch.slug || current.slug;
  if (nextSlug !== current.slug) {
    const clash = await getBySlug(nextSlug, { includeHidden: true });
    if (clash) throw new Error("Slug exists");
  }

  const merged = mergeContest(current, { ...patch, slug: nextSlug, id: patch.id || current.id });
  // If slug changed, delete old row then insert (id stable).
  if (nextSlug !== current.slug) {
    const sql = await getSql();
    await sql`delete from contests where slug = ${current.slug}`;
  }
  await upsertRow(merged, {
    hidden: patch.hidden ?? current.hidden,
    note_zh: patch.note_zh ?? current.note_zh,
    note_en: patch.note_en ?? current.note_en,
    updated_by: updatedBy ?? null,
  });
  const updated = await getBySlug(merged.slug, { includeHidden: true });
  if (!updated) throw new Error("Update failed");
  return updated;
}

/** PUT upsert by slug: create if missing, else update (keeps id when creating). */
export async function upsertBySlug(
  slug: string,
  patch: ContestInput,
  updatedBy?: string | null,
): Promise<{ contest: StoredContest; created: boolean }> {
  await ensureSeeded();
  const current = await getBySlug(slug, { includeHidden: true });
  if (!current) {
    const created = await create({ ...patch, slug: patch.slug || slug }, updatedBy);
    return { contest: created, created: true };
  }
  const contest = await update(slug, patch, updatedBy);
  return { contest, created: false };
}

export async function remove(slug: string): Promise<boolean> {
  await ensureSeeded();
  const sql = await getSql();
  const existing = await getBySlug(slug, { includeHidden: true });
  if (!existing) return false;
  await sql`delete from contests where slug = ${slug}`;
  return true;
}

export async function listHiddenSlugs(): Promise<string[]> {
  await ensureSeeded();
  const sql = await getSql();
  const rows = await sql<{ slug: string }>`select slug from contests where hidden = true`;
  return rows.map((row) => row.slug);
}

export function toPublicContest(stored: StoredContest): Contest {
  // `contestPayload` whitelists the persisted document on purpose, so the
  // freshness and verification stamps ride alongside it instead of inside it.
  return {
    ...contestPayload(stored),
    updatedAt: stored.updated_at,
    verifiedAt: stored.verified_at ?? undefined,
  };
}
