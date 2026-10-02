import { dispatchAgentWebhook } from "@/lib/agent/webhook.server";
import { listWebhookTargets } from "@/lib/agent/auth.server";
import { createDeadline } from "@/lib/deadline";
import { toPublicContest, type StoredContest } from "@/lib/contests-store.server";
import type { FieldChange } from "@/lib/admin/contest-diff";
import { requestOrigin } from "@/lib/site.server";
import { env } from "@/lib/env.server";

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
  webhooks: { attempted: number; delivered: number; truncated: boolean };
  mail: { attempted: number; delivered: number; reason: string; truncated: boolean };
};

/** Webhook fan-out is bounded: a write must not fan out unboundedly. */
const MAX_WEBHOOK_TARGETS = 50;

/**
 * Wall-clock budget for the whole announcement, in milliseconds.
 *
 * The count caps above say how *many*; they say nothing about how *long*. Each
 * webhook is a real fetch with its own 5s timeout, so 50 targets is up to 250s
 * of awaiting inside a single serverless request. The write is already committed
 * so nothing is lost, but the console returns 504 and an operator who retries
 * cannot tell whether the first attempt partly succeeded.
 *
 * Both loops check this before each unit, and the shortfall is reported as
 * `budget-exhausted` rather than being passed off as a clean sweep. Override with
 * `ATLAS_ANNOUNCE_BUDGET_MS` when the platform's own request timeout is known.
 */
const ANNOUNCE_BUDGET_MS = Number(env("ATLAS_ANNOUNCE_BUDGET_MS") ?? 8000);

export async function announceContestWrite(
  contest: StoredContest,
  changes: readonly FieldChange[],
  event: "contest.created" | "contest.updated" | "contest.deleted",
  /** A single token, when the write came in through that token's own API call. */
  onlyToken?: { id: string; webhookUrl: string | null } | null,
): Promise<AnnounceResult> {
  const empty: AnnounceResult = {
    webhooks: { attempted: 0, delivered: 0, truncated: false },
    mail: { attempted: 0, delivered: 0, reason: "no-changes", truncated: false },
  };

  const budget = createDeadline(ANNOUNCE_BUDGET_MS);

  // --- webhooks -------------------------------------------------------------
  let attempted = 0;
  let delivered = 0;
  let webhookTruncated = false;
  try {
    const targets = onlyToken
      ? [onlyToken]
      : await listWebhookTargets(MAX_WEBHOOK_TARGETS);
    for (const row of targets) {
      if (budget.expired()) {
        webhookTruncated = true;
        break;
      }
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
    mail = { attempted: outcome.attempted, delivered: outcome.delivered, reason: outcome.reason, truncated: outcome.truncated };
  } catch (err) {
    console.error("[announce] reader notification failed:", err);
    mail = { attempted: 0, delivered: 0, reason: "error", truncated: false };
  }

  return {
    webhooks: { attempted, delivered, truncated: webhookTruncated },
    mail,
  };
}
