import { createFileRoute } from "@tanstack/react-router";
import { listNotices } from "@/lib/atlas.functions";
import { buildAtomFeed, buildRssFeed, feedDescription, type FeedItem, type FeedMeta } from "@/lib/feed";
import { requestOrigin } from "@/lib/site.server";
import { dictionary } from "@/i18n/dictionary";

/**
 * Machine-readable announcement stream: `/feed.xml` (RSS 2.0) and `/atom.xml`.
 *
 * The site had exactly one machine-readable surface, `/api/ics`, and its shape
 * was a calendar: it answers "when does this contest run". That is the wrong
 * question for a reader who wants to know "what changed here", and notices had
 * no feed at all — nor were they in the sitemap, since a notice is not a page.
 * So a reader who wanted to follow the site had to load the home page and hope.
 *
 * Both formats are generated from one item list (`lib/feed.ts`) so they cannot
 * disagree about which notices are live or in what order. Items link to
 * `/#notice-<id>`, which is where the notice actually renders: a feed whose
 * links 404 is worse than no feed.
 *
 * The RSS body is shared with `/feed.xml`; this route exists because a
 * non-trivial share of feed readers prefer Atom and will not probe for it.
 */

async function feedPayload(lang: "zh" | "en", format: "rss" | "atom") {
  const origin = requestOrigin();
  // `includeExpired: false` — a feed that keeps serving a passed deadline is a
  // feed readers unsubscribe from.
  const notices = await listNotices({ data: { limit: 30 } });
  const items: FeedItem[] = notices.map((notice) => ({
    id: `notice-${notice.id}`,
    title: lang === "zh" ? notice.titleZh : notice.titleEn,
    summary: lang === "zh" ? notice.bodyZh : notice.bodyEn,
    link: `${origin.replace(/\/+$/, "")}/#notice-${notice.id}`,
    date: new Date(notice.createdAt),
  }));
  const updated = notices[0] ? new Date(notices[0].createdAt) : new Date();
  const copy = dictionary[lang];
  const meta: FeedMeta = {
    title: `${copy.siteName} · ${lang === "zh" ? "公告" : "Notices"}`,
    description: feedDescription(lang),
    siteUrl: origin,
    feedUrl: `${origin.replace(/\/+$/, "")}/${format === "rss" ? "feed.xml" : "atom.xml"}`,
    lang,
    updated,
  };
  return { body: format === "rss" ? buildRssFeed(meta, items) : buildAtomFeed(meta, items), origin };
}

/** A feed reader refetches far more than a browser, and the content changes only on publish. */
const FEED_CACHE = "public, max-age=900";

export const Route = createFileRoute("/feed.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const lang = url.searchParams.get("lang") === "zh" ? "zh" : "en";
        const { body, origin } = await feedPayload(lang, "rss");
        return new Response(body, {
          headers: {
            "content-type": 'application/rss+xml; charset="utf-8"',
            "cache-control": FEED_CACHE,
            "x-site-origin": origin,
          },
        });
      },
    },
  },
});
