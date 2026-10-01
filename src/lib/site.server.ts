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

export function requestOrigin(): string {
  try {
    return getRequestUrl({ xForwardedHost: true, xForwardedProto: true }).origin;
  } catch {
    // No request context (e.g. called during a background render). `site.ts`
    // substitutes its invalid-host fallback rather than emitting a wrong origin.
    return "";
  }
}
