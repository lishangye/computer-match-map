import { createServerFn } from "@tanstack/react-start";
import { contests } from "@/data/contests";
import { writeAudit } from "@/lib/audit.server";
import {
  BOOTSTRAP_ADMIN_USER_ID,
  ensureBootstrapAdmin,
} from "@/lib/auth/bootstrap-admin.server";
import { authMiddleware } from "@/lib/auth/middleware";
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
};

export type ConsoleContest = {
  slug: string;
  shortZh: string;
  shortEn: string;
  category: string;
  hidden: boolean;
  noteZh: string;
  noteEn: string;
  favoriteCount: number;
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
    const [hidden] = await sql<{ n: number }>`select count(*)::int as n from contest_overrides where hidden = true`;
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

export const consoleListUsers = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleUser[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: string;
      name: string;
      email: string;
      role: string | null;
      email_verified: boolean;
      created_at: string;
      session_count: number;
    }>`
      select
        u.id,
        u.name,
        u.email,
        p.role,
        u."emailVerified" as email_verified,
        u."createdAt"::text as created_at,
        (select count(*)::int from "session" s where s."userId" = u.id and s."expiresAt" > now()) as session_count
      from "user" u
      left join profiles p on p.user_id = u.id
      order by u."createdAt" asc
    `;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role === "admin" ? "admin" : "user",
      emailVerified: Boolean(row.email_verified),
      createdAt: String(row.created_at),
      sessionCount: Number(row.session_count),
      isBootstrap: row.id === BOOTSTRAP_ADMIN_USER_ID || row.email === "admin",
    }));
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
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleSession[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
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
      limit 200
    `;
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      userEmail: row.email,
      userName: row.name,
      ipAddress: row.ip,
      userAgent: row.ua,
      createdAt: String(row.created_at),
      expiresAt: String(row.expires_at),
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

export const consoleListAudits = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as { limit?: unknown; action?: unknown };
    const limit = typeof raw.limit === "number" ? Math.min(Math.max(raw.limit, 1), 200) : 80;
    const action = typeof raw.action === "string" ? raw.action.trim().slice(0, 80) : "";
    return { limit, action };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<ConsoleAudit[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = data.action
      ? await sql<{
          id: number;
          actor_id: string | null;
          action: string;
          target_type: string | null;
          target_id: string | null;
          detail: unknown;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        }>`
          select id, actor_id, action, target_type, target_id, detail,
                 ip_address, user_agent, created_at::text as created_at
          from audit_logs
          where action = ${data.action}
          order by id desc
          limit ${data.limit}
        `
      : await sql<{
          id: number;
          actor_id: string | null;
          action: string;
          target_type: string | null;
          target_id: string | null;
          detail: unknown;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        }>`
          select id, actor_id, action, target_type, target_id, detail,
                 ip_address, user_agent, created_at::text as created_at
          from audit_logs
          order by id desc
          limit ${data.limit}
        `;
    return rows.map((row) => ({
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
  });

export const consoleListNotices = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleNotice[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      title_zh: string;
      title_en: string;
      body_zh: string;
      body_en: string;
      author_id: string;
      created_at: string;
    }>`
      select id, title_zh, title_en, body_zh, body_en, author_id, created_at::text as created_at
      from notices
      order by id desc
      limit 100
    `;
    return rows.map((row) => ({
      id: Number(row.id),
      titleZh: row.title_zh,
      titleEn: row.title_en,
      bodyZh: row.body_zh,
      bodyEn: row.body_en,
      authorId: row.author_id,
      createdAt: String(row.created_at),
    }));
  });

export const consoleCreateNotice = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as Record<string, unknown>;
    const notice = {
      titleZh: clip(raw.titleZh, 80),
      titleEn: clip(raw.titleEn, 80),
      bodyZh: clip(raw.bodyZh, 600),
      bodyEn: clip(raw.bodyEn, 600),
    };
    if (!notice.titleZh || !notice.titleEn || !notice.bodyZh || !notice.bodyEn) {
      throw new Error("Missing fields");
    }
    return notice;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`
      insert into notices (title_zh, title_en, body_zh, body_en, author_id)
      values (${data.titleZh}, ${data.titleEn}, ${data.bodyZh}, ${data.bodyEn}, ${context.userId})
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.notice_create",
      targetType: "notice",
      detail: { titleZh: data.titleZh },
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

export const consoleListContests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleContest[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const overrides = await sql<{
      slug: string;
      hidden: boolean;
      note_zh: string;
      note_en: string;
    }>`select slug, hidden, note_zh, note_en from contest_overrides`;
    const bySlug = new Map(overrides.map((row) => [row.slug, row]));
    const ranks = await sql<{ slug: string; count: number }>`
      select contest_slug as slug, count(*)::int as count
      from favorites
      group by contest_slug
    `;
    const fav = new Map(ranks.map((row) => [row.slug, Number(row.count)]));
    return contests.map((contest) => {
      const ov = bySlug.get(contest.slug);
      return {
        slug: contest.slug,
        shortZh: contest.short_zh,
        shortEn: contest.short_en,
        category: contest.category,
        hidden: Boolean(ov?.hidden),
        noteZh: ov?.note_zh ?? "",
        noteEn: ov?.note_en ?? "",
        favoriteCount: fav.get(contest.slug) ?? 0,
      };
    });
  });

export const consoleUpsertContestOverride = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { slug?: unknown; hidden?: unknown; noteZh?: unknown; noteEn?: unknown };
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    if (!contests.some((c) => c.slug === slug)) throw new Error("Unknown contest");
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
    const sql = await getSql();
    await sql`
      insert into contest_overrides (slug, hidden, note_zh, note_en, updated_by)
      values (${data.slug}, ${data.hidden}, ${data.noteZh}, ${data.noteEn}, ${context.userId})
      on conflict (slug) do update set
        hidden = excluded.hidden,
        note_zh = excluded.note_zh,
        note_en = excluded.note_en,
        updated_by = excluded.updated_by,
        updated_at = now()
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_override",
      targetType: "contest",
      targetId: data.slug,
      detail: { hidden: data.hidden },
    });
    return { ok: true as const };
  });

/** Public helper: hidden contest slugs (no auth). */
export const listHiddenContestSlugs = createServerFn({ method: "GET" }).handler(async () => {
  const sql = await getSql();
  const rows = await sql<{ slug: string }>`select slug from contest_overrides where hidden = true`;
  return rows.map((row) => row.slug);
});
