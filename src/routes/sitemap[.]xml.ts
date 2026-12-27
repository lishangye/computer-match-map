import { createFileRoute } from "@tanstack/react-router";
import { listPublic, toPublicContest } from "@/lib/contests-store.server";
import { alternates } from "@/lib/site";
import { requestOrigin } from "@/lib/site.server";
import { freshnessOf } from "@/lib/contest";
import { sitemapPaths } from "@/lib/sitemap";

type Entry = { loc: string; lastmod?: string; alternates?: { hreflang: string; href: string }[] };

/**
 * `sitemap.xml` — the only way crawlers discover the 18 contest detail pages
 * that share one static `<title>`.
 *
 * Emits both languages for every entry as `xhtml:link` alternates, matching the
 * `hreflang` pair the page head already advertises; a sitemap that disagreed
 * with the page head would be a signal to distrust one of them.
 */
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const contests = (await listPublic()).map(toPublicContest);
        const origin = requestOrigin();
        const paths = sitemapPaths(contests);

        const entries: Entry[] = paths.map((path) => {
          const { zh, en } = alternates(path, origin);
          return {
            loc: en,
            alternates: [
              { hreflang: "zh-CN", href: zh },
              { hreflang: "en", href: en },
              { hreflang: "x-default", href: en },
            ],
          };
        });

        // Newest data change is the honest lastmod for the catalog index and
        // every page derived from the live public catalog.
        const stamps = contests
          .map((contest) => freshnessOf(contest)?.iso)
          .filter((day): day is string => Boolean(day))
          .sort();
        const catalogLastmod = stamps.at(-1);
        const catalogPaths = new Set([
          "/",
          "/contest",
          "/closing-soon",
          "/ai",
          "/cash-prizes",
          "/online",
          "/open-to-all",
          "/sources",
          "/teams",
        ]);
        if (catalogLastmod) {
          for (const entry of entries) {
            const path = new URL(entry.loc).pathname;
            if (catalogPaths.has(path)) entry.lastmod = catalogLastmod;
          }
        }
        for (const contest of contests) {
          const day = freshnessOf(contest)?.iso;
          if (!day) continue;
          const entry = entries.find((item) => item.loc.endsWith(`/contest/${contest.slug}`));
          if (entry) entry.lastmod = day;
        }

        const body =
          '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
          entries
            .map((entry) => {
              const alts = (entry.alternates ?? [])
                .map((alt) => `    <xhtml:link rel="alternate" hreflang="${alt.hreflang}" href="${alt.href}" />`)
                .join("\n");
              return [
                "  <url>",
                `    <loc>${escapeXml(entry.loc)}</loc>`,
                entry.lastmod ? `    <lastmod>${entry.lastmod}</lastmod>` : "",
                alts,
                "  </url>",
              ]
                .filter(Boolean)
                .join("\n");
            })
            .join("\n") +
          "\n</urlset>\n";

        return new Response(body, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=3600",
            "x-site-origin": origin,
          },
        });
      },
    },
  },
});

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
