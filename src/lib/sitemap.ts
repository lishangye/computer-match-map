import type { Contest } from "../data/types.ts";

/**
 * Static + public-detail paths emitted into `/sitemap.xml`.
 *
 * Pure so a unit test can pin that the archive index is discoverable without
 * needing a server; the route handler only adds alternates and lastmod.
 */
export function sitemapPaths(contests: readonly Pick<Contest, "slug">[]): string[] {
  return [
    "/",
    "/contest",
    "/calendar",
    "/archive",
    "/about",
    "/closing-soon",
    "/teams",
    "/ai",
    "/cash-prizes",
    "/online",
    "/open-to-all",
    "/sources",
    ...contests.map((contest) => `/contest/${contest.slug}`),
  ];
}
