/**
 * The public origin of the current request, read on the server.
 *
 * Behind Vercel the `Host` header alone reports the internal deployment name,
 * so `x-forwarded-host` / `x-forwarded-proto` are what actually carry the public
 * one — without them every canonical and hreflang in the SSR HTML points at a
 * hostname nobody can visit.
 *
 * Kept out of `site.ts` on purpose: that module is bundled for the browser too,
 * and a static import of this one fails the build.
 */
import { getRequestUrl } from "@tanstack/react-start/server";
import { env } from "@/lib/env.server";

export function requestOrigin(): string {
  // An explicit, operator-set origin wins over anything the request says.
  //
  // Without it the only source is `x-forwarded-host`, which is a **client-controlled
  // header** on any deployment that does not overwrite it at the edge. That value is
  // written verbatim into every canonical URL, every `hreflang`, the sitemap, and —
  // since the announcement feeds were added — the feeds' `rel=self` and every item
  // link. A reader's feed client *follows* those addresses, so poisoning them is worse
  // than poisoning a canonical tag: the client is redirected to whoever chose the host.
  //
  // Setting `ATLAS_PUBLIC_ORIGIN` to the site's real address closes it outright and
  // is the recommended production configuration. Unset, behaviour is unchanged —
  // see `docs/deployment.md`.
  const configured = env("ATLAS_PUBLIC_ORIGIN")?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  try {
    return getRequestUrl({ xForwardedHost: true, xForwardedProto: true }).origin;
  } catch {
    // No request context (e.g. called during a background render). `site.ts`
    // substitutes its invalid-host fallback rather than emitting a wrong origin.
    return "";
  }
}
