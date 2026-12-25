// Relative import, not `@/`: reached by `node --test` via `feed.test.ts`.
import type { Lang } from "../data/types.ts";
import { dictionary } from "../i18n/dictionary.ts";

/**
 * RSS 2.0 + Atom 1.0 builders for the notice stream.
 *
 * The site already had a machine-readable surface, but its shape was a calendar:
 * `/api/ics` answers "when does this contest run", which is the wrong question
 * for a reader who wants to know "what changed on this site". Announcements had
 * no feed at all, and they were also absent from the sitemap, so a reader had no
 * way to hear about anything short of loading the home page.
 *
 * Both formats are generated from one item list so they cannot disagree about
 * which notices are live or in what order.
 */

export type FeedItem = {
  id: string;
  title: string;
  summary: string;
  /** Absolute URL of the item's page. */
  link: string;
  /** RFC 822 (RSS) / ISO 8601 (Atom) timestamp, both derived from this. */
  date: Date;
};

export type FeedMeta = {
  title: string;
  description: string;
  /** Absolute site origin, no trailing slash. */
  siteUrl: string;
  /** Absolute URL of the feed document itself. */
  feedUrl: string;
  lang: Lang;
  updated: Date;
};

export const FEED_RSS_PATH = "/feed.xml";
export const FEED_ATOM_PATH = "/atom.xml";

/**
 * Feed channel descriptions share the home-page SEO blurb, so the RSS/Atom
 * metadata can never drift into an older contest count or year range than the
 * page it syndicates.
 */
export function feedDescription(lang: Lang): string {
  return dictionary[lang].seo.home.desc;
}

/**
 * Strip characters that would break XML *and* ones that only mangle reading.
 *
 * Control characters are removed outright rather than escaped: XML 1.0 has no
 * representation for them at all, so escaping them produces a document that is
 * well-formed-looking but still rejected by strict parsers. Everything else that
 * matters (`&`, `<`, `>`) is escaped.
 */
function xmlText(value: string): string {
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** CDATA cannot contain `]]>`; split the terminator instead of dropping data. */
function cdata(value: string): string {
  return `<![CDATA[${value.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

/** RFC 822, which RSS 2.0 requires. `toUTCString` emits exactly that shape. */
function rfc822(date: Date): string {
  return date.toUTCString();
}

function isoUtc(date: Date): string {
  return date.toISOString();
}

function atomId(meta: FeedMeta, item: FeedItem): string {
  // Atom requires a globally unique, stable id. A URN built from the link is
  // both stable and unique, and does not invent a tag URI namespace the site
  // does not own.
  return `urn:contest-atlas:notice:${item.id}`;
}

function abs(siteUrl: string, path: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/** RSS 2.0 document. */
export function buildRssFeed(meta: FeedMeta, items: readonly FeedItem[]): string {
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`,
    `<channel>`,
    `<title>${xmlText(meta.title)}</title>`,
    `<link>${xmlText(meta.siteUrl)}</link>`,
    `<description>${xmlText(meta.description)}</description>`,
    `<language>${meta.lang === "zh" ? "zh-CN" : "en"}</language>`,
    `<lastBuildDate>${rfc822(meta.updated)}</lastBuildDate>`,
    // Tells aggregators this document is Atom too, so a reader that prefers it
    // does not have to guess the path.
    `<atom:link href="${xmlText(meta.feedUrl)}" rel="self" type="application/rss+xml"/>`,
  ];
  for (const item of items) {
    parts.push(
      `<item>`,
      `<title>${xmlText(item.title)}</title>`,
      `<link>${xmlText(item.link)}</link>`,
      `<guid isPermaLink="false">${xmlText(item.id)}</guid>`,
      `<pubDate>${rfc822(item.date)}</pubDate>`,
      `<description>${cdata(item.summary)}</description>`,
      `</item>`,
    );
  }
  parts.push(`</channel>`, `</rss>`);
  return `${parts.join("\n")}\n`;
}

/** Atom 1.0 document. */
export function buildAtomFeed(meta: FeedMeta, items: readonly FeedItem[]): string {
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${meta.lang === "zh" ? "zh-CN" : "en"}">`,
    `<title>${xmlText(meta.title)}</title>`,
    `<subtitle>${xmlText(meta.description)}</subtitle>`,
    `<id>${xmlText(abs(meta.siteUrl, "/"))}</id>`,
    `<link rel="alternate" type="text/html" href="${xmlText(meta.siteUrl)}"/>`,
    `<link rel="self" type="application/atom+xml" href="${xmlText(abs(meta.siteUrl, FEED_ATOM_PATH))}"/>`,
    `<updated>${isoUtc(meta.updated)}</updated>`,
  ];
  for (const item of items) {
    parts.push(
      `<entry>`,
      `<title>${xmlText(item.title)}</title>`,
      `<id>${xmlText(atomId(meta, item))}</id>`,
      `<link rel="alternate" type="text/html" href="${xmlText(item.link)}"/>`,
      `<updated>${isoUtc(item.date)}</updated>`,
      `<published>${isoUtc(item.date)}</published>`,
      `<summary type="text">${xmlText(item.summary)}</summary>`,
      `</entry>`,
    );
  }
  parts.push(`</feed>`);
  return `${parts.join("\n")}\n`;
}

/** `application/rss+xml; charset=utf-8` — a charset is required for XML. */
export const RSS_CONTENT_TYPE = 'application/rss+xml; charset="utf-8"';
export const ATOM_CONTENT_TYPE = 'application/atom+xml; charset="utf-8"';
