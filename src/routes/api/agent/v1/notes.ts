import { createFileRoute } from "@tanstack/react-router";
import { corsHeaders, corsPreflight, jsonError, jsonOk, requireAgentAuth } from "@/lib/agent/auth.server";
import { agentListNotes, requireUserScope } from "@/lib/agent/personal.server";

/**
 * `/api/agent/v1/notes` — every private note for the bound reader.
 *
 * These are the reader's own working notes ("deadline is the 20th", "ask about
 * the team"), not site data, which is why the route is user-scoped and why the
 * admin console deliberately does not read this table.
 */
export const Route = createFileRoute("/api/agent/v1/notes")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request }) => {
        const gate = await requireAgentAuth(request, "contests:read");
        if ("response" in gate) return gate.response;
        const scope = requireUserScope(gate.auth);
        if (!scope.ok) return jsonError(scope.status, scope.code, scope.message, corsHeaders(request));
        const items = await agentListNotes(scope.userId);
        return jsonOk({ items, count: items.length }, { request });
      },
    },
  },
});
