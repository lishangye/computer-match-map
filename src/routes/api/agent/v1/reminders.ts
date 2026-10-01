import { createFileRoute } from "@tanstack/react-router";
import { corsHeaders, corsPreflight, jsonError, jsonOk, requireAgentAuth } from "@/lib/agent/auth.server";
import { agentReminders, requireUserScope } from "@/lib/agent/personal.server";

/**
 * `/api/agent/v1/reminders` — upcoming registration deadlines and start dates.
 *
 * The site's premise is "don't miss a registration deadline" and the only
 * machine-readable answer used to be an ICS file, which an agent has to parse.
 * This returns the same rows the on-site panel shows, already ranked.
 *
 * `?scope=saved` (the default) narrows to the bound reader's saved contests;
 * `?scope=all` returns every contest's deadlines and is available to an unbound
 * token, because deadlines are derived from the public catalog and contain
 * nothing private.
 */
export const Route = createFileRoute("/api/agent/v1/reminders")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request }) => {
        const gate = await requireAgentAuth(request, "reminders:read");
        if ("response" in gate) return gate.response;
        const url = new URL(request.url);
        const scopeParam = url.searchParams.get("scope");
        const scope: "all" | "saved" = scopeParam === "all" ? "all" : "saved";
        if (scope === "saved" && !gate.auth.userId) {
          const denied = requireUserScope(gate.auth);
          if (!denied.ok) {
            return jsonError(
              denied.status,
              denied.code,
              `${denied.message} Use ?scope=all for the public list.`,
              corsHeaders(request),
            );
          }
        }
        const lang = url.searchParams.get("lang") === "en" ? "en" : "zh";
        const leadRaw = url.searchParams.get("lead_days");
        let leadDays: number | null = null;
        if (leadRaw !== null) {
          const parsed = Number(leadRaw);
          if (!Number.isFinite(parsed)) {
            return jsonError(400, "bad_request", "lead_days must be a number", corsHeaders(request));
          }
          const { clampLeadDays } = await import("@/lib/reminders");
          leadDays = clampLeadDays(parsed);
        }
        const payload = await agentReminders({ userId: gate.auth.userId, scope, leadDays, lang });
        return jsonOk({ ...payload, scope }, { request });
      },
    },
  },
});
