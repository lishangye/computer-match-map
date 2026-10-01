import { createFileRoute } from "@tanstack/react-router";
import { auditAgent, corsHeaders, corsPreflight, jsonError, jsonOk, requireAgentAuth } from "@/lib/agent/auth.server";
import { agentNote, agentSaveNote, isSlug, requireUserScope } from "@/lib/agent/personal.server";

/** Bound body length. Mirrors the web form's 500-char cap. */
const MAX_BODY = 500;

/**
 * `/api/agent/v1/notes/$slug` — one private note.
 *
 * Reachable only by a token bound to a reader. The admin console deliberately
 * does not read this table: the note is written for one person, and surfacing it
 * to the operator would turn a private scratchpad into surveillance.
 */
export const Route = createFileRoute("/api/agent/v1/notes/$slug")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request, params }) => {
        const gate = await requireAgentAuth(request, "contests:read");
        if ("response" in gate) return gate.response;
        const scope = requireUserScope(gate.auth);
        if (!scope.ok) return jsonError(scope.status, scope.code, scope.message, corsHeaders(request));
        if (!isSlug(params.slug)) return jsonError(400, "bad_request", "Invalid slug", corsHeaders(request));
        return jsonOk({ slug: params.slug, body: await agentNote(scope.userId, params.slug) }, { request });
      },
      /** An empty body DELETES the note, matching the web form's clear action. */
      PUT: async ({ request, params }) => {
        const gate = await requireAgentAuth(request, "contests:write");
        if ("response" in gate) return gate.response;
        const scope = requireUserScope(gate.auth);
        if (!scope.ok) return jsonError(scope.status, scope.code, scope.message, corsHeaders(request));
        if (!isSlug(params.slug)) return jsonError(400, "bad_request", "Invalid slug", corsHeaders(request));
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonError(400, "bad_request", "Invalid JSON body", corsHeaders(request));
        }
        const text =
          typeof (body as { body?: unknown })?.body === "string"
            ? (body as { body: string }).body.trim().slice(0, MAX_BODY)
            : "";
        try {
          await agentSaveNote(scope.userId, params.slug, text);
        } catch (err) {
          return jsonError(404, "not_found", err instanceof Error ? err.message : "Contest not found", corsHeaders(request));
        }
        await auditAgent(
          gate.auth,
          "agent.notes.save",
          params.slug,
          { user_id: scope.userId, cleared: !text },
          request,
        );
        return jsonOk({ slug: params.slug, body: text }, { request });
      },
    },
  },
});
