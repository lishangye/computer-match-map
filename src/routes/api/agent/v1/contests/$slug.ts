import { createFileRoute } from "@tanstack/react-router";
import {
  auditAgent,
  corsPreflight,
  jsonError,
  jsonOk,
  requireAgentAuth,
} from "@/lib/agent/auth.server";
import {
  getBySlug,
  remove,
  SLUG_RE,
  toPublicContest,
  upsertBySlug,
  update,
  validateContestInput,
} from "@/lib/contests-store.server";
import { dispatchAgentWebhook } from "@/lib/agent/webhook.server";

export const Route = createFileRoute("/api/agent/v1/contests/$slug")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => corsPreflight(request),
      GET: async ({ request, params }) => {
        const gate = await requireAgentAuth(request, "contests:read");
        if ("response" in gate) return gate.response;
        const slug = params.slug;
        if (!SLUG_RE.test(slug)) return jsonError(400, "bad_request", "Invalid slug");
        const url = new URL(request.url);
        const includeHidden = url.searchParams.get("include_hidden") === "1" ||
          url.searchParams.get("include_hidden") === "true";
        const row = await getBySlug(slug, { includeHidden: true });
        if (!row || (row.hidden && !includeHidden)) {
          return jsonError(404, "not_found", "Contest not found");
        }
        return jsonOk(
          {
            ...toPublicContest(row),
            hidden: row.hidden,
            note_zh: row.note_zh,
            note_en: row.note_en,
            updated_at: row.updated_at,
          },
          { request },
        );
      },
      PUT: async ({ request, params }) => {
        const gate = await requireAgentAuth(request, "contests:write");
        if ("response" in gate) return gate.response;
        const slug = params.slug;
        if (!SLUG_RE.test(slug)) return jsonError(400, "bad_request", "Invalid slug");
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonError(400, "bad_request", "Invalid JSON body");
        }
        try {
          const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
          const existing = await getBySlug(slug, { includeHidden: true });
          // Existing row: partial merge. Missing row: full create document required.
          const input = existing
            ? validateContestInput(
                { ...raw, slug: typeof raw.slug === "string" ? raw.slug : slug },
                { partial: true },
              )
            : validateContestInput({ ...raw, slug: typeof raw.slug === "string" ? raw.slug : slug });
          if (existing && input.slug && input.slug !== slug) {
            const updated = await update(slug, input, gate.auth.actorId);
            await auditAgent(gate.auth, "agent.contests.update", updated.slug, { upsert: false }, request);
            const hook = await dispatchAgentWebhook({
              url: gate.auth.webhookUrl,
              tokenId: gate.auth.tokenId,
              event: "contest.updated",
              slug: updated.slug,
              payload: { ...toPublicContest(updated) },
            });
            return jsonOk(
              {
                ...toPublicContest(updated),
                hidden: updated.hidden,
                note_zh: updated.note_zh,
                note_en: updated.note_en,
                created: false,
                webhook: hook,
              },
              { request },
            );
          }
          const { contest, created } = await upsertBySlug(slug, { ...input, slug }, gate.auth.actorId);
          await auditAgent(
            gate.auth,
            created ? "agent.contests.create" : "agent.contests.update",
            contest.slug,
            { upsert: true, created },
            request,
          );
          const hook = await dispatchAgentWebhook({
            url: gate.auth.webhookUrl,
            tokenId: gate.auth.tokenId,
            event: created ? "contest.created" : "contest.updated",
            slug: contest.slug,
            payload: { ...toPublicContest(contest) },
          });
          return jsonOk(
            {
              ...toPublicContest(contest),
              hidden: contest.hidden,
              note_zh: contest.note_zh,
              note_en: contest.note_en,
              created,
              webhook: hook,
            },
            { status: created ? 201 : 200, request },
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : "Error";
          const status =
            message === "Not found" ? 404 : message === "Slug exists" || message === "Id exists" ? 409 : 400;
          return jsonError(
            status,
            status === 404 ? "not_found" : status === 409 ? "conflict" : "bad_request",
            message,
          );
        }
      },
      DELETE: async ({ request, params }) => {
        const gate = await requireAgentAuth(request, "contests:write");
        if ("response" in gate) return gate.response;
        const slug = params.slug;
        if (!SLUG_RE.test(slug)) return jsonError(400, "bad_request", "Invalid slug");
        const ok = await remove(slug);
        if (!ok) return jsonError(404, "not_found", "Contest not found");
        await auditAgent(gate.auth, "agent.contests.delete", slug, undefined, request);
        const hook = await dispatchAgentWebhook({
          url: gate.auth.webhookUrl,
          tokenId: gate.auth.tokenId,
          event: "contest.deleted",
          slug,
          payload: { slug, deleted: true },
        });
        return jsonOk({ deleted: true, slug, webhook: hook }, { request });
      },
    },
  },
});
