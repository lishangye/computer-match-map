import { createFileRoute } from "@tanstack/react-router";
import { corsHeaders, corsPreflight, jsonError, jsonOk, requireAgentAuth } from "@/lib/agent/auth.server";
import { agentSubmitFeedback } from "@/lib/agent/personal.server";
import { FeedbackError } from "@/lib/feedback";

/**
 * `/api/agent/v1/feedback` — file a correction.
 *
 * The catalog is typed by hand from official sites, and the only correction
 * channel was a web form. An agent that notices a moved deadline while syncing
 * the catalog should be able to report it in the same call, rather than
 * dropping the observation.
 *
 * A token bound to a reader files on that reader's behalf; an unbound token
 * files anonymously. Either way the report is attributed to the TOKEN in the
 * audit log, because that is who actually made the call.
 */
export const Route = createFileRoute("/api/agent/v1/feedback")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      POST: async ({ request }) => {
        const gate = await requireAgentAuth(request, "feedback:write");
        if ("response" in gate) return gate.response;
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonError(400, "bad_request", "Invalid JSON body", corsHeaders(request));
        }
        try {
          const id = await agentSubmitFeedback(gate.auth.userId, body, gate.auth.actorId);
          return jsonOk({ id, on_behalf_of: gate.auth.userId }, { status: 201, request });
        } catch (err) {
          // A `FeedbackError` names the field, which is what the caller can act
          // on; anything else is reported opaquely.
          if (err instanceof FeedbackError) {
            return jsonError(400, "bad_request", err.message, corsHeaders(request));
          }
          return jsonError(400, "bad_request", err instanceof Error ? err.message : "Invalid feedback", corsHeaders(request));
        }
      },
    },
  },
});
