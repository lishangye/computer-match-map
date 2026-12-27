import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { buildSavedExport, EXPORT_GENERATOR, EXPORT_SCHEMA_VERSION } from "@/lib/export";
import {
  assertCurrentPassword,
  assertDeleteConfirmation,
  assertEmailChange,
  assertNewPassword,
  normalizeEmail,
} from "@/lib/account-input";
import type { ReminderPref } from "@/lib/reminders";
import { evaluatePasswordPolicy, type PasswordPolicyCode } from "@/lib/auth/security";

/**
 * Account self-service.
 *
 * This page used to render a name, an email, a role and a count, plus a sign-out
 * button — nothing a reader could act on. Four consequences, all of them real:
 *
 *  - sign-up is open and the email is immutable, so a mistyped or later-taken
 *    address binds the account forever;
 *  - a forgotten password is recoverable only by the operator, and only if a mail
 *    provider happens to be configured — otherwise the reset silently no-ops;
 *  - there is no way to leave, so the saved list and notes accumulate for readers
 *    who no longer want them;
 *  - there is no way to take the data elsewhere.
 *
 * Every write here goes through Better Auth's own endpoints rather than the
 * `user`/`account` tables, because those own password hashing, session
 * revocation and cascade. See `auth/self-service.server.ts`.
 *
 * Every `*.server` module is imported DYNAMICALLY inside the handlers: these
 * functions are called from the account page, so a top-level static import of a
 * `.server` module would put it in the browser graph and fail the build's
 * import-protection check.
 */

type PrefRow = {
  enabled: boolean;
  lead_days: number;
  favorites_only: boolean;
  email_digest: boolean;
  webhook_url: string | null;
  webhook_channel: string | null;
  telegram_chat_id: string | null;
};

/**
 * Read the reminder preferences WITHOUT creating a row.
 *
 * `notify-prefs.server.ts` has `defaultReminderPrefFor`, which seeds on first read —
 * correct for the home-page panel, which fires on every view. This copy existed to
 * avoid a top-level `.server` import, which the justification for this module says it
 * was: every other handler here reaches its `.server` dependency through a dynamic
 * `await import`, so the copy bought nothing and cost a second implementation of a
 * rule that must not drift.
 *
 * More to the point, this runs inside a **GET**. A download that writes a row is a
 * write behind a safe verb: prefetchers, link scanners and a browser retry can all
 * trigger it. An export should be a pure read of what already exists.
 */
async function readPref(userId: string): Promise<ReminderPref> {
  const { DEFAULT_REMINDER_PREF } = await import("@/lib/reminders");
  const { normalizeWebhookChannel } = await import("@/lib/reminder-channels");
  const sql = await getSql();
  const rows = await sql<PrefRow>`
    select enabled, lead_days, favorites_only, email_digest,
           webhook_url, webhook_channel, telegram_chat_id
    from reminder_preferences where user_id = ${userId}
  `;
  const row = rows[0];
  if (!row) return { ...DEFAULT_REMINDER_PREF };
  return {
    enabled: row.enabled,
    leadDays: row.lead_days,
    favoritesOnly: row.favorites_only,
    emailDigest: row.email_digest,
    webhookUrl: row.webhook_url ?? "",
    webhookChannel: normalizeWebhookChannel(row.webhook_channel),
    telegramChatId: row.telegram_chat_id ?? "",
  };
}

export type AccountState = {
  email: string;
  name: string;
  createdAt: string;
  /** False for an account that has never set a password credential. */
  hasPassword: boolean;
  emailVerified: boolean;
  activeSessionCount: number;
  /** Latest session creation time (ISO-ish text) or null when never signed in. */
  lastSignInAt: string | null;
  favoriteCount: number;
  noteCount: number;
  feedbackCount: number;
  role: "admin" | "user";
  /** Whether a mail provider is wired up — gates the reset-email path. */
  mailConfigured: boolean;
};

async function loadState(userId: string): Promise<AccountState> {
  const { hasPasswordCredential } = await import("@/lib/auth/self-service.server");
  const { mailConfigured } = await import("@/lib/auth/mailer");
  const sql = await getSql();
  const rows = await sql<{
    email: string;
    name: string;
    created_at: string;
    role: string | null;
    email_verified: boolean;
  }>`
    select u.email, u.name, u."createdAt"::text as created_at, p.role,
           u."emailVerified" as email_verified
    from "user" u
    left join profiles p on p.user_id = u.id
    where u.id = ${userId}
  `;
  const row = rows[0];
  if (!row) throw new Error("Account not found");

  const [favorites, notes, feedback, sessions, lastSignIn] = await Promise.all([
    sql<{ n: number }>`select count(*)::int as n from favorites where user_id = ${userId}`,
    sql<{ n: number }>`select count(*)::int as n from contest_notes where user_id = ${userId}`,
    sql<{ n: number }>`select count(*)::int as n from feedback where user_id = ${userId}`,
    sql<{ n: number }>`select count(*)::int as n from "session" where "userId" = ${userId} and "expiresAt" > now()`,
    sql<{ last_sign_in: string | null }>`
      select max("createdAt")::text as last_sign_in from "session" where "userId" = ${userId}
    `,
  ]);

  return {
    email: row.email,
    name: row.name,
    createdAt: String(row.created_at),
    hasPassword: await hasPasswordCredential(),
    emailVerified: Boolean(row.email_verified),
    activeSessionCount: Number(sessions[0]?.n ?? 0),
    lastSignInAt: lastSignIn[0]?.last_sign_in ? String(lastSignIn[0].last_sign_in) : null,
    favoriteCount: Number(favorites[0]?.n ?? 0),
    noteCount: Number(notes[0]?.n ?? 0),
    feedbackCount: Number(feedback[0]?.n ?? 0),
    role: row.role === "admin" ? "admin" : "user",
    mailConfigured: mailConfigured(),
  };
}

function passwordPolicyError(code: PasswordPolicyCode | null): string {
  switch (code) {
    case "PASSWORD_TOO_SHORT":
      return "密码至少 8 位 / Password must be at least 8 characters";
    case "PASSWORD_TOO_LONG":
      return "密码太长 / Password is too long";
    case "PASSWORD_TOO_COMMON":
      return "这个密码太常见了 / That password is too common";
    case "PASSWORD_CONTAINS_EMAIL":
      return "密码不能和邮箱相同 / Password must not match your email";
    default:
      return "密码不符合安全要求 / Password does not meet the security policy";
  }
}

async function currentSessionId(headers: Headers): Promise<string | null> {
  const { auth } = await import("@/lib/auth/server");
  const session = await auth.api
    .getSession({ headers, query: { disableCookieCache: true } })
    .catch(() => null);
  return session?.session?.id ?? null;
}

async function revokeOtherSessionRows(userId: string, keepSessionId: string | null): Promise<number> {
  const sql = await getSql();
  if (!keepSessionId) {
    const removed = await sql<{ id: string }>`
      delete from "session" where "userId" = ${userId} returning id
    `;
    return removed.length;
  }
  const removed = await sql<{ id: string }>`
    delete from "session"
    where "userId" = ${userId} and id <> ${keepSessionId}
    returning id
  `;
  return removed.length;
}

export const getAccountState = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AccountState> => loadState(context.userId));

export const changeMyEmail = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    return { newEmail: (input as { newEmail?: unknown }).newEmail };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { auth } = await import("@/lib/auth/server");
    const { selfAuthHeaders, describeSelfServiceError } = await import("@/lib/auth/self-service.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const before = await loadState(context.userId);
    const email = assertEmailChange(data.newEmail as string, before.email);
    const headers = await selfAuthHeaders();
    try {
      await auth.api.changeEmail({ body: { newEmail: email }, headers });
    } catch (err) {
      throw new Error(describeSelfServiceError(err));
    }
    // The previous address is kept in the audit trail — a compromised admin
    // changing an operator's email is exactly the event an operator needs to
    // be able to find afterwards. The address itself is not broadcast anywhere.
    await writeAudit({
      actorId: context.userId,
      action: "account.email_change",
      targetType: "user",
      targetId: context.userId,
      detail: { from: normalizeEmail(before.email), to: email },
    });
    return { ok: true as const, email };
  });

export const changeMyPassword = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { currentPassword?: unknown; newPassword?: unknown };
    return {
      currentPassword: assertCurrentPassword(raw.currentPassword),
      newPassword: assertNewPassword(raw.newPassword),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { auth } = await import("@/lib/auth/server");
    const { selfAuthHeaders, describeSelfServiceError } = await import("@/lib/auth/self-service.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const state = await loadState(context.userId);
    const policy = evaluatePasswordPolicy(data.newPassword, state.email);
    if (!policy.ok) throw new Error(passwordPolicyError(policy.code));
    const headers = await selfAuthHeaders();
    const keepSessionId = await currentSessionId(headers);
    try {
      await auth.api.changePassword({
        body: {
          currentPassword: data.currentPassword,
          newPassword: data.newPassword,
          // Keep the current session cookie valid (the API call happens inside
          // a server function, so its Set-Cookie never reaches the browser);
          // revoke every OTHER session row ourselves below.
          revokeOtherSessions: false,
        },
        headers,
      });
    } catch (err) {
      throw new Error(describeSelfServiceError(err));
    }
    const revokedOtherSessions = await revokeOtherSessionRows(context.userId, keepSessionId);
    await writeAudit({
      actorId: context.userId,
      action: "account.password_change",
      targetType: "user",
      targetId: context.userId,
      detail: { revokedOtherSessions },
    });
    return { ok: true as const, revokedOtherSessions };
  });

/**
 * Set an initial password for an account that does not have a credential row yet.
 */
export const setMyPassword = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    return { newPassword: assertNewPassword((input as { newPassword?: unknown }).newPassword) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { auth } = await import("@/lib/auth/server");
    const { selfAuthHeaders, describeSelfServiceError } = await import("@/lib/auth/self-service.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const state = await loadState(context.userId);
    const policy = evaluatePasswordPolicy(data.newPassword, state.email);
    if (!policy.ok) throw new Error(passwordPolicyError(policy.code));
    const headers = await selfAuthHeaders();
    const keepSessionId = await currentSessionId(headers);
    try {
      await auth.api.setPassword({ body: { newPassword: data.newPassword }, headers });
    } catch (err) {
      throw new Error(describeSelfServiceError(err));
    }
    const revokedOtherSessions = await revokeOtherSessionRows(context.userId, keepSessionId);
    await writeAudit({
      actorId: context.userId,
      action: "account.password_set",
      targetType: "user",
      targetId: context.userId,
      detail: { revokedOtherSessions },
    });
    return { ok: true as const, revokedOtherSessions };
  });

export type AccountSession = {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
};

export type AccountSessions = {
  sessions: AccountSession[];
  total: number;
  currentSessionId: string | null;
};

/**
 * List the signed-in user's own non-expired sessions. Session tokens are never
 * selected or returned — only the metadata a device card needs.
 */
export const listMySessions = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AccountSessions> => {
    const { auth } = await import("@/lib/auth/server");
    const { selfAuthHeaders } = await import("@/lib/auth/self-service.server");
    const headers = await selfAuthHeaders();
    const current = await auth.api
      .getSession({ headers, query: { disableCookieCache: true } })
      .catch(() => null);
    const currentSessionId = current?.session?.id ?? null;
    const sql = await getSql();
    const rows = await sql<{
      id: string;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
      expires_at: string;
    }>`
      select id, "ipAddress" as ip_address, "userAgent" as user_agent,
             "createdAt"::text as created_at, "expiresAt"::text as expires_at
      from "session"
      where "userId" = ${context.userId} and "expiresAt" > now()
      order by "createdAt" desc
    `;
    const sessions = rows
      .map((row) => ({
        id: row.id,
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
        createdAt: String(row.created_at),
        expiresAt: String(row.expires_at),
        isCurrent: currentSessionId !== null && row.id === currentSessionId,
      }))
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
    return { sessions, total: sessions.length, currentSessionId };
  });

export const revokeMySession = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const id = (input as { sessionId?: unknown }).sessionId;
    if (typeof id !== "string" || id.length < 1 || id.length > 128) throw new Error("Bad input");
    return { sessionId: id };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; revoked: number }> => {
    const { selfAuthHeaders } = await import("@/lib/auth/self-service.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const headers = await selfAuthHeaders();
    const keepSessionId = await currentSessionId(headers);
    if (keepSessionId && data.sessionId === keepSessionId) {
      throw new Error("不能在这里吊销当前设备 / The current device cannot be revoked here");
    }
    const sql = await getSql();
    const removed = await sql<{ id: string }>`
      delete from "session"
      where id = ${data.sessionId} and "userId" = ${context.userId}
      returning id
    `;
    if (removed.length > 0) {
      await writeAudit({
        actorId: context.userId,
        action: "account.session_revoke",
        targetType: "session",
        targetId: data.sessionId,
      });
    }
    return { ok: true as const, revoked: removed.length };
  });

export const revokeOtherMySessions = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ ok: true; revoked: number }> => {
    const { selfAuthHeaders } = await import("@/lib/auth/self-service.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const headers = await selfAuthHeaders();
    const keepSessionId = await currentSessionId(headers);
    if (!keepSessionId) throw new Error("账号会话不存在 / Session not found");
    const sql = await getSql();
    const removed = await sql<{ id: string }>`
      delete from "session"
      where "userId" = ${context.userId} and id <> ${keepSessionId}
      returning id
    `;
    await writeAudit({
      actorId: context.userId,
      action: "account.sessions_revoke_others",
      targetType: "user",
      targetId: context.userId,
      detail: { revoked: removed.length },
    });
    return { ok: true as const, revoked: removed.length };
  });

export const deleteMyAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    return { confirm: (input as { confirm?: unknown }).confirm };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { auth } = await import("@/lib/auth/server");
    const { selfAuthHeaders, describeSelfServiceError } = await import("@/lib/auth/self-service.server");
    const { writeAudit } = await import("@/lib/audit.server");
    const state = await loadState(context.userId);
    assertDeleteConfirmation(data.confirm, state.email);
    // Written BEFORE the delete: the `user` row is about to disappear, and an
    // audit row whose `actor_id` points at a user that no longer exists is the
    // only record that this account ever existed.
    await writeAudit({
      actorId: context.userId,
      action: "account.delete",
      targetType: "user",
      targetId: context.userId,
      detail: { favorites: state.favoriteCount, notes: state.noteCount },
    });
    const headers = await selfAuthHeaders();
    try {
      await auth.api.deleteUser({ body: {}, headers });
    } catch (err) {
      throw new Error(describeSelfServiceError(err));
    }
    return { ok: true as const };
  });

export type PersonalExport = {
  schemaVersion: number;
  generator: string;
  exportedAt: string;
  account: { email: string; name: string; createdAt: string; role: string };
  reminders: { enabled: boolean; leadDays: number; favoritesOnly: boolean; emailDigest: boolean };
  /** Full contest detail, so the file is readable without this site. */
  saved: ReturnType<typeof buildSavedExport>;
  notes: { slug: string; body: string; updatedAt: string }[];
  feedback: { id: number; kind: string; contestSlug: string | null; body: string; status: string; createdAt: string }[];
};

/**
 * Everything this site holds about the signed-in reader.
 *
 * A pure read: nothing here creates or updates a row, so the request can be repeated,
 * prefetched or replayed without changing what is stored.
 *
 * Deliberately excludes password hashes, session tokens, IP addresses and
 * agent tokens: those are credentials or operator-only telemetry, not personal
 * data the reader can act on, and a "download my data" file is exactly where
 * they would end up forwarded. The admin CSV export covers the operator side.
 */
export const exportMyData = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<PersonalExport> => {
    const { getBySlug, listPublic } = await import("@/lib/contests-store.server");
    const sql = await getSql();
    const state = await loadState(context.userId);
    const pref = await readPref(context.userId);

    const noteRows = await sql<{ contest_slug: string; body: string; updated_at: string }>`
      select contest_slug, body, updated_at::text as updated_at
      from contest_notes where user_id = ${context.userId} order by contest_slug
    `;
    const feedbackRows = await sql<{
      id: number;
      kind: string;
      contest_slug: string | null;
      body: string;
      status: string;
      created_at: string;
    }>`
      select id, kind, contest_slug, body, status, created_at::text as created_at
      from feedback where user_id = ${context.userId} order by id
    `;
    const favRows = await sql<{ contest_slug: string }>`
      select contest_slug from favorites where user_id = ${context.userId}
    `;

    // Resolve slugs against the live catalog so the export is useful on its
    // own; a slug with no contest is kept in `slugs` by the builder's contract.
    const stored = await Promise.all(
      favRows.map(async (row) => (await getBySlug(row.contest_slug, { includeHidden: true }))?.slug ?? row.contest_slug),
    );
    const catalog = await listPublic();

    return {
      schemaVersion: EXPORT_SCHEMA_VERSION,
      generator: EXPORT_GENERATOR,
      exportedAt: new Date().toISOString(),
      account: { email: state.email, name: state.name, createdAt: state.createdAt, role: state.role },
      reminders: {
        enabled: pref.enabled,
        leadDays: pref.leadDays,
        favoritesOnly: pref.favoritesOnly,
        emailDigest: pref.emailDigest,
      },
      saved: buildSavedExport(stored, catalog, "en"),
      notes: noteRows.map((row) => ({
        slug: row.contest_slug,
        body: row.body,
        updatedAt: String(row.updated_at),
      })),
      feedback: feedbackRows.map((row) => ({
        id: Number(row.id),
        kind: row.kind,
        contestSlug: row.contest_slug,
        body: row.body,
        status: row.status,
        createdAt: String(row.created_at),
      })),
    };
  });
