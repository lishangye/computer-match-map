import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { feedbackQuotaFor, feedbackRateBucket } from "@/lib/feedback";
import { parseSubmissionInput } from "@/lib/submission";

/**
 * Public anonymous contest submission (`/submit`).
 *
 * Writes into the same `feedback` queue as corrections, with `kind =
 * 'submission'` and the structured fields in `payload` jsonb. Reuses the
 * feedback quota buckets in `agent_rate_limits` (per account when signed in,
 * per address when anonymous) so there is no second spam surface.
 */
function submitterIp(request: Request | undefined): string {
  const headers = request?.headers;
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers?.get("x-real-ip")?.trim() || "unknown";
}

export const submitContest = createServerFn({ method: "POST" })
  .validator(parseSubmissionInput)
  .handler(async ({ data }): Promise<{ id: number; ok: true }> => {
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const { consumeDbQuota } = await import("@/lib/agent/rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const sql = await getSql();
    const user = await getSessionUser();

    const bucket = feedbackRateBucket(user?.id, submitterIp(getRequest()));
    const quota = await consumeDbQuota(bucket, feedbackQuotaFor(user?.id));
    if (!quota.allowed) {
      throw new Error("提交太频繁，请稍后再试 / Too many submissions, please try again later");
    }

    const rows = await sql<{ id: number }>`
      insert into feedback (user_id, kind, contest_slug, body, contact, payload)
      values (
        ${user?.id ?? null}, ${"submission"}, ${null}, ${data.body}, ${data.contact || null},
        ${JSON.stringify(data.payload)}::jsonb
      )
      returning id
    `;
    const id = Number(rows[0]?.id ?? 0);
    await writeAudit({
      actorId: user?.id ?? null,
      action: "feedback.submit",
      targetType: "feedback",
      targetId: String(id),
      detail: {
        kind: "submission",
        category: data.payload.category,
        anonymous: !user,
      },
    });
    return { id, ok: true };
  });
