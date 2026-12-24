import type { Contest } from "../data/types.ts";

/**
 * Which catalog the public pages paint.
 *
 * The database is the schedule after the first seed. The static file is only
 * the stand-in when that read failed. An empty array is a real answer (every
 * contest hidden), not a cue to paint the seed — painting the seed and then
 * correcting it after hydration is how a registration deadline from last
 * season stays in the server HTML.
 */
export function catalogForRender(
  store: Contest[] | null | undefined,
  seed: Contest[],
): { catalog: Contest[]; fromStore: boolean } {
  if (Array.isArray(store)) return { catalog: store, fromStore: true };
  return { catalog: seed, fromStore: false };
}

/**
 * A failed refresh must not replace a catalog we already loaded from the
 * store with the seed. That swap is what hides an update that the API just
 * confirmed.
 */
export function catalogAfterRefreshFailure(
  current: Contest[],
  fromStore: boolean,
  seed: Contest[],
): Contest[] {
  return fromStore ? current : seed;
}

/**
 * Detail pages already load the database row for the document head. The body
 * uses that row, and only then the catalog. The seed copy inside the catalog
 * is not allowed to win over the row the loader just read.
 */
export function contestForDetail(
  loaded: Contest | null | undefined,
  catalog: Contest[],
  slug: string,
): Contest | undefined {
  if (loaded && loaded.slug === slug) return loaded;
  return catalog.find((item) => item.slug === slug);
}
