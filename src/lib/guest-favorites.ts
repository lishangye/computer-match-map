// Relative imports, not `@/`: this module is exercised by `node --test` via
// `guest-favorites.test.ts`, and bare node cannot resolve the path alias.
import { SLUG_RE } from "./slug.ts";

/**
 * Guest favorites live in `localStorage` until the visitor signs in.
 *
 * The browser is allowed to be hostile to itself here: an older build, a
 * hand-edited value, or a private-mode storage that throws on access must never
 * break a page or poison the catalog with a slug that cannot be routed. Every
 * entry is validated against `SLUG_RE` and, when supplied, the live catalog.
 */
export const GUEST_FAVORITES_KEY = "atlas-guest-favorites";

export type FavoritesStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function allowedSet(validSlugs?: Iterable<string> | null): Set<string> | null {
  return validSlugs ? new Set(validSlugs) : null;
}

/** Drop non-strings, malformed slugs, unknown slugs and duplicates; keep order. */
export function normalizeFavoriteSlugs(
  values: Iterable<unknown>,
  validSlugs?: Iterable<string> | null,
): string[] {
  const allowed = allowedSet(validSlugs);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string" || !SLUG_RE.test(value)) continue;
    if (allowed && !allowed.has(value)) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/** Corruption-safe parse of the raw `localStorage` string. */
export function parseGuestFavorites(
  raw: string | null,
  validSlugs?: Iterable<string> | null,
): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return normalizeFavoriteSlugs(parsed, validSlugs);
}

export function serializeGuestFavorites(
  slugs: Iterable<unknown>,
  validSlugs?: Iterable<string> | null,
): string {
  return JSON.stringify(normalizeFavoriteSlugs(slugs, validSlugs));
}

/** SSR-safe storage lookup. Returns null when there is no usable storage. */
export function guestFavoritesStorage(): FavoritesStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readGuestFavorites(
  storage: FavoritesStorage | null | undefined,
  validSlugs?: Iterable<string> | null,
): string[] {
  if (!storage) return [];
  let raw: string | null = null;
  try {
    raw = storage.getItem(GUEST_FAVORITES_KEY);
  } catch {
    return [];
  }
  return parseGuestFavorites(raw, validSlugs);
}

/**
 * Persist the normalized list. An empty list removes the key completely so a
 * later sign-in does not treat `[]` as something to merge, and a reload cannot
 * resurrect removed favorites from a stale array.
 */
export function writeGuestFavorites(
  storage: FavoritesStorage | null | undefined,
  slugs: Iterable<unknown>,
  validSlugs?: Iterable<string> | null,
): string[] {
  const next = normalizeFavoriteSlugs(slugs, validSlugs);
  if (!storage) return next;
  try {
    if (next.length === 0) storage.removeItem(GUEST_FAVORITES_KEY);
    else storage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or blocked; the in-memory list still works.
  }
  return next;
}

export function clearGuestFavorites(storage: FavoritesStorage | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(GUEST_FAVORITES_KEY);
  } catch {
    // Nothing useful can be done if storage rejects the removal.
  }
}

export function toggleGuestFavorite(
  slugs: readonly string[],
  slug: string,
  validSlugs?: Iterable<string> | null,
): string[] {
  const current = normalizeFavoriteSlugs(slugs, validSlugs);
  const allowed = allowedSet(validSlugs);
  if (!SLUG_RE.test(slug) || (allowed && !allowed.has(slug))) return current;
  if (current.includes(slug)) return current.filter((item) => item !== slug);
  return [slug, ...current];
}

export function addGuestFavorite(
  slugs: readonly string[],
  slug: string,
  validSlugs?: Iterable<string> | null,
): string[] {
  const current = normalizeFavoriteSlugs(slugs, validSlugs);
  const allowed = allowedSet(validSlugs);
  if (!SLUG_RE.test(slug) || (allowed && !allowed.has(slug))) return current;
  return current.includes(slug) ? current : [slug, ...current];
}

/**
 * Union a server list with newly merged guest slugs.
 *
 * Server order wins for entries already stored; guest-only entries are appended
 * after so the merge is deterministic and idempotent.
 */
export function mergeFavoriteSlugs(
  serverSlugs: readonly string[],
  extraSlugs: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const slug of [...serverSlugs, ...extraSlugs]) {
    if (typeof slug !== "string" || !SLUG_RE.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
  }
  return out;
}
