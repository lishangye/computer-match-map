import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { clampLeadDays, type Reminder, type ReminderPref } from "@/lib/reminders";
import { feedbackQuotaFor, feedbackRateBucket, parseFeedbackInput, type FeedbackKind } from "@/lib/feedback";

/**
 * Reminders and corrections — the two features that make a reader a participant
 * rather than a viewer.
 *
 * The site promised "don't miss a registration deadline" and delivered a
 * calendar the reader had to remember to subscribe to. These functions are the
 * on-site and on-demand half of the fix, plus the channel for saying "this date
 * is wrong", which a hand-maintained catalog of 18 contests and 36 phases
 * otherwise has no way to collect.
 *
 * Every `*.server` module is imported DYNAMICALLY inside the handlers. These
 * functions are called from client components, so a top-level static import of
 * a `.server` module puts it in the browser graph and the build's
 * import-protection plugin rejects the whole bundle.
 */

export type ReminderPayload = {
  reminders: Reminder[];
  pref: ReminderPref;
  /** False when the reader has switched reminders off. */
  enabled: boolean;
  /** False when no mail provider is wired up, so the digest button must say so. */
  mailConfigured: boolean;
};

/**
 * Deadline list for the signed-in reader.
 *
 * Anonymous callers get the same rows with the *global* preference (favorites
 * off, since there are no favorites yet) rather than a 401: the whole point is
 * to reach someone before they have an account.
 */
export const getReminders = createServerFn({ method: "GET" })
  .handler(async (): Promise<ReminderPayload> => {
    const { mailConfigured } = await import("@/lib/auth/mailer");
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const { listPublicContests } = await import("@/lib/admin/console.functions");
    const { defaultReminderPrefFor } = await import("@/lib/notify-prefs.server");
    const { computeRemindersFor } = await import("@/lib/notify.server");
    const { DEFAULT_REMINDER_PREF, upcomingReminders } = await import("@/lib/reminders");
    const { todayISO } = await import("@/lib/contest");

    const user = await getSessionUser();
    const catalog = await listPublicContests();
    if (!user) {
      const reminders = upcomingReminders(catalog, {
        today: todayISO(),
        leadDays: DEFAULT_REMINDER_PREF.leadDays,
        favoritesOnly: false,
      });
      return {
        reminders,
        pref: { ...DEFAULT_REMINDER_PREF, favoritesOnly: false },
        enabled: true,
        mailConfigured: mailConfigured(),
      };
    }
    const pref = await defaultReminderPrefFor(user.id);
    const reminders = await computeRemindersFor(user.id, pref, catalog);
    return { reminders, pref, enabled: pref.enabled, mailConfigured: mailConfigured() };
  });

export const saveReminderPreferences = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as Record<string, unknown>;
    return {
      enabled: raw.enabled !== false,
      leadDays: clampLeadDays(raw.leadDays),
      favoritesOnly: raw.favoritesOnly !== false,
      emailDigest: raw.emailDigest === true,
    } satisfies ReminderPref;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<ReminderPref> => {
    const { saveReminderPref } = await import("@/lib/notify-prefs.server");
    return saveReminderPref(context.userId, data);
  });

/**
 * Send the digest immediately.
 *
 * On demand rather than scheduled: the deployment target is serverless with no
 * cron configured, and a digest that silently never runs is worse than one the
 * reader triggers. The honest report of the outcome is returned so the UI can
 * distinguish "sent", "nothing to say" and "no mail provider configured" —
 * reporting success for the last two is precisely the silent no-op this work
 * item set out to remove.
 */
export const sendMyDigest = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { mailConfigured } = await import("@/lib/auth/mailer");
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const { listPublicContests } = await import("@/lib/admin/console.functions");
    const { defaultReminderPrefFor } = await import("@/lib/notify-prefs.server");
    const { computeRemindersFor, sendDigestNow } = await import("@/lib/notify.server");
    const { requestOrigin } = await import("@/lib/site.server");
    const { writeAudit } = await import("@/lib/audit.server");

    if (!mailConfigured()) return { ok: false as const, reason: "not-configured" as const };
    const user = await getSessionUser(context.bearerToken);
    if (!user?.email) return { ok: false as const, reason: "no-email" as const };

    const catalog = await listPublicContests();
    const pref = await defaultReminderPrefFor(context.userId);
    const reminders = await computeRemindersFor(context.userId, pref, catalog);
    const result = await sendDigestNow({
      email: user.email,
      reminders,
      lang: "zh",
      siteUrl: requestOrigin(),
    });
    if (result.dispatched) {
      await writeAudit({
        actorId: context.userId,
        action: "reminder.digest_send",
        targetType: "user",
        targetId: context.userId,
        detail: { count: reminders.length },
      });
    }
    return {
      ok: result.dispatched,
      reason: result.reason,
      count: reminders.length,
    };
  });

/**
 * Submit a correction.
 *
 * Open to anonymous readers on purpose — requiring an account to report a typo
 * is the fastest way to not get reports — so the rate limit is the only brake.
 * The function returns the new id and nothing else: echoing the stored row back
 * would tell a spammer their submission landed, and there is nothing else the
 * caller needs.
 */
/**
 * Best-effort client address. Only ever a rate-limit key, never trusted for authz.
 */
function submitterIp(request: Request | undefined): string {
  const headers = request?.headers;
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers?.get("x-real-ip")?.trim() || "unknown";
}

export const submitFeedback = createServerFn({ method: "POST" })
  .validator(parseFeedbackInput)
  .handler(async ({ data }): Promise<{ id: number; ok: true }> => {
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const { consumeDbQuota } = await import("@/lib/agent/rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const sql = await getSql();
    const user = await getSessionUser();

    // The brake this endpoint's own docstring claimed it had. Anonymous by design, so
    // the quota is per account when there is one and per address when there is not.
    const bucket = feedbackRateBucket(user?.id, submitterIp(getRequest()));
    const quota = await consumeDbQuota(bucket, feedbackQuotaFor(user?.id));
    if (!quota.allowed) {
      throw new Error("提交太频繁，请稍后再试 / Too many reports, please try again in a few minutes");
    }
    const rows = await sql<{ id: number }>`
      insert into feedback (user_id, kind, contest_slug, body, contact)
      values (${user?.id ?? null}, ${data.kind}, ${data.contestSlug}, ${data.body}, ${data.contact || null})
      returning id
    `;
    const id = Number(rows[0]?.id ?? 0);
    await writeAudit({
      actorId: user?.id ?? null,
      action: "feedback.submit",
      targetType: "feedback",
      targetId: String(id),
      detail: { kind: data.kind, contestSlug: data.contestSlug, anonymous: !user },
    });
    return { id, ok: true };
  });

export type FeedbackKindOption = FeedbackKind;
