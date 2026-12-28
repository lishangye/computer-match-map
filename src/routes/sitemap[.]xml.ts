import { createFileRoute } from "@tanstack/react-router";
import { archiveContests } from "@/lib/archive";
import { listAll, listPublic, toPublicContest } from "@/lib/contests-store.server";
import { todayISO } from "@/lib/contest";
import { requestOrigin } from "@/lib/site.server";
import { buildSitemapXml, sitemapPages, sitemapUrls } from "@/lib/sitemap";
import { publicDataUnavailableResponse } from "@/lib/catalog-load";

/**
 * `sitemap.xml` — one `<url>` entry per language for every canonical,
 * indexable page, each with the complete zh-CN/en/x-default `xhtml:link` set.
 *
 * Only public, non-ended, non-hidden contests and non-empty topic/collection
 * pages are listed. Query filters, tracking parameters, auth/personal pages,
 * admin surfaces and `?lang=en` duplicates never appear; Chinese uses the same
 * canonical `?lang=zh` URL advertised in the page head.
 */
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const today = todayISO();
          const [publicRows, allRows] = await Promise.all([
            listPublic({ today }),
            listAll({ includeHidden: false }),
          ]);
          const contests = publicRows.map(toPublicContest);
          const archive = archiveContests(allRows, today).map(toPublicContest);
          const origin = requestOrigin();
          const pages = sitemapPages(contests, today, archive);
          const body = buildSitemapXml(sitemapUrls(pages, origin));

          return new Response(body, {
            headers: {
              "content-type": "application/xml; charset=utf-8",
              "cache-control": "public, max-age=3600",
              "x-site-origin": origin,
            },
          });
        } catch (error) {
          console.error("[sitemap] public catalog read failed", error);
          return publicDataUnavailableResponse();
        }
      },
    },
  },
});
