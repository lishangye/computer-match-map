import { getSql } from "@/lib/db";
import { listAll, toPublicContest, getBySlug } from "@/lib/contests-store.server";
import { SLUG_RE } from "@/lib/slug";
import { todayISO } from "@/lib/contest";
import { upcomingReminders, type Reminder } from "@/lib/reminders";
import { defaultReminderPrefFor } from "@/lib/notify-prefs.server";
import { parseFeedbackInput, type FeedbackKind } from "@/lib/feedback";
import { writeAudit } from "@/lib/audit.server";
import type { AgentAuth } from "@/lib/agent/auth.server";

/**
 * Handlers for the Agent API resources beyond `contests`.
 *
 * The API originally covered exactly one resource — the contest catalog — so an
 * agent could read the site's data but not the parts a reader actually creates,
 * and the only way to sync a saved list was to scrape the account page. These
 * handlers are the shared implementation behind the new routes.
 *
 * The personal resources are reachable only by a token BOUND TO A USER
 * (`admin_api_tokens.user_id`). A deployment-level token is not a reader, and
 * accepting a `?user=` query parameter would turn any valid token into a reader
 * of any other reader's saved list.
 */

export const MAX_AGENT_FAVORITES = 2000;
export const MAX_AGENT_NOTES = 2000;

export type UserScopeFailure = { ok: false; status: 403; code: string; message: string };

/**
 * The reader this token acts as, or a 403 payload to return.
 *
 * Returned as data rather than thrown so each route can pass it straight to
 * `jsonError` with its own CORS headers.
 */
export function requireUserScope(auth: AgentAuth): { ok: true; userId: string } | UserScopeFailure {
  if (!auth.userId) {
    return {
      ok: false,
      status: 403,
      code: "token_not_user_scoped",
      message:
        "This token is not bound to a reader. Bind it to a user in the admin console to reach favorites and notes.",
    };
  }
  return { ok: true, userId: auth.userId };
}

export async function agentFavorites(userId: string): Promise<string[]> {
  const sql = await getSql();
  const rows = await sql<{ contest_slug: string }>`
    select contest_slug from favorites
    where user_id = ${userId}
    order by created_at desc
    limit ${MAX_AGENT_FAVORITES}
  `;
  return rows.map((row) => row.contest_slug);
}

/** Idempotent add. `on conflict do nothing` so a retried sync is safe. */
export async function agentAddFavorite(userId: string, slug: string): Promise<boolean> {
  const known = await getBySlug(slug, { includeHidden: true });
  if (!known) return false;
  const sql = await getSql();
  await sql`
    insert into favorites (user_id, contest_slug)
    values (${userId}, ${slug})
    on conflict (user_id, contest_slug) do nothing
  `;
  return true;
}

export async function agentRemoveFavorite(userId: string, slug: string): Promise<boolean> {
  const sql = await getSql();
  const rows = await sql<{ contest_slug: string }>`
    delete from favorites where user_id = ${userId} and contest_slug = ${slug} returning contest_slug
  `;
  return rows.length > 0;
}

export async function agentNote(userId: string, slug: string): Promise<string> {
  const sql = await getSql();
  const rows = await sql<{ body: string }>`
    select body from contest_notes where user_id = ${userId} and contest_slug = ${slug}
  `;
  return rows[0]?.body ?? "";
}

export async function agentSaveNote(userId: string, slug: string, body: string): Promise<void> {
  const known = await getBySlug(slug, { includeHidden: true });
  if (!known) throw new Error("Unknown contest");
  const sql = await getSql();
  if (!body) {
    await sql`delete from contest_notes where user_id = ${userId} and contest_slug = ${slug}`;
    return;
  }
  await sql`
    insert into contest_notes (user_id, contest_slug, body)
    values (${userId}, ${slug}, ${body})
    on conflict (user_id, contest_slug)
    do update set body = excluded.body, updated_at = now()
  `;
}

export async function agentListNotes(userId: string): Promise<{ slug: string; body: string; updatedAt: string }[]> {
  const sql = await getSql();
  const rows = await sql<{ contest_slug: string; body: string; updated_at: string }>`
    select contest_slug, body, updated_at::text as updated_at
    from contest_notes where user_id = ${userId}
    order by contest_slug
    limit ${MAX_AGENT_NOTES}
  `;
  return rows.map((row) => ({ slug: row.contest_slug, body: row.body, updatedAt: String(row.updated_at) }));
}

export type AgentNotice = {
  id: number;
  title_zh: string;
  title_en: string;
  body_zh: string;
  body_en: string;
  severity: string;
  pinned: boolean;
  created_at: string;
  expires_at: string | null;
};

/** Live notices only — the same filter the home page and the feeds use. */
export async function agentListNotices(limit: number): Promise<AgentNotice[]> {
  const sql = await getSql();
  return sql<AgentNotice>`
    select id, title_zh, title_en, body_zh, body_en, severity, pinned,
           created_at::text as created_at, expires_at::text as expires_at
    from notices
    where active and (expires_at is null or expires_at > now())
    order by pinned desc, id desc
    limit ${limit}
  `;
}

/**
 * Upcoming deadlines for the bound reader, or for the whole catalog when
 * `?scope=all`.
 *
 * `scope=all` is available to an unbound token because deadlines are derived
 * from the public catalog — there is nothing private in them.
 */
export async function agentReminders(input: {
  userId: string | null;
  scope: "all" | "saved";
  leadDays: number | null;
  lang: "zh" | "en";
}): Promise<{ reminders: Reminder[]; leadDays: number; today: string }> {
  const catalog = (await listAll({ includeHidden: false })).map(toPublicContest);
  const today = todayISO();
  if (input.scope === "all" || !input.userId) {
    const { DEFAULT_LEAD_DAYS } = await import("@/lib/reminders");
    const leadDays = input.leadDays ?? DEFAULT_LEAD_DAYS;
    return {
      reminders: upcomingReminders(catalog, { today, leadDays, favoritesOnly: false }),
      leadDays,
      today,
    };
  }
  const pref = await defaultReminderPrefFor(input.userId);
  const leadDays = input.leadDays ?? pref.leadDays;
  const { rows } = await (async () => {
    const sql = await getSql();
    return { rows: await sql<{ contest_slug: string }>`select contest_slug from favorites where user_id = ${input.userId}` };
  })();
  return {
    reminders: upcomingReminders(catalog, {
      today,
      leadDays,
      favoriteSlugs: rows.map((row) => row.contest_slug),
      favoritesOnly: true,
    }),
    leadDays,
    today,
  };
}

/**
 * File a correction on the token's behalf.
 *
 * `userId` is the BOUND reader, not a request parameter, so an agent cannot
 * submit reports that look like they came from someone else. A null userId
 * means the report is anonymous, which the form already allows.
 */
export async function agentSubmitFeedback(
  userId: string | null,
  raw: unknown,
  actorId: string,
): Promise<number> {
  const input = parseFeedbackInput(raw);
  const sql = await getSql();
  const rows = await sql<{ id: number }>`
    insert into feedback (user_id, kind, contest_slug, body, contact)
    values (${userId}, ${input.kind}, ${input.contestSlug}, ${input.body}, ${input.contact || null})
    returning id
  `;
  const id = Number(rows[0]?.id ?? 0);
  await writeAudit({
    actorId,
    action: "agent.feedback.create",
    targetType: "feedback",
    targetId: String(id),
    detail: { kind: input.kind, contestSlug: input.contestSlug, onBehalfOf: userId },
  });
  return id;
}

export function isSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_RE.test(value);
}

export type { FeedbackKind };
