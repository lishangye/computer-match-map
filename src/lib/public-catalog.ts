/**
 * Slim, read-only public catalog for AI agents / Tabbit skills.
 *
 * `/api/public/catalog.json` serves a compact projection of the public contest
 * catalog (no auth, CORS `*`, ~10–20 KB) so a browser-based agent can list and
 * compare contests without scraping the ~200–300 KB HTML pages. All filtering
 * and ordering is delegated to `filterContests`, so the endpoint can never
 * disagree with `/contest` about which contests are public, live or sorted how.
 *
 * Pure module (no server-only imports) so it can be unit tested with
 * `node --experimental-strip-types --test`.
 */
import type { Contest, ContestQuery, Lang, SeasonPhase, SortKey } from "../data/types.ts";
import {
  filterContests,
  isEnded,
  nextActionablePhase,
  statusOf,
  todayISO,
} from "./contest.ts";

export const PUBLIC_CATALOG_PATH = "/api/public/catalog.json";
export const PUBLIC_CATALOG_DEFAULT_LIMIT = 30;
export const PUBLIC_CATALOG_MAX_LIMIT = 200;
export const PUBLIC_CATALOG_SORTS: readonly SortKey[] = [
  "start",
  "deadline",
  "prize",
  "hot",
  "relevance",
];

export type PublicCatalogItem = {
  slug: string;
  name: string;
  short: string;
  category: string;
  status: string;
  audience: string;
  team: string;
  venue: string;
  /** Next actionable deadline (YYYY-MM-DD) or null for periodic/no-date contests. */
  deadline: string | null;
  /** Phase key owning `deadline`: registration | prelim | regional | final | contest | workshop. */
  deadlinePhase: string | null;
  /** Whole days from `today` to `deadline` (0 = today). */
  daysLeft: number | null;
  prizeUsd: number | null;
  /** Site-relative detail path, e.g. `/contest/ncpc?lang=zh`. */
  url: string;
  officialUrl: string;
  updatedAt: string | null;
};

export type PublicCatalogQuery = {
  lang: Lang;
  q?: string;
  category?: string;
  status?: string;
  audience?: string;
  venue?: string;
  minPrize?: number;
  closingDays?: number;
  sort?: SortKey;
  limit: number;
  /** True when the caller passed an invalid sort value (echoed for transparency). */
  sortIgnored?: string;
};

export type PublicCatalogResponse = {
  ok: true;
  generatedAt: string;
  today: string;
  lang: Lang;
  query: {
    q: string | null;
    category: string | null;
    status: string | null;
    audience: string | null;
    venue: string | null;
    minPrize: number | null;
    closingDays: number | null;
    sort: SortKey;
    limit: number;
  };
  count: number;
  /** Matches before `limit` was applied. */
  total: number;
  items: PublicCatalogItem[];
};

function parsePositiveNumber(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return value;
}

function parseEnum(raw: string | null, allowed: readonly string[]): string | undefined {
  if (raw === null) return undefined;
  const value = raw.trim().toLowerCase();
  if (value === "" || value === "all") return undefined;
  return allowed.includes(value) ? value : undefined;
}

const CATEGORY_VALUES = ["oi", "algorithm", "ctf", "systems", "dev", "online", "ai"] as const;
const STATUS_VALUES = ["upcoming", "open", "ongoing", "periodic"] as const;
const AUDIENCE_VALUES = ["middle", "college", "open"] as const;
const VENUE_VALUES = ["online", "onsite", "hybrid"] as const;

/** Read `URLSearchParams` into a normalized, defaulted query. Never throws. */
export function parsePublicCatalogQuery(params: URLSearchParams): PublicCatalogQuery {
  const lang: Lang = params.get("lang") === "en" ? "en" : "zh";
  const qRaw = params.get("q");
  const q = qRaw && qRaw.trim() !== "" ? qRaw.trim().slice(0, 80) : undefined;

  const rawDays = params.get("closingDays") ?? params.get("days");
  const closingDays = parsePositiveNumber(rawDays);

  const minPrize = parsePositiveNumber(params.get("minPrize"));

  const rawSort = params.get("sort");
  const sortNormalized = rawSort ? rawSort.trim().toLowerCase() : "";
  const sort = (PUBLIC_CATALOG_SORTS as readonly string[]).includes(sortNormalized)
    ? (sortNormalized as SortKey)
    : undefined;

  const rawLimit = parsePositiveNumber(params.get("limit"));
  let limit = PUBLIC_CATALOG_DEFAULT_LIMIT;
  if (rawLimit !== undefined && rawLimit >= 1) {
    limit = Math.min(PUBLIC_CATALOG_MAX_LIMIT, Math.floor(rawLimit));
  }

  return {
    lang,
    q,
    category: parseEnum(params.get("category"), CATEGORY_VALUES),
    status: parseEnum(params.get("status"), STATUS_VALUES),
    audience: parseEnum(params.get("audience"), AUDIENCE_VALUES),
    venue: parseEnum(params.get("venue"), VENUE_VALUES),
    minPrize,
    closingDays,
    sort,
    limit,
    sortIgnored: rawSort && !sort ? rawSort.slice(0, 20) : undefined,
  };
}

/** Whole days from `fromISO` to `toISO`, or null when either date is invalid. */
export function daysUntil(fromISO: string, toISO: string): number | null {
  const a = Date.parse(`${fromISO}T00:00:00Z`);
  const b = Date.parse(`${toISO}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

function trimText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function toPublicCatalogItem(
  contest: Contest,
  lang: Lang,
  today: string,
): PublicCatalogItem {
  const phase: SeasonPhase | null = nextActionablePhase(contest, today);
  const deadline = phase ? phase.end : null;
  return {
    slug: contest.slug,
    name: (lang === "en" ? contest.name_en : contest.name_zh) || contest.name_en || contest.name_zh,
    short: trimText((lang === "en" ? contest.short_en : contest.short_zh) || contest.summary_zh || "", 140),
    category: contest.category,
    status: statusOf(contest, today),
    audience: contest.audience,
    team: contest.format.team,
    venue: contest.format.venue,
    deadline,
    deadlinePhase: phase ? phase.phase : null,
    daysLeft: deadline ? daysUntil(today, deadline) : null,
    prizeUsd: typeof contest.prize_usd === "number" ? contest.prize_usd : null,
    url: `/contest/${contest.slug}?lang=${lang}`,
    officialUrl: contest.official_url,
    updatedAt: contest.updatedAt ?? contest.verifiedAt ?? null,
  };
}

/**
 * Build the catalog response from the public contest list. Ended and
 * non-public contests are dropped here again (defense in depth), the default
 * sort is `deadline` (soonest actionable deadline first) unless a search `q`
 * is present, in which case relevance wins unless the caller chose a sort.
 */
export function buildPublicCatalog(
  contests: readonly Contest[],
  query: PublicCatalogQuery,
  today: string = todayISO(),
  now: Date = new Date(),
): PublicCatalogResponse {
  const live = contests.filter((contest) => !isEnded(contest, today));
  const effectiveSort: SortKey = query.sort ?? (query.q ? "relevance" : "deadline");
  const filterQuery: ContestQuery = {
    q: query.q,
    category: query.category,
    status: query.status,
    audience: query.audience,
    venue: query.venue,
    minPrize: query.minPrize,
    closingDays: query.closingDays,
    sort: effectiveSort,
    lang: query.lang,
  };
  const matched = filterContests([...live], filterQuery, today);
  const limited = matched.slice(0, Math.max(1, query.limit));
  const items = limited.map((contest) => toPublicCatalogItem(contest, query.lang, today));

  return {
    ok: true,
    generatedAt: now.toISOString(),
    today,
    lang: query.lang,
    query: {
      q: query.q ?? null,
      category: query.category ?? null,
      status: query.status ?? null,
      audience: query.audience ?? null,
      venue: query.venue ?? null,
      minPrize: query.minPrize ?? null,
      closingDays: query.closingDays ?? null,
      sort: effectiveSort,
      limit: query.limit,
    },
    count: items.length,
    total: matched.length,
    items,
  };
}

/** Canonical querystring form used in docs and skill prompts. */
export function publicCatalogUrl(
  origin: string,
  query: Partial<Omit<PublicCatalogQuery, "lang" | "limit">> & {
    lang?: Lang;
    limit?: number;
  } = {},
): string {
  const params = new URLSearchParams();
  params.set("lang", query.lang ?? "zh");
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  if (query.audience) params.set("audience", query.audience);
  if (query.venue) params.set("venue", query.venue);
  if (query.minPrize !== undefined) params.set("minPrize", String(query.minPrize));
  if (query.closingDays !== undefined) params.set("closingDays", String(query.closingDays));
  if (query.sort) params.set("sort", query.sort);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  return `${origin.replace(/\/+$/, "")}${PUBLIC_CATALOG_PATH}?${params.toString()}`;
}
