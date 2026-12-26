// Relative imports, not `@/`: this module is exercised by `node --test` via
// `public-sources.test.ts`, and bare node cannot resolve the path alias.
import type { Contest } from "../data/types.ts";
import { isEnded } from "./contest.ts";
import {
  SOURCE_KINDS,
  SOURCE_KIND_ORDER,
  isFirstParty,
  sourceState,
  stampToDay,
  type SourceKind,
  type SourceState,
} from "./sources.ts";

/**
 * Public `/sources` dashboard aggregation and sanitization.
 *
 * The public registry is deliberately a whitelist, not a filtered spread of
 * database rows: contest admin notes, verification/update actor IDs, emails,
 * hidden contests and ended contests never enter this shape in the first
 * place. A field added to a table later therefore cannot leak just because it
 * happened to be selected into an intermediate object.
 */
export type PublicSourcesContestInput = Pick<
  Contest,
  "slug" | "name_zh" | "name_en" | "short_zh" | "short_en" | "periodic" | "season"
> & {
  hidden?: boolean;
  updatedAt?: string;
  verifiedAt?: string;
  // Present on raw store rows or hostile callers; deliberately never copied.
  note_zh?: string;
  note_en?: string;
  noteZh?: string;
  noteEn?: string;
  verified_by?: string | null;
  updated_by?: string | null;
  verifiedBy?: string | null;
  updatedBy?: string | null;
  email?: string;
};

export type PublicSourcesSourceInput = {
  id: number;
  contestSlug: string;
  kind: string;
  labelZh?: string;
  labelEn?: string;
  href: string;
  checkedAt?: string | null;
  broken?: boolean;
  noteZh?: string;
  noteEn?: string;
  verifiedBy?: string;
  updatedBy?: string;
  email?: string;
  sortOrder?: number;
};

export type PublicSourceContestSummary = {
  slug: string;
  nameZh: string;
  nameEn: string;
  shortZh: string;
  shortEn: string;
  /** Asia/Shanghai calendar day (`YYYY-MM-DD`), or null if never verified. */
  verifiedAt: string | null;
  /** Asia/Shanghai calendar day (`YYYY-MM-DD`), or null when unknown. */
  updatedAt: string | null;
};

export type PublicDashboardSource = {
  id: number;
  contestSlug: string;
  kind: SourceKind;
  labelZh: string;
  labelEn: string;
  href: string;
  /** Asia/Shanghai calendar day (`YYYY-MM-DD`), or null when never checked. */
  checkedAt: string | null;
  broken: boolean;
  state: SourceState;
  firstParty: boolean;
};

export type SourceKindSummary = {
  kind: SourceKind;
  total: number;
  /** Sources checked within the freshness window (`fresh`). */
  verified: number;
  stale: number;
  unchecked: number;
  broken: number;
};

export type PublicSourcesDashboard = {
  contestsTracked: number;
  verifiedContests: number;
  /** Whole-number percentage 0..100; 0 when no public contests exist. */
  verifiedContestPct: number;
  totalSources: number;
  firstPartySources: number;
  thirdPartySources: number;
  aggregatorSources: number;
  latestVerifiedAt: string | null;
  latestUpdatedAt: string | null;
  kinds: SourceKindSummary[];
  contests: PublicSourceContestSummary[];
  sources: PublicDashboardSource[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeKind(kind: string): SourceKind {
  return (SOURCE_KINDS as readonly string[]).includes(kind) ? (kind as SourceKind) : "other";
}

function safeHttpHref(href: string): string | null {
  const trimmed = href.trim();
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

function kindRank(kind: string): number {
  const index = SOURCE_KIND_ORDER.indexOf(kind as SourceKind);
  return index === -1 ? SOURCE_KIND_ORDER.length : index;
}

function emptyKindSummaries(): SourceKindSummary[] {
  return SOURCE_KIND_ORDER.map((kind) => ({
    kind,
    total: 0,
    verified: 0,
    stale: 0,
    unchecked: 0,
    broken: 0,
  }));
}

export function emptyPublicSourcesDashboard(): PublicSourcesDashboard {
  return {
    contestsTracked: 0,
    verifiedContests: 0,
    verifiedContestPct: 0,
    totalSources: 0,
    firstPartySources: 0,
    thirdPartySources: 0,
    aggregatorSources: 0,
    latestVerifiedAt: null,
    latestUpdatedAt: null,
    kinds: emptyKindSummaries(),
    contests: [],
    sources: [],
  };
}

/**
 * Turn raw contest + source rows into the public dashboard payload.
 *
 * Hidden and ended contests are dropped; sources are only admitted when they
 * belong to a surviving public contest and point at an http(s) URL. Every
 * value in the output is explicitly constructed here.
 */
export function buildPublicSourcesDashboard(
  input: {
    contests: readonly PublicSourcesContestInput[];
    sources: readonly PublicSourcesSourceInput[];
  },
  today: string,
): PublicSourcesDashboard {
  const publicBySlug = new Map<string, PublicSourceContestSummary>();
  let verifiedContests = 0;
  let latestVerifiedAt: string | null = null;
  let latestUpdatedAt: string | null = null;

  for (const contest of input.contests) {
    if (contest.hidden) continue;
    if (isEnded(contest as Contest, today)) continue;
    const slug = text(contest.slug);
    if (!slug || publicBySlug.has(slug)) continue;

    const verifiedAt = stampToDay(contest.verifiedAt ?? null);
    const updatedAt = stampToDay(contest.updatedAt ?? null);
    if (verifiedAt) {
      verifiedContests += 1;
      if (!latestVerifiedAt || verifiedAt > latestVerifiedAt) latestVerifiedAt = verifiedAt;
    }
    if (updatedAt && (!latestUpdatedAt || updatedAt > latestUpdatedAt)) {
      latestUpdatedAt = updatedAt;
    }

    publicBySlug.set(slug, {
      slug,
      nameZh: text(contest.name_zh),
      nameEn: text(contest.name_en),
      shortZh: text(contest.short_zh) || text(contest.name_zh),
      shortEn: text(contest.short_en) || text(contest.name_en),
      verifiedAt,
      updatedAt,
    });
  }

  const contests = [...publicBySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  const kinds = emptyKindSummaries();
  const kindByKind = new Map(kinds.map((row) => [row.kind, row]));
  const sources: PublicDashboardSource[] = [];
  let firstPartySources = 0;
  let aggregatorSources = 0;

  for (const source of input.sources) {
    const contestSlug = text(source.contestSlug);
    if (!publicBySlug.has(contestSlug)) continue;
    const href = safeHttpHref(source.href);
    if (!href) continue;

    const kind = normalizeKind(source.kind);
    const checkedAt = stampToDay(source.checkedAt ?? null);
    const broken = source.broken === true;
    const state = sourceState({ checkedAt: source.checkedAt ?? null, broken }, today);
    const firstParty = isFirstParty(kind);

    const row: PublicDashboardSource = {
      id: Number.isFinite(Number(source.id)) ? Number(source.id) : 0,
      contestSlug,
      kind,
      labelZh: text(source.labelZh),
      labelEn: text(source.labelEn),
      href,
      checkedAt,
      broken,
      state,
      firstParty,
    };
    sources.push(row);

    if (firstParty) firstPartySources += 1;
    if (kind === "aggregator") aggregatorSources += 1;

    const summary = kindByKind.get(kind);
    if (summary) {
      summary.total += 1;
      if (state === "fresh") summary.verified += 1;
      if (state === "stale") summary.stale += 1;
      if (state === "unchecked") summary.unchecked += 1;
      if (state === "broken") summary.broken += 1;
    }
  }

  sources.sort(
    (a, b) =>
      a.contestSlug.localeCompare(b.contestSlug) ||
      kindRank(a.kind) - kindRank(b.kind) ||
      a.id - b.id,
  );

  const contestsTracked = contests.length;
  return {
    contestsTracked,
    verifiedContests,
    verifiedContestPct: contestsTracked > 0 ? Math.round((verifiedContests / contestsTracked) * 100) : 0,
    totalSources: sources.length,
    firstPartySources,
    thirdPartySources: sources.length - firstPartySources,
    aggregatorSources,
    latestVerifiedAt,
    latestUpdatedAt,
    kinds,
    contests,
    sources,
  };
}
