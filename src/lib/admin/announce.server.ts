import { dispatchAgentWebhook } from "@/lib/agent/webhook.server";
import { listApiTokens } from "@/lib/agent/auth.server";
import { toPublicContest, type StoredContest } from "@/lib/contests-store.server";
import type { FieldChange } from "@/lib/admin/contest-diff";
import { requestOrigin } from "@/lib/site.server";

/**
 * One write path → every downstream subscriber.
 *
 * This module exists because the write had two paths and the notifications had
 * none. The Agent API dispatched a `contest.updated` webhook; the admin console
 * — the path a human actually uses, and the one that fat-fingers a date — did
 * not. An external consumer watching the feed therefore saw every machine edit
 * and no human edits, and the delivery log looked healthy because nothing had
 * ever been attempted. Same for the readers who saved the contest: nobody was
 * told their dates moved.
 *
 * Both callers now go through here, so adding a third write path without
 * announcing it is the only way to reintroduce the gap.
 *
 * Every step is best-effort and awaited only because a caller may want the
 * counts for its audit detail. Nothing here can fail a write that has already
 * committed.
 */

export type AnnounceResult = {
  webhooks: { attempted: number; delivered: number };
  mail: { attempted: number; delivered: number; reason: string };
};

/** Webhook fan-out is bounded: a write must not fan out unboundedly. */
const MAX_WEBHOOK_TARGETS = 50;

export async function announceContestWrite(
  contest: StoredContest,
  changes: readonly FieldChange[],
  event: "contest.created" | "contest.updated" | "contest.deleted",
  /** A single token, when the write came in through that token's own API call. */
  onlyToken?: { id: string; webhookUrl: string | null } | null,
): Promise<AnnounceResult> {
  const empty: AnnounceResult = {
    webhooks: { attempted: 0, delivered: 0 },
    mail: { attempted: 0, delivered: 0, reason: "no-changes" },
  };

  // --- webhooks -------------------------------------------------------------
  let attempted = 0;
  let delivered = 0;
  try {
    const targets = onlyToken
      ? [onlyToken]
      : (await listApiTokens(MAX_WEBHOOK_TARGETS, 0)).filter(
          (row) => !row.revokedAt && row.webhookUrl && row.scopes.includes("contests:write"),
        );
    for (const row of targets) {
      if (!row.webhookUrl) continue;
      attempted += 1;
      const result = await dispatchAgentWebhook({
        url: row.webhookUrl,
        tokenId: row.id,
        event,
        slug: contest.slug,
        payload: { ...toPublicContest(contest) },
      });
      if (result.ok) delivered += 1;
    }
  } catch (err) {
    console.error("[announce] webhook fan-out failed:", err);
  }

  // --- reader mail ----------------------------------------------------------
  let mail = empty.mail;
  try {
    const { notifyContestChanged } = await import("@/lib/notify.server");
    const outcome = await notifyContestChanged({
      slug: contest.slug,
      nameZh: contest.name_zh,
      nameEn: contest.name_en,
      changes,
      siteUrl: requestOrigin(),
    });
    mail = { attempted: outcome.attempted, delivered: outcome.delivered, reason: outcome.reason };
  } catch (err) {
    console.error("[announce] reader notification failed:", err);
    mail = { attempted: 0, delivered: 0, reason: "error" };
  }

  return { webhooks: { attempted, delivered }, mail };
}
