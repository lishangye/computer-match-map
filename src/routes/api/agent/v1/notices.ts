import { createFileRoute } from "@tanstack/react-router";
import { corsHeaders, corsPreflight, jsonError, jsonOk, requireAgentAuth } from "@/lib/agent/auth.server";
import { agentListNotices } from "@/lib/agent/personal.server";

/** Bounded so one request cannot pull the whole table. */
const MAX_LIMIT = 50;

/**
 * `/api/agent/v1/notices` — live site announcements, as JSON.
 *
 * The feed endpoints (`/feed.xml`, `/atom.xml`) are the human-facing shape;
 * this is the same data for a program. It applies the same filter — active and
 * not past `expires_at` — so an agent cannot see a notice the home page has
 * already retired, which would make the API a way around the lifecycle the
 * console added.
 */
export const Route = createFileRoute("/api/agent/v1/notices")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request }) => {
        const gate = await requireAgentAuth(request, "notices:read");
        if ("response" in gate) return gate.response;
        const raw = new URL(request.url).searchParams.get("limit");
        const parsed = raw === null ? 20 : Number(raw);
        if (!Number.isFinite(parsed) || parsed < 1) {
          return jsonError(400, "bad_request", "limit must be a positive number", corsHeaders(request));
        }
        const items = await agentListNotices(Math.min(MAX_LIMIT, Math.round(parsed)));
        return jsonOk({ items, count: items.length }, { request });
      },
    },
  },
});
