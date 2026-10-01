import { createFileRoute } from "@tanstack/react-router";
import { auditAgent, corsHeaders, corsPreflight, jsonError, jsonOk, requireAgentAuth } from "@/lib/agent/auth.server";
import { agentAddFavorite, agentFavorites, agentRemoveFavorite, isSlug, requireUserScope } from "@/lib/agent/personal.server";

/**
 * `/api/agent/v1/favorites` — the bound reader's saved list.
 *
 * Added because the Agent API could read the catalog but not the one thing a
 * reader creates. Syncing a saved list previously meant scraping the account
 * page, which is exactly the kind of integration the API exists to replace.
 *
 * Reachable only by a token bound to a user; see `personal.server.ts`.
 */
export const Route = createFileRoute("/api/agent/v1/favorites")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request }) => {
        const gate = await requireAgentAuth(request, "contests:read");
        if ("response" in gate) return gate.response;
        const scope = requireUserScope(gate.auth);
        if (!scope.ok) return jsonError(scope.status, scope.code, scope.message, corsHeaders(request));
        const items = await agentFavorites(scope.userId);
        return jsonOk({ items, count: items.length, user_id: scope.userId }, { request });
      },
      /** Idempotent: re-running a sync must not toggle anything off. */
      POST: async ({ request }) => {
        const gate = await requireAgentAuth(request, "contests:write");
        if ("response" in gate) return gate.response;
        const scope = requireUserScope(gate.auth);
        if (!scope.ok) return jsonError(scope.status, scope.code, scope.message, corsHeaders(request));
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonError(400, "bad_request", "Invalid JSON body", corsHeaders(request));
        }
        const slug = (body as { slug?: unknown } | null)?.slug;
        if (!isSlug(slug)) return jsonError(400, "bad_request", "Invalid or missing slug", corsHeaders(request));
        const known = await agentAddFavorite(scope.userId, slug);
        if (!known) return jsonError(404, "not_found", "Contest not found", corsHeaders(request));
        await auditAgent(gate.auth, "agent.favorites.add", slug, { user_id: scope.userId }, request);
        return jsonOk({ slug, favorited: true }, { status: 201, request });
      },
      DELETE: async ({ request }) => {
        const gate = await requireAgentAuth(request, "contests:write");
        if ("response" in gate) return gate.response;
        const scope = requireUserScope(gate.auth);
        if (!scope.ok) return jsonError(scope.status, scope.code, scope.message, corsHeaders(request));
        const slug = new URL(request.url).searchParams.get("slug");
        if (!isSlug(slug)) return jsonError(400, "bad_request", "Invalid or missing slug", corsHeaders(request));
        const removed = await agentRemoveFavorite(scope.userId, slug);
        if (!removed) return jsonError(404, "not_found", "Not in the saved list", corsHeaders(request));
        await auditAgent(gate.auth, "agent.favorites.remove", slug, { user_id: scope.userId }, request);
        return jsonOk({ slug, favorited: false }, { request });
      },
    },
  },
});
