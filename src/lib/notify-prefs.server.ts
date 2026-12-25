import { getSql } from "@/lib/db";
import { clampLeadDays, DEFAULT_REMINDER_PREF, type ReminderPref } from "@/lib/reminders";
import { normalizeWebhookChannel, validateReminderWebhook } from "@/lib/reminder-channels";

/**
 * Reminder preferences (server-only).
 *
 * One row per user, created on first read. The row is seeded with the default
 * rather than required: a reader who never opens the account page should still
 * get the on-site deadline list, which is the whole point of the feature.
 *
 * Reads go through `defaultReminderPrefFor` rather than a bare SELECT so a user
 * with no row and a user with a row behave identically — the alternative is a
 * `?? DEFAULT` at every call site, and one of them eventually forgets.
 */

export async function defaultReminderPrefFor(userId: string): Promise<ReminderPref> {
  const sql = await getSql();
  // Seed on first read, then SELECT. `on conflict do update set user_id = <same
  // value>` would also return the row in one round trip, but it is a write on a
  // read path: every page load of the home page would take a row lock on every
  // reader's preferences.
  await sql`
    insert into reminder_preferences (user_id)
    values (${userId})
    on conflict (user_id) do nothing
  `;
  const rows = await sql<{
    enabled: boolean;
    lead_days: number;
    favorites_only: boolean;
    email_digest: boolean;
    webhook_url: string | null;
    webhook_channel: string | null;
    telegram_chat_id: string | null;
  }>`
    select enabled, lead_days, favorites_only, email_digest,
           webhook_url, webhook_channel, telegram_chat_id
    from reminder_preferences where user_id = ${userId}
  `;
  const row = rows[0];
  if (!row) return { ...DEFAULT_REMINDER_PREF };
  return {
    enabled: row.enabled,
    // A stored value is re-clamped on read: the column has a check constraint,
    // but a future migration or a hand-edited row must not be able to produce a
    // 10-year window.
    leadDays: clampLeadDays(row.lead_days),
    favoritesOnly: row.favorites_only,
    emailDigest: row.email_digest,
    webhookUrl: row.webhook_url ?? "",
    webhookChannel: normalizeWebhookChannel(row.webhook_channel),
    telegramChatId: row.telegram_chat_id ?? "",
  };
}

export async function saveReminderPref(userId: string, pref: ReminderPref): Promise<ReminderPref> {
  const sql = await getSql();
  const leadDays = clampLeadDays(pref.leadDays);
  const webhookUrl = String(pref.webhookUrl ?? "").trim();
  const webhookChannel = normalizeWebhookChannel(pref.webhookChannel);
  const telegramChatId = String(pref.telegramChatId ?? "").trim().slice(0, 64);

  if (webhookUrl) {
    const checked = validateReminderWebhook(webhookUrl);
    if (!checked.ok) throw new Error(`Webhook URL 无效 / Invalid webhook URL: ${checked.reason}`);
    if (webhookChannel === "telegram" && !telegramChatId) {
      throw new Error("Telegram 需要 chat id / Telegram channel requires a chat id");
    }
  }

  await sql`
    insert into reminder_preferences (
      user_id, enabled, lead_days, favorites_only, email_digest,
      webhook_url, webhook_channel, telegram_chat_id, updated_at
    )
    values (
      ${userId}, ${pref.enabled}, ${leadDays}, ${pref.favoritesOnly}, ${pref.emailDigest},
      ${webhookUrl || null}, ${webhookChannel}, ${telegramChatId || null}, now()
    )
    on conflict (user_id) do update set
      enabled = excluded.enabled,
      lead_days = excluded.lead_days,
      favorites_only = excluded.favorites_only,
      email_digest = excluded.email_digest,
      webhook_url = excluded.webhook_url,
      webhook_channel = excluded.webhook_channel,
      telegram_chat_id = excluded.telegram_chat_id,
      updated_at = now()
  `;
  return { ...pref, leadDays, webhookUrl, webhookChannel, telegramChatId };
}
