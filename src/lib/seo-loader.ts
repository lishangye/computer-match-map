/**
 * Shared route loader for SEO head tags.
 *
 * `head()` has no access to the request, so the absolute origin has to arrive
 * through `loaderData`. Every indexable route mounts this so the canonical and
 * hreflang URLs in the SSR HTML are real: a crawler reads that HTML before any
 * JavaScript runs, so an origin resolved on the client would arrive too late.
 *
 * This is a **server function**, not a direct call into `site.server.ts`, and
 * that is a build constraint rather than a style choice: a route module is part
 * of the client bundle graph, and `@tanstack/start-plugin-core`'s import
 * protection rejects a static `*.server.*` import from one — even though the dev
 * server serves it without complaint. The RPC transform is what lets the loader
 * keep running on the server. Routes that already have a loader merge `origin`
 * into their own return value rather than stacking a second one.
 */
import { createServerFn } from "@tanstack/react-start";
import { requestOrigin } from "@/lib/site.server";

export type SeoLoaderData = { origin: string };

export const fetchSiteOrigin = createServerFn({ method: "GET" }).handler(
  async (): Promise<string> => requestOrigin(),
);

export const seoOriginLoader = async (): Promise<SeoLoaderData> => ({
  origin: await fetchSiteOrigin(),
});
