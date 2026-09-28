import { createFileRoute } from "@tanstack/react-router";
import {
  auditAgent,
  corsPreflight,
  jsonError,
  jsonOk,
  requireAgentAuth,
} from "@/lib/agent/auth.server";
import {
  create,
  listAll,
  toPublicContest,
  validateContestInput,
} from "@/lib/contests-store.server";

export const Route = createFileRoute("/api/agent/v1/contests")({
  server: {
    handlers: {
      OPTIONS: async () => corsPreflight(),
      GET: async ({ request }) => {
        const gate = await requireAgentAuth(request, "contests:read");
        if ("response" in gate) return gate.response;
        const url = new URL(request.url);
        const q = url.searchParams.get("q") ?? undefined;
        const category = url.searchParams.get("category") ?? undefined;
        const includeHidden = url.searchParams.get("include_hidden") === "1" ||
          url.searchParams.get("include_hidden") === "true";
        const rows = await listAll({ q, category, includeHidden });
        return jsonOk({
          items: rows.map((row) => ({
            ...toPublicContest(row),
            hidden: row.hidden,
            note_zh: row.note_zh,
            note_en: row.note_en,
            updated_at: row.updated_at,
          })),
          count: rows.length,
        });
      },
      POST: async ({ request }) => {
        const gate = await requireAgentAuth(request, "contests:write");
        if ("response" in gate) return gate.response;
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonError(400, "bad_request", "Invalid JSON body");
        }
        try {
          const input = validateContestInput(body);
          const created = await create(input, gate.auth.actorId);
          await auditAgent(gate.auth, "agent.contests.create", created.slug, { id: created.id }, request);
          return jsonOk(
            {
              ...toPublicContest(created),
              hidden: created.hidden,
              note_zh: created.note_zh,
              note_en: created.note_en,
            },
            { status: 201 },
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : "Error";
          const status = message === "Slug exists" || message === "Id exists" ? 409 : 400;
          return jsonError(status, status === 409 ? "conflict" : "bad_request", message);
        }
      },
    },
  },
});
