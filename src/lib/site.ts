/**
 * Absolute URLs for the things crawlers need — canonical links, hreflang
 * pairs, sitemap entries, JSON-LD `url` fields.
 *
 * They all have to be absolute: a relative `canonical` is legal but ignored by
 * most crawlers, and `hreflang` is rejected outright without one.
 *
 * This module is deliberately free of imports. It is reached from `seo.ts`,
 * which route `head()` calls on both the server and the client, so a static
 * `import { getRequestUrl }` here would pull a server-only module into the
 * browser bundle — and `@tanstack/start-plugin-core`'s import protection rejects
 * that at build time even though the dev server serves it without complaint.
 * The origin is resolved on the server in `site.server.ts` and handed in
 * through a route loader; see `seoOriginLoader`.
 */

/**
 * Fallback only used when no origin was supplied and there is no browser.
 * A visibly invalid host is better than a plausible-but-wrong one being indexed.
 */
const FALLBACK_ORIGIN = "https://contest-atlas.invalid";

function resolve(provided: string | undefined): string {
  if (provided) return provided;
  if (typeof window !== "undefined") return window.location.origin;
  return FALLBACK_ORIGIN;
}

/**
 * Join a path onto the origin such that the result can never leave it.
 *
 * `new URL(path, base)` treats its first argument as a URL, not a path, so three
 * inputs escape the origin: a leading `//host` is protocol-relative, a full
 * `https://host` wins outright, and — the subtle one — collapsing `..` segments
 * can move a *middle* `//` to the front, where it becomes an authority again.
 * All three were reachable here, because the detail page builds `path` from a
 * route param: `/contest/..%2F..%2F%2Fevil.example` put the canonical and the
 * whole `hreflang` set on an attacker's host.
 *
 * So: normalise the input into a plain path, then reassemble the string from
 * `base.origin` rather than trusting the parsed URL. Rebuilding is what
 * actually guarantees the host; everything else is tidying.
 */
function withOrigin(path: string, origin: string | undefined): string {
  const base = new URL(`${resolve(origin)}/`);
  const asPath = path
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+/, "");
  const parsed = new URL(`/${asPath}`, base);
  return `${base.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Absolute URL for an app path, with any query string removed.
 *
 * Query params describe a view of the same page, and a canonical that carried
 * them would split one page's ranking across every filter combination. The
 * language alternates are the deliberate exception — they build on
 * `withOrigin` instead, since `?lang=zh` is the whole point of the pair.
 */
export function absoluteUrl(path: string, origin?: string): string {
  return withOrigin(path.split("?")[0]!.split("#")[0]!, origin);
}

/** The `zh` / `en` pair of alternate URLs for a path; `en` is the bare default. */
export function alternates(path: string, origin?: string): { zh: string; en: string } {
  const en = absoluteUrl(path, origin);
  const zh = withOrigin(`${path}${path.includes("?") ? "&" : "?"}lang=zh`, origin);
  return { zh, en };
}
