import { createServerFn } from "@tanstack/react-start";
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Contest } from "@/data/types";
import { isValidEmail, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, normalizeEmail } from "@/lib/account-input";
import {
  createApiToken,
  listApiTokens,
  revokeApiToken,
  type ApiTokenRow,
} from "@/lib/agent/auth.server";
import { countWebhookDeliveries, listWebhookDeliveries, type WebhookDeliveryRow } from "@/lib/agent/webhook.server";
import { writeAudit } from "@/lib/audit.server";
import { archiveContests } from "@/lib/archive";
import { CSV_BOM, toCsv } from "@/lib/admin/csv";
import { contestDiff } from "@/lib/admin/contest-diff";
import { parseNoticeExpiry, resolveExpiry } from "@/lib/admin/notice-lifecycle";
// `parseNoticeExpiry` and `resolveExpiry` live in their own module: pure, and therefore
// unit-testable. They cannot be exported from here — this module is imported by client
// components (`AtlasProvider` calls `listPublicContests`), and a plain runtime export
// drags `bootstrap-admin.server` into the browser graph and fails the build's import
// protection. That is the same trap `assertAdmin` is still module-private for.
import { announceContestWrite } from "@/lib/admin/announce.server";
import { planBulk } from "@/lib/admin/bulk";
import { clampPage, type Paged } from "@/lib/admin/pagination";
import { rankByPopularity, type RankedContest } from "@/lib/admin/popularity";
import { whereBody } from "@/lib/admin/sql-where";
import {
  BOOTSTRAP_ADMIN_USER_ID,
  ensureBootstrapAdmin,
} from "@/lib/auth/bootstrap-admin.server";
import { authMiddleware } from "@/lib/auth/middleware";
import {
  create as createContest,
  ensureSeeded,
  getBySlug,
  getPublicBySlug,
  listAll,
  listHiddenSlugs,
  listPublic,
  remove as removeContest,
  SLUG_RE,
  toPublicContest,
  update as updateContest,
  validateContestInput,
  type StoredContest,
} from "@/lib/contests-store.server";
import { getSql } from "@/lib/db";

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function roleOf(userId: string): Promise<"admin" | "user"> {
  await ensureBootstrapAdmin();
  const sql = await getSql();
  await sql`
    insert into profiles (user_id, role)
    values (${userId}, 'user')
    on conflict (user_id) do nothing
  `;
  const rows = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  return rows[0]?.role === "admin" ? "admin" : "user";
}

/**
 * Admin gate.
 *
 * Deliberately NOT exported. This module is imported by client components (the
 * admin console pages), and the build's import-protection plugin only tolerates
 * `*.server` imports in a file whose every runtime export is a server function.
 * Exporting a plain helper from here puts `bootstrap-admin.server` into the
 * browser graph and fails the build. `admin/feedback.functions.ts` needs the same
 * check, so it calls this through a dynamic import inside its handlers.
 */
async function assertAdmin(userId: string): Promise<void> {
  if ((await roleOf(userId)) !== "admin") throw new Error("Forbidden");
}

export type ConsoleStats = {
  userCount: number;
  adminCount: number;
  noticeCount: number;
  favoriteCount: number;
  sessionCount: number;
  auditCount: number;
  hiddenContestCount: number;
};

export type ConsoleUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  emailVerified: boolean;
  createdAt: string;
  sessionCount: number;
  isBootstrap: boolean;
  lockedUntil: string | null;
};

export type ConsoleSession = {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
};

export type ConsoleAuthGuard = {
  bucketKey: string;
  scope: "ip" | "email" | "reset" | "signup";
  subjectLabel: string;
  failCount: number;
  attemptCount: number;
  windowStartedAt: string;
  lockedUntil: string | null;
  isLocked: boolean;
  lastFailedAt: string | null;
  updatedAt: string;
};

export type ConsoleAuthFailure = {
  id: number;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
};

export type ConsoleAudit = {
  id: number;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
};

export type ConsoleNotice = {
  id: number;
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
  authorId: string;
  createdAt: string;
  /** Last edit, or `createdAt` when never edited. */
  updatedAt: string;
  /** Stays at the top of the list and in the feed regardless of age. */
  pinned: boolean;
  severity: "info" | "warning" | "critical";
  /** False hides it immediately, without deleting the row. */
  active: boolean;
  /** ISO instant, or null for "no deadline". */
  expiresAt: string | null;
};

export type ConsoleContest = {
  id: string;
  slug: string;
  nameZh: string;
  nameEn: string;
  shortZh: string;
  shortEn: string;
  category: string;
  audience: string;
  featured: boolean;
  popularity: number;
  periodic: boolean;
  hidden: boolean;
  noteZh: string;
  noteEn: string;
  favoriteCount: number;
  updatedAt: string | null;
  /** ISO instant a human last checked this against the official site, or null. */
  verifiedAt: string | null;
};

export type ConsoleContestDetail = StoredContest & {
  favoriteCount: number;
};

export type ConsoleApiToken = ApiTokenRow;

export type ConsoleWebhookDelivery = WebhookDeliveryRow;

export type ConsoleRankedContest = RankedContest;

/**
 * One user, with the slugs they favorited.
 *
 * Aggregated per user rather than per favorite row because the question an
 * operator actually asks is "who follows this site" and "what do they
 * follow", not "what is the Nth favorite insert".
 */
export type ConsoleFavoriteRow = {
  userId: string;
  userName: string;
  userEmail: string;
  count: number;
  slugs: string[];
  latestAt: string;
};

/** A generated file plus the metadata the page needs to be honest about it. */
export type ConsoleExport = {
  filename: string;
  contentType: string;
  /** Body including the CSV BOM where one applies. */
  body: string;
  /** Rows actually written to the file. */
  written: number;
  /** Rows present in the data before any cap. */
  total: number;
  /** Rows dropped by the cap; 0 when nothing was dropped. */
  truncated: number;
  /** Columns that are intentionally not included (e.g. password hashes). */
  omitted: string[];
};


export const consoleStats = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleStats> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [users] = await sql<{ n: number }>`select count(*)::int as n from "user"`;
    const [admins] = await sql<{ n: number }>`select count(*)::int as n from profiles where role = 'admin'`;
    const [notices] = await sql<{ n: number }>`select count(*)::int as n from notices`;
    const [favorites] = await sql<{ n: number }>`select count(*)::int as n from favorites`;
    const [sessions] = await sql<{ n: number }>`select count(*)::int as n from "session" where "expiresAt" > now()`;
    const [audits] = await sql<{ n: number }>`select count(*)::int as n from audit_logs`;
    await ensureSeeded();
    const [hidden] = await sql<{ n: number }>`select count(*)::int as n from contests where hidden = true`;
    return {
      userCount: Number(users?.n ?? 0),
      adminCount: Number(admins?.n ?? 0),
      noticeCount: Number(notices?.n ?? 0),
      favoriteCount: Number(favorites?.n ?? 0),
      sessionCount: Number(sessions?.n ?? 0),
      auditCount: Number(audits?.n ?? 0),
      hiddenContestCount: Number(hidden?.n ?? 0),
    };
  });

/**
 * Paged user list.
 *
 * This one shipped with no `limit` at all, so the console pulled the entire
 * `user` table into memory and rendered it. It is now paged like every other
 * list, and the page shows the real total.
 */
export const consoleListUsers = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      limit?: unknown;
      offset?: unknown;
      q?: unknown;
    };
    const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "";
    return { page: clampPage(raw), q };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleUser>> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const where = whereBody([
      data.q
        ? { text: "(u.name ilike $1 or u.email ilike $2)", params: [`%${data.q}%`, `%${data.q}%`] }
        : null,
    ]);
    const [rows, counted] = await Promise.all([
      sql.query<{
        id: string;
        name: string;
        email: string;
        role: string | null;
        email_verified: boolean;
        created_at: string;
        session_count: number;
        locked_until: string | null;
      }>(
        `select
           u.id,
           u.name,
           u.email,
           p.role,
           u."emailVerified" as email_verified,
           u."createdAt"::text as created_at,
           (select count(*)::int from "session" s where s."userId" = u.id and s."expiresAt" > now()) as session_count,
           (select max(g.locked_until)::text
              from auth_login_guards g
             where g.scope = 'email' and g.subject_label = lower(u.email) and g.locked_until > now()) as locked_until
         from "user" u
         left join profiles p on p.user_id = u.id${where.text}
         order by u."createdAt" asc
         limit $${where.params.length + 1} offset $${where.params.length + 2}`,
        [...where.params, data.page.limit, data.page.offset],
      ),
      sql.query<{ n: number }>(
        `select count(*)::int as n from "user" u${where.text}`,
        where.params,
      ),
    ]);
    return {
      rows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role === "admin" ? "admin" : "user",
        emailVerified: Boolean(row.email_verified),
        createdAt: String(row.created_at),
        sessionCount: Number(row.session_count),
        isBootstrap: row.id === BOOTSTRAP_ADMIN_USER_ID || row.email === "admin",
        lockedUntil: row.locked_until ? String(row.locked_until) : null,
      })),
      total: Number(counted[0]?.n ?? 0),
      limit: data.page.limit,
      offset: data.page.offset,
    };
  });

export const consoleSetRole = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { userId?: unknown; role?: unknown };
    if (typeof raw.userId !== "string" || raw.userId.length < 1 || raw.userId.length > 128) {
      throw new Error("Bad input");
    }
    if (raw.role !== "admin" && raw.role !== "user") throw new Error("Bad input");
    return { userId: raw.userId, role: raw.role as "admin" | "user" };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const target = await sql<{ id: string }>`select id from "user" where id = ${data.userId}`;
    if (!target[0]) throw new Error("Unknown user");
    if (data.role === "user") {
      const admins = await sql<{ user_id: string }>`select user_id from profiles where role = 'admin'`;
      if (admins.length === 1 && admins[0]?.user_id === data.userId) throw new Error("Last admin");
      if (data.userId === BOOTSTRAP_ADMIN_USER_ID) throw new Error("Bootstrap admin");
    }
    await sql`
      insert into profiles (user_id, role)
      values (${data.userId}, ${data.role})
      on conflict (user_id) do update set role = excluded.role
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.role_set",
      targetType: "user",
      targetId: data.userId,
      detail: { role: data.role },
    });
    return { ok: true as const };
  });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const consoleUpdateUser = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { userId?: unknown; name?: unknown; email?: unknown; password?: unknown };
    const userId = typeof raw.userId === "string" ? raw.userId.trim() : "";
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
    const password = typeof raw.password === "string" ? raw.password : "";
    if (userId.length < 1 || userId.length > 128) throw new Error("Bad input");
    if (name.length < 1 || name.length > 80) throw new Error("Bad name");
    if (email.length > 254 || !EMAIL_RE.test(email)) throw new Error("Bad email");
    if (password && (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)) {
      throw new Error("Bad password");
    }
    return { userId, name, email, password };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const target = await sql<{ id: string }>`select id from "user" where id = ${data.userId}`;
    if (!target[0]) throw new Error("Unknown user");
    const taken = await sql<{ id: string }>`
      select id from "user" where lower(email) = ${data.email} and id <> ${data.userId} limit 1
    `;
    if (taken[0]) throw new Error("Email taken");
    await sql`
      update "user"
      set name = ${data.name}, email = ${data.email}, "updatedAt" = now()
      where id = ${data.userId}
    `;
    let passwordChanged = false;
    if (data.password) {
      const passwordHash = await hashPassword(data.password);
      const existing = await sql<{ id: string }>`
        select id from "account"
        where "userId" = ${data.userId} and "providerId" = ${"credential"}
        limit 1
      `;
      if (existing[0]) {
        await sql`
          update "account"
          set password = ${passwordHash}, "updatedAt" = now()
          where "userId" = ${data.userId} and "providerId" = ${"credential"}
        `;
      } else {
        const accountId = randomBytes(16).toString("hex");
        const now = new Date().toISOString();
        await sql`
          insert into "account" (
            id, "accountId", "providerId", "userId",
            "accessToken", "refreshToken", "idToken",
            "accessTokenExpiresAt", "refreshTokenExpiresAt",
            scope, password, "createdAt", "updatedAt"
          )
          values (
            ${accountId},
            ${data.userId},
            ${"credential"},
            ${data.userId},
            ${null}, ${null}, ${null},
            ${null}, ${null},
            ${null},
            ${passwordHash},
            ${now}::timestamptz,
            ${now}::timestamptz
          )
        `;
      }
      await sql`delete from "session" where "userId" = ${data.userId}`;
      passwordChanged = true;
    }
    await writeAudit({
      actorId: context.userId,
      action: "admin.user_update",
      targetType: "user",
      targetId: data.userId,
      detail: { name: data.name, email: data.email, passwordChanged },
    });
    return { ok: true as const, passwordChanged };
  });

export const consoleRevokeSessions = createServerFn({ method: "POST" })
  .validator((userId: unknown) => {
    if (typeof userId !== "string" || userId.length < 1 || userId.length > 128) {
      throw new Error("Bad input");
    }
    return userId;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data: userId }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`delete from "session" where "userId" = ${userId}`;
    await writeAudit({
      actorId: context.userId,
      action: "admin.sessions_revoke",
      targetType: "user",
      targetId: userId,
    });
    return { ok: true as const };
  });

export const consoleListSessions = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as { limit?: unknown; offset?: unknown };
    return { page: clampPage(raw) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleSession>> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [rows, counted] = await Promise.all([
      sql<{
        id: string;
        user_id: string;
        email: string;
        name: string;
        ip: string | null;
        ua: string | null;
        created_at: string;
        expires_at: string;
      }>`
        select
          s.id,
          s."userId" as user_id,
          u.email,
          u.name,
          s."ipAddress" as ip,
          s."userAgent" as ua,
          s."createdAt"::text as created_at,
          s."expiresAt"::text as expires_at
        from "session" s
        join "user" u on u.id = s."userId"
        where s."expiresAt" > now()
        order by s."createdAt" desc
        limit ${data.page.limit} offset ${data.page.offset}
      `,
      sql<{ n: number }>`select count(*)::int as n from "session" where "expiresAt" > now()`,
    ]);
    return {
      rows: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userEmail: row.email,
        userName: row.name,
        ipAddress: row.ip,
        userAgent: row.ua,
        createdAt: String(row.created_at),
        expiresAt: String(row.expires_at),
      })),
      total: Number(counted[0]?.n ?? 0),
      limit: data.page.limit,
      offset: data.page.offset,
    };
  });

export const consoleListAuthGuards = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as { limit?: unknown };
    const requested = Number(raw.limit);
    const limit = Number.isFinite(requested) && requested > 0 ? Math.min(100, Math.floor(requested)) : 50;
    return { limit };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ rows: ConsoleAuthGuard[]; lockedCount: number }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [rows, locked] = await Promise.all([
      sql<{
        bucket_key: string;
        scope: string;
        subject_label: string;
        fail_count: number;
        attempt_count: number;
        window_started_at: string;
        locked_until: string | null;
        is_locked: boolean;
        last_failed_at: string | null;
        updated_at: string;
      }>`
        select bucket_key, scope, subject_label, fail_count, attempt_count,
               window_started_at::text as window_started_at,
               locked_until::text as locked_until,
               coalesce(locked_until > now(), false) as is_locked,
               last_failed_at::text as last_failed_at,
               updated_at::text as updated_at
        from auth_login_guards
        where fail_count > 0 or coalesce(locked_until > now(), false)
        order by coalesce(locked_until > now(), false) desc, updated_at desc
        limit ${data.limit}
      `,
      sql<{ n: number }>`
        select count(*)::int as n from auth_login_guards where locked_until > now()
      `,
    ]);
    return {
      rows: rows.map((row) => ({
        bucketKey: row.bucket_key,
        scope: (["ip", "email", "reset", "signup"].includes(row.scope) ? row.scope : "ip") as ConsoleAuthGuard["scope"],
        subjectLabel: row.subject_label,
        failCount: Number(row.fail_count),
        attemptCount: Number(row.attempt_count),
        windowStartedAt: String(row.window_started_at),
        lockedUntil: row.locked_until ? String(row.locked_until) : null,
        isLocked: Boolean(row.is_locked),
        lastFailedAt: row.last_failed_at ? String(row.last_failed_at) : null,
        updatedAt: String(row.updated_at),
      })),
      lockedCount: Number(locked[0]?.n ?? 0),
    };
  });

export const consoleUnlockAuthGuard = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { bucketKey?: unknown; email?: unknown };
    const bucketKey = typeof raw.bucketKey === "string" ? raw.bucketKey.trim() : "";
    const email = normalizeEmail(raw.email);
    if (!bucketKey && !isValidEmail(email)) throw new Error("Bad input");
    if (bucketKey && bucketKey.length > 255) throw new Error("Bad input");
    return { bucketKey, email };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; removed: number; bucketKeys: string[] }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const keys = new Set<string>();
    if (data.bucketKey) keys.add(data.bucketKey);
    if (data.email) {
      keys.add(`email:${data.email}`);
      keys.add(`reset-email:${data.email}`);
    }
    const removed: string[] = [];
    for (const key of keys) {
      const rows = await sql<{ bucket_key: string }>`
        delete from auth_login_guards where bucket_key = ${key} returning bucket_key
      `;
      for (const row of rows) removed.push(row.bucket_key);
    }
    await writeAudit({
      actorId: context.userId,
      action: "admin.auth_guard_unlock",
      targetType: "auth_guard",
      targetId: data.bucketKey || `email:${data.email}`,
      detail: { bucketKeys: removed, email: data.email || null },
    });
    return { ok: true as const, removed: removed.length, bucketKeys: removed };
  });

export const consoleListRecentAuthFailures = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleAuthFailure[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      action: string;
      target_type: string | null;
      target_id: string | null;
      detail: unknown;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
    }>`
      select id, action, target_type, target_id, detail, ip_address, user_agent,
             created_at::text as created_at
      from audit_logs
      where action in ('auth.sign_in_failed', 'auth.account_locked')
      order by id desc
      limit 30
    `;
    return rows.map((row) => ({
      id: Number(row.id),
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      detail:
        row.detail == null
          ? null
          : typeof row.detail === "string"
            ? row.detail
            : JSON.stringify(row.detail),
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      createdAt: String(row.created_at),
    }));
  });

export const consoleDeleteSession = createServerFn({ method: "POST" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length < 1 || id.length > 128) throw new Error("Bad input");
    return id;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data: id }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`delete from "session" where id = ${id}`;
    await writeAudit({
      actorId: context.userId,
      action: "admin.session_delete",
      targetType: "session",
      targetId: id,
    });
    return { ok: true as const };
  });

/**
 * Paged, filterable audit log.
 *
 * Previously capped at 200 rows with no offset and no total, so once the table
 * passed 200 entries the console silently showed only the newest 200 and
 * looked complete. For the one table whose whole purpose is reconstructing
 * what happened, a list that lies about its own length is the worst kind of
 * truncation: it cannot be detected from the UI.
 *
 * Now every filter is AND-combined, the unfiltered-under-filters total comes
 * back with the rows, and `consoleExportAudits` below can dump the whole
 * filtered set rather than one page of it.
 */
export type ConsoleAuditFilter = {
  action?: string;
  actor?: string;
  targetType?: string;
  targetId?: string;
  /** `YYYY-MM-DD`; rows with `created_at >= from` are kept. */
  from?: string;
  /** `YYYY-MM-DD`; rows with `created_at < to + 1 day` are kept. */
  to?: string;
};

function auditFilter(input: unknown): ConsoleAuditFilter {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (key: keyof ConsoleAuditFilter) =>
    typeof raw[key] === "string" ? (raw[key] as string).trim().slice(0, 120) : "";
  // `action` accepts a prefix, not just an exact match. Knowing the exact
  // action string to type was the old filter's only real affordance, and it
  // made "who touched contests" unanswerable without reading the source.
  return {
    action: str("action"),
    actor: str("actor"),
    targetType: str("targetType"),
    targetId: str("targetId"),
    from: /^\d{4}-\d{2}-\d{2}$/.test(str("from")) ? str("from") : "",
    to: /^\d{4}-\d{2}-\d{2}$/.test(str("to")) ? str("to") : "",
  };
}

/** `to` is inclusive of the whole day, so widen it to the next midnight. */
function auditBounds(filter: ConsoleAuditFilter): { from: string; to: string } {
  let to = filter.to ?? "";
  if (to) {
    const next = new Date(`${to}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    to = next.toISOString().slice(0, 10);
  }
  return { from: filter.from ?? "", to };
}

export const consoleListAudits = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      limit?: unknown;
      offset?: unknown;
    };
    return { page: clampPage(raw), filter: auditFilter(input) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleAudit> & { filter: ConsoleAuditFilter }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const f = data.filter;
    const { from, to } = auditBounds(f);
    const where = whereBody([
      f.action ? { text: "action ilike $1", params: [`${f.action}%`] } : null,
      f.actor ? { text: "coalesce(actor_id, '') ilike $1", params: [`%${f.actor}%`] } : null,
      f.targetType ? { text: "coalesce(target_type, '') = $1", params: [f.targetType] } : null,
      f.targetId ? { text: "coalesce(target_id, '') ilike $1", params: [`%${f.targetId}%`] } : null,
      from ? { text: "created_at >= $1", params: [from] } : null,
      to ? { text: "created_at < $1", params: [to] } : null,
    ]);
    const [rows, counted] = await Promise.all([
      sql.query<{
        id: number;
        actor_id: string | null;
        action: string;
        target_type: string | null;
        target_id: string | null;
        detail: unknown;
        ip_address: string | null;
        user_agent: string | null;
        created_at: string;
      }>(
        `select id, actor_id, action, target_type, target_id, detail,
                ip_address, user_agent, created_at::text as created_at
         from audit_logs${where.text}
         order by id desc
         limit $${where.params.length + 1} offset $${where.params.length + 2}`,
        [...where.params, data.page.limit, data.page.offset],
      ),
      sql.query<{ n: number }>(`select count(*)::int as n from audit_logs${where.text}`, where.params),
    ]);
    return {
      rows: rows.map((row) => ({
        id: Number(row.id),
        actorId: row.actor_id,
        action: row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        detail:
          row.detail == null
            ? null
            : typeof row.detail === "string"
              ? row.detail
              : JSON.stringify(row.detail),
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
        createdAt: String(row.created_at),
      })),
      total: Number(counted[0]?.n ?? 0),
      limit: data.page.limit,
      offset: data.page.offset,
      filter: f,
    };
  });

/** Cap on a single export. Large, but a whole-table dump is not the point. */
const AUDIT_EXPORT_MAX = 50_000;

/**
 * Full audit log for the current filter as CSV.
 *
 * Exports the filtered set, not the visible page — the page size is a reading
 * aid, and an incident reconstruction that stops at page 1 of 7 is not a
 * reconstruction. `truncated` is reported so a capped export says so.
 */
export const consoleExportAudits = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    return { filter: auditFilter(input) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<ConsoleExport> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const f = data.filter;
    const { from, to } = auditBounds(f);
    const where = whereBody([
      f.action ? { text: "action ilike $1", params: [`${f.action}%`] } : null,
      f.actor ? { text: "coalesce(actor_id, '') ilike $1", params: [`%${f.actor}%`] } : null,
      f.targetType ? { text: "coalesce(target_type, '') = $1", params: [f.targetType] } : null,
      f.targetId ? { text: "coalesce(target_id, '') ilike $1", params: [`%${f.targetId}%`] } : null,
      from ? { text: "created_at >= $1", params: [from] } : null,
      to ? { text: "created_at < $1", params: [to] } : null,
    ]);
    const rows = await sql.query<{
      id: number;
      actor_id: string | null;
      action: string;
      target_type: string | null;
      target_id: string | null;
      detail: unknown;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
    }>(
      `select id, actor_id, action, target_type, target_id, detail,
              ip_address, user_agent, created_at::text as created_at
       from audit_logs${where.text}
       order by id desc
       limit $${where.params.length + 1}`,
      [...where.params, AUDIT_EXPORT_MAX + 1],
    );
    const all = rows.map((row) => ({
      id: Number(row.id),
      actorId: row.actor_id,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      detail:
        row.detail == null
          ? null
          : typeof row.detail === "string"
            ? row.detail
            : JSON.stringify(row.detail),
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      createdAt: String(row.created_at),
    }));
    const { csv, written, truncated } = toCsv(all, AUDIT_COLUMNS, { maxRows: AUDIT_EXPORT_MAX });
    return {
      filename: `audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      contentType: "text/csv;charset=utf-8",
      body: CSV_BOM + csv,
      written,
      total: all.length,
      truncated,
      omitted: [],
    };
  });

/**
 * Export columns. `user_agent` is included because it was already stored and
 * already typed but never rendered — a log you cannot attribute is a log you
 * cannot act on. `csv.ts` neutralises formula-leading values, which matters
 * here because a user agent is attacker-controlled.
 */
const AUDIT_COLUMNS = [
  { header: "id", value: (row: ConsoleAudit) => row.id },
  { header: "created_at", value: (row: ConsoleAudit) => row.createdAt },
  { header: "action", value: (row: ConsoleAudit) => row.action },
  { header: "actor_id", value: (row: ConsoleAudit) => row.actorId ?? "" },
  { header: "target_type", value: (row: ConsoleAudit) => row.targetType ?? "" },
  { header: "target_id", value: (row: ConsoleAudit) => row.targetId ?? "" },
  { header: "ip_address", value: (row: ConsoleAudit) => row.ipAddress ?? "" },
  { header: "user_agent", value: (row: ConsoleAudit) => row.userAgent ?? "" },
  { header: "detail", value: (row: ConsoleAudit) => row.detail ?? "" },
];

export const consoleListNotices = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      limit?: unknown;
      offset?: unknown;
    };
    return { page: clampPage(raw) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleNotice>> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [rows, counted] = await Promise.all([
      sql<{
        id: number;
        title_zh: string;
        title_en: string;
        body_zh: string;
        body_en: string;
        author_id: string;
        created_at: string;
        updated_at: string;
        pinned: boolean;
        severity: string;
        active: boolean;
        expires_at: string | null;
      }>`
        select id, title_zh, title_en, body_zh, body_en, author_id,
               created_at::text as created_at,
               coalesce(updated_at, created_at)::text as updated_at,
               pinned, severity, active, expires_at::text as expires_at
        from notices
        order by pinned desc, id desc
        limit ${data.page.limit} offset ${data.page.offset}
      `,
      sql<{ n: number }>`select count(*)::int as n from notices`,
    ]);
    return {
      rows: rows.map((row) => ({
        id: Number(row.id),
        titleZh: row.title_zh,
        titleEn: row.title_en,
        bodyZh: row.body_zh,
        bodyEn: row.body_en,
        authorId: row.author_id,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        pinned: Boolean(row.pinned),
        severity: (row.severity === "warning" || row.severity === "critical" ? row.severity : "info") as
          | "info"
          | "warning"
          | "critical",
        active: row.active !== false,
        expiresAt: row.expires_at,
      })),
      total: Number(counted[0]?.n ?? 0),
      limit: data.page.limit,
      offset: data.page.offset,
    };
  });

/** Shared shape check for create and update, so the two cannot drift. */
function noticeFields(raw: Record<string, unknown>) {
  const notice = {
    titleZh: clip(raw.titleZh, 80),
    titleEn: clip(raw.titleEn, 80),
    bodyZh: clip(raw.bodyZh, 600),
    bodyEn: clip(raw.bodyEn, 600),
    ...noticeLifecycleFields(raw),
  };
  if (!notice.titleZh || !notice.titleEn || !notice.bodyZh || !notice.bodyEn) {
    throw new Error("Missing fields");
  }
  return notice;
}

/**
 * Lifecycle inputs for a notice.
 *
 * Notices used to render unconditionally until somebody deleted them, so a
 * one-off warning stayed on the home page indefinitely. `expiresAt` is the
 * intended deadline; `active` is the manual override, because a deadline set in
 * advance is exactly the thing that needs adjusting when the situation changes.
 *
 * `expiresAt` accepts a `YYYY-MM-DD` day or a full ISO instant and is stored as
 * a `timestamptz`. A bare day is read as the END of that day in Asia/Shanghai:
 * an operator writing "2026-10-01" means "stop showing this on the 2nd", and
 * resolving it as UTC midnight would hide it for most of the 1st.
 */
function noticeLifecycleFields(raw: Record<string, unknown>) {
  const severityRaw = clip(raw.severity, 16);
  const severity = (["info", "warning", "critical"] as const).find((s) => s === severityRaw) ?? "info";
  return {
    pinned: raw.pinned === true,
    severity: severity as "info" | "warning" | "critical",
    active: raw.active !== false,
    expiresAt: parseNoticeExpiry(raw.expiresAt),
  };
}


export const consoleCreateNotice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    return noticeFields(input as Record<string, unknown>);
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`
      insert into notices (title_zh, title_en, body_zh, body_en, author_id, pinned, severity, active, expires_at)
      values (
        ${data.titleZh}, ${data.titleEn}, ${data.bodyZh}, ${data.bodyEn}, ${context.userId},
        ${data.pinned}, ${data.severity}, ${data.active}, ${data.expiresAt}::timestamptz
      )
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.notice_create",
      targetType: "notice",
      detail: { titleZh: data.titleZh, expiresAt: data.expiresAt, severity: data.severity },
    });
    return { ok: true as const };
  });

/**
 * Fast lifecycle toggles, separate from the full edit.
 *
 * Pinning and expiring are the two actions an operator performs while looking at
 * the live home page, and routing them through the full edit form meant
 * re-typing the body to change a boolean — which is how a notice ends up
 * truncated or reverted.
 */
export const consoleSetNoticeLifecycle = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { id?: unknown; pinned?: unknown; active?: unknown; expiresAt?: unknown };
    const id = typeof raw.id === "number" ? raw.id : Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("Bad input");
    return {
      id,
      ...(raw.pinned === undefined ? {} : { pinned: raw.pinned === true }),
      ...(raw.active === undefined ? {} : { active: raw.active !== false }),
      ...(raw.expiresAt === undefined ? {} : { expiresAt: parseNoticeExpiry(raw.expiresAt) }),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const before = await sql<{ pinned: boolean; active: boolean; expires_at: string | null }>`
      select pinned, active, expires_at::text as expires_at from notices where id = ${data.id}
    `;
    if (!before[0]) throw new Error("Unknown notice");
    await sql`
      update notices
      set pinned = ${data.pinned ?? before[0].pinned},
          active = ${data.active ?? before[0].active},
          expires_at = ${resolveExpiry(data.expiresAt, before[0].expires_at)}::timestamptz,
          updated_at = now()
      where id = ${data.id}
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.notice_lifecycle",
      targetType: "notice",
      targetId: String(data.id),
      detail: {
        before: {
          pinned: before[0].pinned,
          active: before[0].active,
          expiresAt: before[0].expires_at,
        },
        after: { ...data },
      },
    });
    return { ok: true as const };
  });

/**
 * Edit an existing notice.
 *
 * The console could only create and delete, so fixing a typo meant deleting the
 * notice and republishing it — which reset `created_at` and `author_id` and
 * left `admin.notice_delete` as the only trace of what happened. An edit keeps
 * the original authorship and records what changed.
 */
export const consoleUpdateNotice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as Record<string, unknown>;
    const id = typeof raw.id === "number" ? raw.id : Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("Bad input");
    return { id, ...noticeFields(raw) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const before = await sql<{ title_zh: string; body_zh: string }>`
      select title_zh, body_zh from notices where id = ${data.id}
    `;
    if (!before[0]) throw new Error("Unknown notice");
    await sql`
      update notices
      set title_zh = ${data.titleZh},
          title_en = ${data.titleEn},
          body_zh = ${data.bodyZh},
          body_en = ${data.bodyEn},
          pinned = ${data.pinned},
          severity = ${data.severity},
          active = ${data.active},
          expires_at = ${data.expiresAt}::timestamptz,
          updated_at = now()
      where id = ${data.id}
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.notice_update",
      targetType: "notice",
      targetId: String(data.id),
      detail: {
        before: { titleZh: before[0].title_zh, bodyZh: before[0].body_zh },
        after: { titleZh: data.titleZh, bodyZh: data.bodyZh, severity: data.severity, expiresAt: data.expiresAt },
      },
    });
    return { ok: true as const };
  });

export const consoleDeleteNotice = createServerFn({ method: "POST" })
  .validator((id: unknown) => {
    const value = typeof id === "number" ? id : Number(id);
    if (!Number.isInteger(value) || value < 1) throw new Error("Bad input");
    return value;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data: id }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`delete from notices where id = ${id}`;
    await writeAudit({
      actorId: context.userId,
      action: "admin.notice_delete",
      targetType: "notice",
      targetId: String(id),
    });
    return { ok: true as const };
  });

export const consoleListContestsFull = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      q?: unknown;
      category?: unknown;
    };
    return {
      q: typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "",
      category: typeof raw.category === "string" ? raw.category.trim().slice(0, 40) : "",
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<ConsoleContest[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await listAll({
      includeHidden: true,
      q: data.q || undefined,
      category: data.category || undefined,
    });
    const ranks = await sql<{ slug: string; count: number }>`
      select contest_slug as slug, count(*)::int as count
      from favorites
      group by contest_slug
    `;
    const fav = new Map(ranks.map((row) => [row.slug, Number(row.count)]));
    return rows.map((contest) => ({
      id: contest.id,
      slug: contest.slug,
      nameZh: contest.name_zh,
      nameEn: contest.name_en,
      shortZh: contest.short_zh,
      shortEn: contest.short_en,
      category: contest.category,
      audience: contest.audience,
      featured: contest.featured,
      popularity: contest.popularity,
      periodic: contest.periodic,
      hidden: contest.hidden,
      noteZh: contest.note_zh,
      noteEn: contest.note_en,
      favoriteCount: fav.get(contest.slug) ?? 0,
      updatedAt: contest.updated_at ?? null,
      verifiedAt: contest.verified_at ?? null,
    }));
  });

export const consoleGetContest = createServerFn({ method: "GET" })
  .validator((slug: unknown) => {
    if (typeof slug !== "string" || !slug.trim()) throw new Error("Bad input");
    return slug.trim();
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data: slug }): Promise<ConsoleContestDetail> => {
    await assertAdmin(context.userId);
    const contest = await getBySlug(slug, { includeHidden: true });
    if (!contest) throw new Error("Not found");
    const sql = await getSql();
    const ranks = await sql<{ count: number }>`
      select count(*)::int as count from favorites where contest_slug = ${slug}
    `;
    return { ...contest, favoriteCount: Number(ranks[0]?.count ?? 0) };
  });

export const consoleCreateContest = createServerFn({ method: "POST" })
  .validator((input: unknown) => validateContestInput(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const created = await createContest(data, context.userId);
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_create",
      targetType: "contest",
      targetId: created.slug,
    });
    await announceContestWrite(created, contestDiff({}, created).changed, "contest.created");
    return { ok: true as const, contest: created };
  });

export const consoleUpdateContest = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { slug?: unknown; patch?: unknown };
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    if (!slug) throw new Error("Bad input");
    const base =
      raw.patch && typeof raw.patch === "object" ? (raw.patch as Record<string, unknown>) : {};
    const patch = validateContestInput({
      ...base,
      slug: typeof base.slug === "string" ? base.slug : slug,
    });
    return { slug, patch };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    // Snapshot BEFORE the write. Without it the audit log can only say that an
    // edit happened, not what it changed — and the only way to recover a
    // mistyped registration date was to remember what the page used to say.
    const before = await getBySlug(data.slug, { includeHidden: true });
    const updated = await updateContest(data.slug, data.patch, context.userId);
    const diff = contestDiff(before, updated);
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_update",
      targetType: "contest",
      targetId: updated.slug,
      detail: {
        changed: diff.changed.map((c) => c.field),
        summary: diff.summary,
        before: Object.fromEntries(diff.changed.map((c) => [c.field, c.before])),
        after: Object.fromEntries(diff.changed.map((c) => [c.field, c.after])),
      },
    });
    await announceContestWrite(updated, diff.changed, "contest.updated");
    return { ok: true as const, contest: updated, diff };
  });

/**
 * Mark a record as checked against the official site.
 *
 * A separate stamp from `updated_at` on purpose: re-checking a contest and
 * finding nothing changed does not write the row, so under `updated_at` alone a
 * carefully verified record and one nobody ever opened look identical. This is
 * the action that gives a reader a reason to trust a date.
 *
 * Toggling off is allowed — a record can be re-checked and then found to be
 * based on a source that has since changed.
 */
export const consoleVerifyContest = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { slug?: unknown; verified?: unknown };
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    if (!slug || !SLUG_RE.test(slug)) throw new Error("Bad input");
    return { slug, verified: raw.verified !== false };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await ensureSeeded();
    const exists = await sql<{ id: string }>`select id from contests where slug = ${data.slug}`;
    if (!exists[0]) throw new Error("Not found");
    await sql`
      update contests
      set verified_at = ${data.verified ? new Date().toISOString() : null}::timestamptz,
          verified_by = ${data.verified ? context.userId : null}
      where slug = ${data.slug}
    `;
    await writeAudit({
      actorId: context.userId,
      action: data.verified ? "admin.contest_verify" : "admin.contest_unverify",
      targetType: "contest",
      targetId: data.slug,
    });
    const updated = await getBySlug(data.slug, { includeHidden: true });
    return { ok: true as const, contest: updated };
  });

export const consoleDeleteContest = createServerFn({ method: "POST" })
  .validator((slug: unknown) => {
    if (typeof slug !== "string" || !slug.trim()) throw new Error("Bad input");
    return slug.trim();
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data: slug }) => {
    await assertAdmin(context.userId);
    // Snapshot before the row disappears: a delete announcement has to carry the
    // slug, and `announceContestWrite` reads the name off the record.
    const existing = await getBySlug(slug, { includeHidden: true });
    const ok = await removeContest(slug);
    if (!ok) throw new Error("Not found");
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_delete",
      targetType: "contest",
      targetId: slug,
    });
    if (existing) await announceContestWrite(existing, [], "contest.deleted");
    return { ok: true as const };
  });

/** Hide/notes toggle — writes contests table (legacy override table no longer required). */
export const consoleUpsertContestOverride = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { slug?: unknown; hidden?: unknown; noteZh?: unknown; noteEn?: unknown };
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    if (!slug) throw new Error("Unknown contest");
    return {
      slug,
      hidden: Boolean(raw.hidden),
      noteZh: clip(raw.noteZh, 400),
      noteEn: clip(raw.noteEn, 400),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const existing = await getBySlug(data.slug, { includeHidden: true });
    if (!existing) throw new Error("Unknown contest");
    await updateContest(
      data.slug,
      {
        slug: data.slug,
        name_zh: existing.name_zh,
        name_en: existing.name_en,
        category: existing.category,
        audience: existing.audience,
        hidden: data.hidden,
        note_zh: data.noteZh,
        note_en: data.noteEn,
      },
      context.userId,
    );
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_override",
      targetType: "contest",
      targetId: data.slug,
      detail: { hidden: data.hidden },
    });
    return { ok: true as const };
  });

/**
 * Batch update across many contests at once.
 *
 * Each row is merged through the same `update()` the single-row editor uses, so
 * a batch cannot take a different code path and drift from it. Every row in the
 * plan is resolved up front and the missing ones are reported rather than
 * skipped: a batch that half-applies and reports success is the one failure
 * mode worse than refusing outright.
 */
export const consoleBatchUpdateContests = createServerFn({ method: "POST" })
  .validator((input: unknown) => planBulk(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const changed: string[] = [];
    const missing: string[] = [];
    for (const slug of data.slugs) {
      const current = await getBySlug(slug, { includeHidden: true });
      if (!current) {
        missing.push(slug);
        continue;
      }
      await updateContest(slug, { ...current, ...data.change }, context.userId);
      changed.push(slug);
    }
    if (changed.length > 0) {
      await writeAudit({
        actorId: context.userId,
        action: "admin.contest_batch_update",
        targetType: "contest",
        targetId: `${changed.length} contests`,
        detail: { slugs: changed, change: data.change },
      });
    }
    return { ok: true as const, changed, missing };
  });

/**
 * The catalog as the public `hot` sort would order it.
 *
 * Exists because `popularity` is hand-entered and silently drives the default
 * order of every public list. The console previously showed the number next to
 * a real favorite count with no indication of the consequence, which reads as
 * "popularity is derived from favorites" — it is not, nothing derives it.
 */
export const consoleRankedContests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleRankedContest[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await listAll({ includeHidden: true });
    const counts = await sql<{ slug: string; count: number }>`
      select contest_slug as slug, count(*)::int as count from favorites group by contest_slug
    `;
    const fav = new Map(counts.map((row) => [row.slug, Number(row.count)]));
    return rankByPopularity(
      rows.map((contest) => ({
        slug: contest.slug,
        name: contest.short_zh || contest.name_zh,
        popularity: contest.popularity,
        favoriteCount: fav.get(contest.slug) ?? 0,
      })),
    );
  });

/**
 * Webhook delivery attempts, newest first.
 *
 * The table and the writer both existed while nothing could read them, so a
 * configured `webhook_url` that silently 404'd looked exactly like one that
 * worked. This is the page that closes that gap; `tokenId` is optional so the
 * same list can be scoped to one token.
 */
export const consoleListWebhookDeliveries = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      limit?: unknown;
      offset?: unknown;
      tokenId?: unknown;
    };
    const tokenId = typeof raw.tokenId === "string" ? raw.tokenId.trim().slice(0, 64) : "";
    return { page: clampPage(raw), tokenId };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleWebhookDelivery>> => {
    await assertAdmin(context.userId);
    const [rows, total] = await Promise.all([
      listWebhookDeliveries(data.page.limit, data.page.offset, data.tokenId || null),
      countWebhookDeliveries(data.tokenId || null),
    ]);
    return { rows, total, limit: data.page.limit, offset: data.page.offset };
  });

/**
 * Who favorited what.
 *
 * Favorites are the only user-initiated data the site collects, and the
 * console could only ever show a per-contest total. Grouped per user because
 * that is the actionable question — who follows this, and what do they follow —
 * while a flat row per favorite insert would be the same information in a
 * shape nobody can read.
 */
export const consoleListFavorites = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      limit?: unknown;
      offset?: unknown;
      q?: unknown;
    };
    const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "";
    return { page: clampPage(raw), q };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleFavoriteRow>> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const where = whereBody([
      data.q
        ? { text: "(u.name ilike $1 or u.email ilike $2)", params: [`%${data.q}%`, `%${data.q}%`] }
        : null,
    ]);
    const [rows, counted] = await Promise.all([
      sql.query<{
        user_id: string;
        user_name: string;
        user_email: string;
        count: number;
        slugs: string[] | null;
        latest_at: string;
      }>(
        `select f.user_id,
                u.name as user_name,
                u.email as user_email,
                count(*)::int as count,
                array_agg(f.contest_slug order by f.contest_slug asc) as slugs,
                max(f.created_at)::text as latest_at
         from favorites f
         join "user" u on u.id = f.user_id${where.text}
         group by f.user_id, u.name, u.email
         order by count(*) desc, f.user_id asc
         limit $${where.params.length + 1} offset $${where.params.length + 2}`,
        [...where.params, data.page.limit, data.page.offset],
      ),
      sql.query<{ n: number }>(
        `select count(distinct f.user_id)::int as n
         from favorites f join "user" u on u.id = f.user_id${where.text}`,
        where.params,
      ),
    ]);
    return {
      rows: rows.map((row) => ({
        userId: row.user_id,
        userName: row.user_name,
        userEmail: row.user_email,
        count: Number(row.count),
        slugs: row.slugs ?? [],
        latestAt: String(row.latest_at),
      })),
      total: Number(counted[0]?.n ?? 0),
      limit: data.page.limit,
      offset: data.page.offset,
    };
  });

/**
 * Whole-site backup as JSON: the contest catalog and the notices.
 *
 * This is the operator's only escape hatch — the front-end content is
 * otherwise only reachable one record at a time through the console, and
 * without it a mistake is corrected by retyping. Accounts are deliberately
 * excluded: the export is a file that leaves the console, and shipping password
 * hashes, session rows and IP addresses in a download would turn a convenience
 * feature into the site's worst data-exfiltration path.
 */
export const consoleExportBackup = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleExport> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const contests = await listAll({ includeHidden: true });
    const notices = await sql<{
      id: number;
      title_zh: string;
      title_en: string;
      body_zh: string;
      body_en: string;
      author_id: string;
      created_at: string;
    }>`
      select id, title_zh, title_en, body_zh, body_en, author_id, created_at::text as created_at
      from notices order by id asc
    `;
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      exportedBy: context.userId,
      contests: contests.map(toPublicContest),
      notices: notices.map((row) => ({
        id: Number(row.id),
        titleZh: row.title_zh,
        titleEn: row.title_en,
        bodyZh: row.body_zh,
        bodyEn: row.body_en,
        authorId: row.author_id,
        createdAt: String(row.created_at),
      })),
    };
    return {
      filename: `atlas-backup-${new Date().toISOString().slice(0, 10)}.json`,
      contentType: "application/json;charset=utf-8",
      body: JSON.stringify(payload, null, 2),
      written: contests.length + notices.length,
      total: contests.length + notices.length,
      truncated: 0,
      omitted: [
        "user accounts (name/email)",
        "password hashes",
        "sessions and IPs",
        "audit logs (use the CSV export on the Logs page)",
        "API tokens and webhook deliveries",
      ],
    };
  });

/** Public helper: hidden contest slugs (no auth). */
export const listHiddenContestSlugs = createServerFn({ method: "GET" }).handler(async () => {
  return listHiddenSlugs();
});

/** Public catalog for site pages (excludes hidden and ended contests). */
export const listPublicContests = createServerFn({ method: "GET" }).handler(async (): Promise<Contest[]> => {
  const rows = await listPublic();
  return rows.map(toPublicContest);
});

/**
 * Public archive: finished non-periodic contests that are not hidden.
 * Ended contests are excluded from the live catalog above, but kept here for
 * historical schedule reference and long-tail search.
 */
export const listArchiveContests = createServerFn({ method: "GET" }).handler(
  async (): Promise<Contest[]> => {
    const rows = await listAll({ includeHidden: false });
    return archiveContests(rows).map(toPublicContest);
  },
);

/**
 * One public contest, for the detail route's loader.
 *
 * The detail page paints this row, and `head()` uses it for JSON-LD. The
 * catalog beside it comes from the root loader, which reads the same store.
 * The seed file is not a second schedule.
 */
export const publicContestBySlug = createServerFn({ method: "GET" })
  .validator((slug: unknown) => (typeof slug === "string" ? slug : ""))
  .handler(async ({ data: slug }): Promise<Contest | null> => {
    if (!SLUG_RE.test(slug)) return null;
    const row = await getPublicBySlug(slug);
    if (!row) return null;
    return toPublicContest(row);
  });

export const consoleListApiTokens = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as {
      limit?: unknown;
      offset?: unknown;
    };
    return { page: clampPage(raw) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleApiToken>> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [rows, counted] = await Promise.all([
      listApiTokens(data.page.limit, data.page.offset),
      sql<{ n: number }>`select count(*)::int as n from admin_api_tokens`,
    ]);
    return {
      rows,
      total: Number(counted[0]?.n ?? 0),
      limit: data.page.limit,
      offset: data.page.offset,
    };
  });

export const consoleCreateApiToken = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { name?: unknown; scopes?: unknown; webhookUrl?: unknown; userId?: unknown };
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
    if (!name) throw new Error("Missing name");
    const scopes =
      typeof raw.scopes === "string" && raw.scopes.trim()
        ? raw.scopes.trim().slice(0, 200)
        : "contests:read,contests:write";
    const webhookUrl =
      typeof raw.webhookUrl === "string" && raw.webhookUrl.trim()
        ? raw.webhookUrl.trim().slice(0, 500)
        : null;
    // Binding a token to a reader is what makes the favorites/notes endpoints
    // reachable. The id is verified against `user` in the handler rather than
    // here — a validator cannot await, and a typo must become "Unknown user"
    // instead of a token that silently 403s on every personal call forever.
    const userIdRaw = typeof raw.userId === "string" ? raw.userId.trim() : "";
    return { name, scopes, webhookUrl, userId: userIdRaw || null };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    let userId: string | null = null;
    if (data.userId) {
      const sql = await getSql();
      const found = await sql<{ id: string }>`select id from "user" where id = ${data.userId} limit 1`;
      if (!found[0]) throw new Error("Unknown user");
      userId = found[0].id;
    }
    const { row, token } = await createApiToken({
      name: data.name,
      scopes: data.scopes,
      webhookUrl: data.webhookUrl,
      userId,
      createdBy: context.userId,
    });
    await writeAudit({
      actorId: context.userId,
      action: "admin.api_token_create",
      targetType: "api_token",
      targetId: row.id,
      detail: { name: row.name, prefix: row.tokenPrefix, userId: row.userId },
    });
    return { ok: true as const, token, row };
  });

export const consoleRevokeApiToken = createServerFn({ method: "POST" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length < 1 || id.length > 128) throw new Error("Bad input");
    return id;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data: id }) => {
    await assertAdmin(context.userId);
    const ok = await revokeApiToken(id);
    if (!ok) throw new Error("Not found");
    await writeAudit({
      actorId: context.userId,
      action: "admin.api_token_revoke",
      targetType: "api_token",
      targetId: id,
    });
    return { ok: true as const };
  });
