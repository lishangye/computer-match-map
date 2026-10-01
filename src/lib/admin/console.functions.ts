import { createServerFn } from "@tanstack/react-start";
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Contest } from "@/data/types";
import {
  createApiToken,
  listApiTokens,
  revokeApiToken,
  type ApiTokenRow,
} from "@/lib/agent/auth.server";
import { writeAudit } from "@/lib/audit.server";
import {
  BOOTSTRAP_ADMIN_USER_ID,
  ensureBootstrapAdmin,
} from "@/lib/auth/bootstrap-admin.server";
import { authMiddleware } from "@/lib/auth/middleware";
import {
  create as createContest,
  ensureSeeded,
  getBySlug,
  listAll,
  listHiddenSlugs,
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
};

export type ConsoleContestDetail = StoredContest & {
  favoriteCount: number;
};

export type ConsoleApiToken = ApiTokenRow;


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
    if (password && (password.length < 5 || password.length > 128)) throw new Error("Bad password");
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
    await ensureSeeded();
    const sql = await getSql();
    const rows = await listAll({ includeHidden: true });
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
    }));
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
    const updated = await updateContest(data.slug, data.patch, context.userId);
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_update",
      targetType: "contest",
      targetId: updated.slug,
    });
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
    const ok = await removeContest(slug);
    if (!ok) throw new Error("Not found");
    await writeAudit({
      actorId: context.userId,
      action: "admin.contest_delete",
      targetType: "contest",
      targetId: slug,
    });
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

/** Public helper: hidden contest slugs (no auth). */
export const listHiddenContestSlugs = createServerFn({ method: "GET" }).handler(async () => {
  return listHiddenSlugs();
});

/** Public catalog for site pages (excludes hidden). */
export const listPublicContests = createServerFn({ method: "GET" }).handler(async (): Promise<Contest[]> => {
  const rows = await listAll({ includeHidden: false });
  return rows.map(toPublicContest);
});

/**
 * One public contest, for the detail route's loader.
 *
 * The page body reads the catalog from `AtlasProvider` (client state seeded
 * from the static file), but `head()` has no such access and cannot be handed
 * React context — so JSON-LD and the per-page title need their own fetch. This
 * is the DB-backed one, which is also the only source that reflects admin
 * edits rather than the seed.
 */
export const publicContestBySlug = createServerFn({ method: "GET" })
  .inputValidator((slug: unknown) => (typeof slug === "string" ? slug : ""))
  .handler(async ({ data: slug }): Promise<Contest | null> => {
    if (!SLUG_RE.test(slug)) return null;
    const row = await getBySlug(slug);
    if (!row || row.hidden) return null;
    return toPublicContest(row);
  });

export const consoleListApiTokens = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ConsoleApiToken[]> => {
    await assertAdmin(context.userId);
    return listApiTokens();
  });

export const consoleCreateApiToken = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { name?: unknown; scopes?: unknown; webhookUrl?: unknown };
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
    return { name, scopes, webhookUrl };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { row, token } = await createApiToken({
      name: data.name,
      scopes: data.scopes,
      webhookUrl: data.webhookUrl,
      createdBy: context.userId,
    });
    await writeAudit({
      actorId: context.userId,
      action: "admin.api_token_create",
      targetType: "api_token",
      targetId: row.id,
      detail: { name: row.name, prefix: row.tokenPrefix },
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
