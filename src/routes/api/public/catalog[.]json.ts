import { createFileRoute } from "@tanstack/react-router";
import { listPublicContests } from "@/lib/admin/console.functions";
import { buildPublicCatalog, parsePublicCatalogQuery } from "@/lib/public-catalog";

/**
 * `/api/public/catalog.json` — slim, anonymous, CORS-open read of the live
 * public contest catalog for AI agents (Tabbit skills and similar clients).
 *
 * Unlike `/api/agent/v1/*` this endpoint needs no Bearer token and returns a
 * flat, pre-projected item list (~10–20 KB instead of ~200–300 KB HTML), so a
 * browser-based agent can fetch it directly in one request. All filtering and
 * sorting is delegated to the same `filterContests` used by `/contest`, so the
 * endpoint can never disagree with the site about what is public or live.
 *
 * Query (all optional; unknown values are ignored rather than rejected):
 *   `lang=zh|en`               language for name/short text (default zh)
 *   `q=<text>`                 keyword search (same tokenizer as site search)
 *   `category=oi|algorithm|ctf|systems|dev|online|ai`
 *   `status=upcoming|open|ongoing|periodic`   (ended contests are never returned)
 *   `audience=middle|college|open`
 *   `venue=online|onsite|hybrid`
 *   `minPrize=<usd>`           minimum structured cash prize
 *   `closingDays=<n>`          actionable deadline within 0..n days (alias: `days`)
 *   `sort=start|deadline|prize|hot|relevance`
 *   `limit=<1..200>`           default 30
 *
 * Envelope: `{ ok, generatedAt, today, lang, query, count, total, items[] }`.
 * Empty matches return HTTP 200 with `items: []`. A catalog read failure
 * returns HTTP 503 with `{ ok: false, items: [], error: "catalog_unavailable" }`
 * so clients can fall back to the HTML pages without special-casing.
 */
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "content-type",
} as const;

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  // Public read-only data: let the CDN serve the same snapshot briefly.
  "cache-control": "public, max-age=300, s-maxage=600",
  ...CORS_HEADERS,
} as const;

export const Route = createFileRoute("/api/public/catalog.json")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const query = parsePublicCatalogQuery(url.searchParams);
        try {
          const contests = await listPublicContests();
          const body = buildPublicCatalog(contests, query);
          return new Response(JSON.stringify(body), { status: 200, headers: JSON_HEADERS });
        } catch {
          return new Response(
            JSON.stringify({
              ok: false,
              generatedAt: new Date().toISOString(),
              today: null,
              lang: query.lang,
              count: 0,
              total: 0,
              items: [],
              error: "catalog_unavailable",
            }),
            {
              status: 503,
              headers: {
                "content-type": "application/json; charset=utf-8",
                "cache-control": "no-store",
                ...CORS_HEADERS,
              },
            },
          );
        }
      },
    },
  },
});
