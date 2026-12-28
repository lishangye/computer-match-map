// Relative imports, not `@/`: exercised by `node --test` via `sitemap.test.ts`.
import type { Contest } from "../data/types.ts";
import { buildCollection, COLLECTION_IDS, COLLECTION_PATHS } from "./collections.ts";
import { lastModifiedOf, publicContests, todayISO } from "./contest.ts";
import { alternates } from "./site.ts";
import { buildTopicIndex, categoryTopicPath, yearTopicPath } from "./topics.ts";

export type SitemapPage = { path: string; lastmod?: string };
export type SitemapUrl = {
  loc: string;
  lastmod?: string;
  alternates: { hreflang: string; href: string }[];
};

function newestDay(days: readonly (string | null | undefined)[]): string | undefined {
  const valid = days
    .filter((day): day is string => Boolean(day && /^\d{4}-\d{2}-\d{2}$/.test(day)))
    .sort();
  return valid.at(-1);
}

function pageLastmod(contests: readonly Pick<Contest, "updatedAt" | "verifiedAt">[]): string | undefined {
  return newestDay(contests.map((contest) => lastModifiedOf(contest)));
}

/**
 * Canonical, indexable paths for the sitemap.
 *
 * Existing collection pages remain reachable even when empty, but they are only
 * listed here while they contain real public contests. Category and year topic
 * pages are created from the same live topic index, so no empty or invented
 * calendar years enter the sitemap. Ended/hidden contests never appear because
 * callers pass the public catalog.
 */
export function sitemapPages(
  contests: readonly Contest[],
  today: string = todayISO(),
  archive: readonly Pick<Contest, "updatedAt" | "verifiedAt">[] = [],
): SitemapPage[] {
  const publicList = publicContests(
    contests.filter((contest) => !(contest as Contest & { hidden?: boolean }).hidden),
    today,
  );
  const publicMax = pageLastmod(publicList);
  const pages: SitemapPage[] = [
    { path: "/", lastmod: publicMax },
    { path: "/contest", lastmod: publicMax },
    { path: "/calendar", lastmod: publicMax },
    { path: "/archive", lastmod: pageLastmod(archive) },
    { path: "/about" },
    { path: "/submit" },
    { path: "/teams" },
    { path: "/sources" },
  ];

  for (const id of COLLECTION_IDS) {
    const collection = buildCollection(id, publicList, today);
    if (collection.contests.length === 0) continue;
    pages.push({
      path: COLLECTION_PATHS[id],
      lastmod: pageLastmod(collection.contests),
    });
  }

  const topicIndex = buildTopicIndex(publicList, today);
  for (const category of topicIndex.categories) {
    const related = publicList.filter((contest) => contest.category === category);
    pages.push({
      path: categoryTopicPath(category),
      lastmod: pageLastmod(related),
    });
  }
  for (const year of topicIndex.years) {
    const related = publicList.filter((contest) =>
      contest.season.some((phase) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(phase.start) || !/^\d{4}-\d{2}-\d{2}$/.test(phase.end)) {
          return false;
        }
        return Number(phase.start.slice(0, 4)) <= year && Number(phase.end.slice(0, 4)) >= year;
      }),
    );
    pages.push({
      path: yearTopicPath(year),
      lastmod: pageLastmod(related),
    });
  }

  const seen = new Set<string>();
  for (const contest of publicList) {
    const path = `/contest/${contest.slug}`;
    if (seen.has(path)) continue;
    seen.add(path);
    pages.push({ path, lastmod: lastModifiedOf(contest) ?? undefined });
  }
  return pages;
}

/** Backwards-compatible list of canonical paths (one path per page, both languages share it). */
export function sitemapPaths(
  contests: readonly Contest[],
  today: string = todayISO(),
): string[] {
  return sitemapPages(contests, today).map((page) => page.path);
}

/**
 * Build one `<url>` entry per language for every canonical page. Each entry
 * carries its own URL and the full zh-CN/en/x-default alternate set, including
 * the self-reference Google expects.
 */
export function sitemapUrls(pages: readonly SitemapPage[], origin: string): SitemapUrl[] {
  const urls: SitemapUrl[] = [];
  for (const page of pages) {
    const { zh, en } = alternates(page.path, origin);
    const alternatesList = [
      { hreflang: "zh-CN", href: zh },
      { hreflang: "en", href: en },
      { hreflang: "x-default", href: en },
    ];
    urls.push({ loc: en, lastmod: page.lastmod, alternates: alternatesList });
    urls.push({ loc: zh, lastmod: page.lastmod, alternates: alternatesList });
  }
  return urls;
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildSitemapXml(urls: readonly SitemapUrl[]): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    urls
      .map((url) => {
        const links = url.alternates
          .map(
            (alt) =>
              `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}" />`,
          )
          .join("\n");
        return [
          "  <url>",
          `    <loc>${escapeXml(url.loc)}</loc>`,
          url.lastmod ? `    <lastmod>${escapeXml(url.lastmod)}</lastmod>` : "",
          links,
          "  </url>",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n") +
    "\n</urlset>\n"
  );
}
