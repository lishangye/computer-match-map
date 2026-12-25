import { createFileRoute } from "@tanstack/react-router";
import { listNotices } from "@/lib/atlas.functions";
import { buildAtomFeed, feedDescription, type FeedItem, type FeedMeta } from "@/lib/feed";
import { requestOrigin } from "@/lib/site.server";
import { dictionary } from "@/i18n/dictionary";

/**
 * `/atom.xml` — Atom 1.0 twin of `/feed.xml`.
 *
 * Generated from the same item list and the same `listNotices` filter, so the
 * two documents cannot drift about which notices are live or in what order. See
 * `feed[.]xml.ts` for why the stream exists at all.
 *
 * English content, because the Atom endpoint is the one bilingual readers and
 * aggregators tend to discover, and the notice table carries both.
 */
export const Route = createFileRoute("/atom.xml")({
  server: {
    handlers: {
      GET: async () => {
        const origin = requestOrigin();
        const notices = await listNotices({ data: { limit: 30 } });
        const items: FeedItem[] = notices.map((notice) => ({
          id: `notice-${notice.id}`,
          title: notice.titleEn,
          summary: notice.bodyEn,
          link: `${origin.replace(/\/+$/, "")}/#notice-${notice.id}`,
          date: new Date(notice.createdAt),
        }));
        const copy = dictionary.en;
        const meta: FeedMeta = {
          title: `${copy.siteName} · Notices`,
          description: feedDescription("en"),
          siteUrl: origin,
          feedUrl: `${origin.replace(/\/+$/, "")}/atom.xml`,
          lang: "en",
          updated: notices[0] ? new Date(notices[0].createdAt) : new Date(),
        };
        return new Response(buildAtomFeed(meta, items), {
          headers: {
            "content-type": 'application/atom+xml; charset="utf-8"',
            "cache-control": "public, max-age=900",
            "x-site-origin": origin,
          },
        });
      },
    },
  },
});
