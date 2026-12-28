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
 * Normalise an app path to its canonical pathname without query or hash.
 *
 * Query params describe a view (filters, sorting, tracking) rather than a
 * separate document, so they never belong in `canonical` or the sitemap. The
 * language switch is the deliberate exception and is appended by
 * `canonicalUrl`/`alternates` below.
 *
 * `new URL(path, base)` treats its first argument as a URL, not a path, so
 * several inputs could escape the origin: a leading `//host` is
 * protocol-relative, a full `https://host` wins outright, and collapsing `..`
 * segments can move an interior `//` to the front. We strip the scheme and
 * collapse repeated slashes before parsing, then rebuild from `base.origin`
 * rather than trusting the parsed URL. Rebuilding guarantees the host.
 */
function cleanPathname(path: string): string {
  const base = new URL("https://placeholder.invalid/");
  const asPath = path
    .split("?")[0]!
    .split("#")[0]!
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+/, "");
  const parsed = new URL(`/${asPath}`, base);
  return parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
}

function withOrigin(path: string, origin: string | undefined): string {
  const base = new URL(`${resolve(origin)}/`);
  // Preserve a caller-supplied query string (the language alternate is built
  // with `?lang=zh`), but normalise the pathname and never allow the host to
  // change.
  const raw = path;
  const queryIndex = raw.indexOf("?");
  const hashIndex = raw.indexOf("#");
  const end = Math.min(
    queryIndex >= 0 ? queryIndex : raw.length,
    hashIndex >= 0 ? hashIndex : raw.length,
  );
  const rawPath = raw.slice(0, end);
  const rawTail =
    queryIndex >= 0
      ? raw.slice(queryIndex, hashIndex >= 0 && hashIndex > queryIndex ? hashIndex : undefined)
      : "";
  const rawHash = hashIndex >= 0 ? raw.slice(hashIndex) : "";
  const pathname = cleanPathname(rawPath);
  // Re-parse the combined pathname + tail on the base origin so dot-segment
  // traversal in the pathname cannot climb out of the base pathname either.
  const parsed = new URL(`${pathname}${rawTail}`, base);
  const safePathname =
    parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
  return `${base.origin}${safePathname}${parsed.search}${parsed.hash}${rawHash && !parsed.hash ? rawHash : ""}`;
}

/**
 * Absolute URL for an app path, with any query string removed.
 *
 * Query params describe a view of the same page, and a canonical that carried
 * them would split one page's ranking across every filter combination.
 */
export function absoluteUrl(path: string, origin?: string): string {
  return withOrigin(cleanPathname(path), origin);
}

/** The `zh` / `en` pair of alternate URLs for a path; `en` is the bare default. */
export function alternates(path: string, origin?: string): { zh: string; en: string } {
  const pathname = cleanPathname(path);
  const en = withOrigin(pathname, origin);
  const zh = withOrigin(`${pathname === "/" ? "/" : pathname}?lang=zh`, origin);
  return { zh, en };
}

/** Self-referencing canonical URL for one language's version of a path. */
export function canonicalUrl(path: string, lang: "zh" | "en", origin?: string): string {
  const { zh, en } = alternates(path, origin);
  return lang === "zh" ? zh : en;
}

/**
 * Search params that keep a Link on the canonical URL for `lang`.
 *
 * English is the bare default; only Chinese adds `?lang=zh`. Passing
 * `{ lang: "en" }` would create a second, non-canonical URL for every page.
 */
export function langSearch(lang: "zh" | "en"): { lang?: "zh" } {
  return lang === "zh" ? { lang: "zh" } : {};
}
