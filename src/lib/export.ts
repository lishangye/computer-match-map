import type { Contest, Lang, PhaseKey } from "@/data/types";
// Relative imports, not `@/`: this module is exercised by `node --test` via
// `export.test.ts`, and bare node cannot resolve the path alias.
import { catalogIcsEvents, type IcsEvent } from "./contest.ts";
import { SLUG_RE } from "./slug.ts";

/**
 * Saved-list export / import.
 *
 * The saved list lives in the browser (local) or in `favorites` (signed in), and
 * there has been no way to get it off the device. Two formats, because the two
 * audiences are different:
 *
 * - **ICS** for the calendar. Built through the same `contestIcsEvents` the
 *   catalog feed uses, so an exported saved-list and a subscribed calendar agree
 *   on dates, titles and UIDs.
 * - **JSON** for re-import and for scripts. A person moving to a new laptop is
 *   the actual use case, so the payload round-trips: `importSavedJson` reads
 *   back exactly what `buildSavedJson` wrote.
 */

export const EXPORT_SCHEMA_VERSION = 1;
export const EXPORT_GENERATOR = "Contest Atlas";

export type SavedExportEntry = {
  slug: string;
  name: { zh: string; en: string };
  category: Contest["category"];
  audience: Contest["audience"];
  format: { team: string; venue: string };
  organizer: { zh: string; en: string };
  summary: { zh: string; en: string };
  officialUrl: string;
  tags: string[];
  periodic: boolean;
  featured: boolean;
  season: {
    phase: PhaseKey;
    start: string;
    end: string;
    year: number;
    start_time?: string;
    end_time?: string;
    event_id?: string;
  }[];
  updatedAt?: string;
};

export type SavedExport = {
  schemaVersion: number;
  generator: string;
  exportedAt: string;
  lang: Lang;
  count: number;
  slugs: string[];
  contests: SavedExportEntry[];
};

/**
 * Resolve saved slugs against the catalog supplied by the caller, in that
 * catalog's order. Visibility is the caller's decision: public surfaces pass
 * their public catalog, while the personal export passes only the signed-in
 * reader's own non-hidden contests (ended ones included).
 *
 * Slugs with no matching contest are dropped rather than erroring: a saved entry
 * can outlive the contest it points at, and an export that refuses to run
 * because of one dead link is useless exactly when it is most needed.
 */
export function pickContests(slugs: readonly string[], catalog: readonly Contest[]): Contest[] {
  const wanted = new Set(slugs);
  return catalog.filter((contest) => wanted.has(contest.slug));
}

function entryOf(contest: Contest): SavedExportEntry {
  return {
    slug: contest.slug,
    name: { zh: contest.name_zh, en: contest.name_en },
    category: contest.category,
    audience: contest.audience,
    format: { team: contest.format.team, venue: contest.format.venue },
    organizer: { zh: contest.organizer_zh, en: contest.organizer_en },
    summary: { zh: contest.summary_zh, en: contest.summary_en },
    officialUrl: contest.official_url,
    tags: [...contest.tags],
    periodic: contest.periodic,
    featured: contest.featured,
    season: contest.season.map((phase) => ({
      phase: phase.phase,
      start: phase.start,
      end: phase.end,
      year: phase.year,
      ...(phase.start_time ? { start_time: phase.start_time } : {}),
      ...(phase.end_time ? { end_time: phase.end_time } : {}),
      ...(phase.event_id ? { event_id: phase.event_id } : {}),
    })),
    ...(contest.updatedAt ? { updatedAt: contest.updatedAt } : {}),
  };
}

export function buildSavedExport(
  slugs: readonly string[],
  catalog: readonly Contest[],
  lang: Lang,
  now: Date = new Date(),
): SavedExport {
  const contests = pickContests(slugs, catalog);
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    generator: EXPORT_GENERATOR,
    exportedAt: now.toISOString(),
    lang,
    count: contests.length,
    slugs: contests.map((contest) => contest.slug),
    contests: contests.map(entryOf),
  };
}

export function buildSavedJson(
  slugs: readonly string[],
  catalog: readonly Contest[],
  lang: Lang,
  now?: Date,
): string {
  return `${JSON.stringify(buildSavedExport(slugs, catalog, lang, now), null, 2)}\n`;
}

/**
 * Calendar events for the saved list.
 *
 * Delegates to `catalogIcsEvents` rather than re-flat-mapping, so ordering,
 * UIDs and dedup cannot drift between a subscribed calendar and an exported
 * one — the only difference is which contests went in.
 */
export function savedIcsEvents(
  slugs: readonly string[],
  catalog: readonly Contest[],
  lang: Lang,
  phaseLabel: (phase: PhaseKey) => string,
): IcsEvent[] {
  return catalogIcsEvents(pickContests(slugs, catalog), lang, phaseLabel);
}

export type ImportResult = {
  slugs: string[];
  /** Slugs in the file that the current catalog does not know. */
  unknown: string[];
  errors: string[];
};

/**
 * Read an export back. Slugs are validated against `SLUG_RE` and cross-checked
 * against the catalog, so a hand-edited file can add a slug but never inject an
 * arbitrary string into a URL.
 */
export function importSavedJson(text: string, catalog: readonly Contest[]): ImportResult {
  const known = new Set(catalog.map((contest) => contest.slug));
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { slugs: [], unknown: [], errors: [err instanceof Error ? err.message : "Invalid JSON"] };
  }
  if (!parsed || typeof parsed !== "object") {
    return { slugs: [], unknown: [], errors: ["Export must be a JSON object"] };
  }
  const doc = parsed as Partial<SavedExport>;
  if (doc.schemaVersion !== EXPORT_SCHEMA_VERSION) {
    return {
      slugs: [],
      unknown: [],
      errors: [`Unsupported schemaVersion ${String(doc.schemaVersion)} (expected ${EXPORT_SCHEMA_VERSION})`],
    };
  }
  // `slugs` is the canonical list; `contests[].slug` is the fallback for a file
  // written by an older build that only carried the detail array.
  const raw = Array.isArray(doc.slugs) && doc.slugs.length
    ? doc.slugs
    : Array.isArray(doc.contests)
      ? doc.contests.map((entry) => (entry && typeof entry === "object" ? entry.slug : undefined))
      : [];

  const slugs: string[] = [];
  const unknown: string[] = [];
  const errors: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string" || !SLUG_RE.test(value)) {
      errors.push(`Skipped invalid slug: ${JSON.stringify(value)}`);
      continue;
    }
    if (slugs.includes(value)) continue;
    if (!known.has(value)) {
      unknown.push(value);
      continue;
    }
    slugs.push(value);
  }
  return { slugs, unknown, errors };
}

/** `contest-atlas-saved-2026-10-01.json` — sorts chronologically in a file list. */
export function exportFilename(kind: "json" | "ics", lang: Lang, now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 10);
  return `contest-atlas-saved-${lang}-${stamp}.${kind}`;
}

/**
 * Browser-only. Kept beside the pure builders so the split stays obvious.
 *
 * Returns `true` only after the Blob and download anchor were created without
 * throwing; callers use that confirmation instead of treating a mere click as
 * success.
 */
export function downloadText(filename: string, mime: string, text: string): boolean {
  try {
    const blob = new Blob([text], { type: `${mime};charset=utf-8` });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(href);
    return true;
  } catch {
    return false;
  }
}
