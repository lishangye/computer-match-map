import { getSql } from "@/lib/db";
import { createDeadline } from "@/lib/deadline";
import { env } from "@/lib/env.server";
import { sendMail } from "@/lib/auth/mailer";
import { buildContestChangeMail, buildReminderDigestMail } from "@/lib/notify";
import type { FieldChange } from "@/lib/admin/contest-diff";
import { DEFAULT_REMINDER_PREF, MAX_REMINDERS, upcomingReminders, type Reminder, type ReminderPref } from "@/lib/reminders";
import { todayISO } from "@/lib/contest";
import type { Contest } from "@/data/types";

/**
 * Outbound notification fan-out (server-only).
 *
 * The transport is `sendMail`, which never throws and reports
 * `{ delivered, reason }`. Every caller below therefore treats delivery as
 * best-effort and records the outcome instead of propagating a failure: a
 * contest edit that has already committed must not 500 because a mail relay is
 * down, and a reader whose digest failed must not be told it succeeded.
 */

/** Cap on recipients per contest-change fan-out. */
const MAX_CHANGE_RECIPIENTS = 200;

/**
 * Wall-clock budget for one recipient sweep. Overridable because the platform's own
 * request timeout is the real ceiling; this number only exists to stay under it.
 */
const ANNOUNCE_BUDGET_MS = Number(env("ATLAS_ANNOUNCE_BUDGET_MS") ?? 8000);

export type DispatchResult = {
  /** Recipients we actually tried, which is fewer than the query returned if the budget ran out. */
  attempted: number;
  delivered: number;
  reason: string;
  /** True when the time budget stopped the sweep before the recipient list ran out. */
  truncated: boolean;
};

/**
 * Email the readers who saved a contest that just changed.
 *
 * Bounded on purpose. A popular contest with thousands of savers would turn one
 * admin edit into thousands of relay calls inside the request, which is a
 * self-inflicted outage. The cap is applied in SQL (`limit`) rather than by
 * slicing afterwards, so the query itself stays bounded — and it is
 * `order by`-ed, so "the first 200" means the same 200 on every run instead
 * of whichever rows Postgres happened to return first.
 *
 * The subscription test is a COALESCE over the reader's own preference row
 * against `DEFAULT_REMINDER_PREF.emailDigest`, which is `false`. A reader who
 * never opened the account page has no row, so they are NOT mailed: a contest
 * you saved is not a contest you asked to be interrupted about. The previous
 * spelling of this line named a table alias `p` that was never in the FROM
 * clause, so the statement failed on every call and reader notification had
 * never once run.
 */
export async function notifyContestChanged(input: {
  slug: string;
  nameZh: string;
  nameEn: string;
  changes: readonly FieldChange[];
  siteUrl: string;
  lang?: "zh" | "en";
}): Promise<DispatchResult> {
  if (input.changes.length === 0) return { attempted: 0, delivered: 0, reason: "no-changes", truncated: false };
  const sql = await getSql();
  const rows = await sql<{ email: string }>`
    select u.email
    from favorites f
    join "user" u on u.id = f.user_id
    where f.contest_slug = ${input.slug}
      and coalesce(
            (select rp.email_digest from reminder_preferences rp where rp.user_id = u.id),
            ${DEFAULT_REMINDER_PREF.emailDigest}
          )
    order by f.created_at desc
    limit ${MAX_CHANGE_RECIPIENTS}
  `;
  if (rows.length === 0) return { attempted: 0, delivered: 0, reason: "no-subscribers", truncated: false };

  let attempted = 0;
  let delivered = 0;
  let reason = "sent";
  let truncated = false;
  // A row cap says how *many*; a slow relay says how *long*. 200 sequential sends
  // is minutes inside a request whose write is already committed, and the console
  // operator just sees a 504. Checked before each send, never after.
  const budget = createDeadline(ANNOUNCE_BUDGET_MS);
  for (const row of rows) {
    if (budget.expired()) {
      truncated = true;
      reason = "budget-exhausted";
      break;
    }
    attempted += 1;
    const draft = buildContestChangeMail({
      to: row.email,
      nameZh: input.nameZh,
      nameEn: input.nameEn,
      slug: input.slug,
      changes: input.changes,
      lang: input.lang ?? "zh",
      siteUrl: input.siteUrl,
    });
    if (!draft) continue;
    const result = await sendMail(draft);
    if (result.delivered) delivered += 1;
    else reason = result.reason;
  }
  return { attempted, delivered, reason, truncated };
}

/** Send one reader's deadline digest now. Returns null when there is nothing to send. */
export async function sendDigestNow(input: {
  email: string;
  reminders: readonly Reminder[];
  lang: "zh" | "en";
  siteUrl: string;
}): Promise<{ dispatched: boolean; reason: string }> {
  const draft = buildReminderDigestMail(input.email, input.reminders, input.lang, input.siteUrl);
  if (!draft) return { dispatched: false, reason: "nothing-to-say" };
  const result = await sendMail(draft);
  return { dispatched: result.delivered, reason: result.reason };
}

/**
 * Recompute a reader's digest rows from stored preferences + the live catalog.
 *
 * A disabled preference returns an EMPTY list rather than "everything": the
 * switch is the reader's only control over being interrupted, so it has to be
 * the first thing consulted and not merely a field the caller might forget.
 */
export async function computeRemindersFor(
  userId: string,
  pref: ReminderPref,
  contests: readonly Contest[],
  today = todayISO(),
): Promise<Reminder[]> {
  if (!pref.enabled) return [];
  const sql = await getSql();
  const rows = await sql<{ contest_slug: string }>`
    select contest_slug from favorites where user_id = ${userId}
  `;
  return upcomingReminders(contests, {
    today,
    leadDays: pref.leadDays,
    favoriteSlugs: rows.map((row) => row.contest_slug),
    favoritesOnly: pref.favoritesOnly,
    limit: MAX_REMINDERS,
  });
}
