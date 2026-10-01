import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { ensureBootstrapAdmin } from "@/lib/auth/bootstrap-admin.server";
import { writeAudit } from "@/lib/audit.server";
import { whereBody } from "@/lib/admin/sql-where";
import { ensureSeeded, getBySlug, SLUG_RE } from "@/lib/contests-store.server";

function asSlug(value: unknown): string {
  if (typeof value !== "string" || !SLUG_RE.test(value)) throw new Error("Unknown contest");
  return value;
}

async function assertKnownSlug(slug: string): Promise<void> {
  await ensureSeeded();
  const row = await getBySlug(slug, { includeHidden: true });
  if (!row) throw new Error("Unknown contest");
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export type AtlasMe = {
  role: "admin" | "user";
  slugs: string[];
};

export type NoticeRow = {
  id: number;
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
  createdAt: string;
  severity: "info" | "warning" | "critical";
  pinned: boolean;
  /** ISO instant, or null when the notice has no deadline. */
  expiresAt: string | null;
};

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  createdAt: string;
};

export type AdminOverview = {
  users: AdminUserRow[];
  notices: NoticeRow[];
  ranks: { slug: string; count: number }[];
};

/**
 * Resolve role. Never auto-promotes the first registrant — the bootstrap
 * admin seed owns the initial admin seat (see bootstrap-admin.server.ts).
 * Uses insert-on-conflict so concurrent first logins cannot race into admin.
 */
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
  const role = await roleOf(userId);
  if (role !== "admin") throw new Error("Forbidden");
}

function mapNotice(row: {
  id: number;
  title_zh: string;
  title_en: string;
  body_zh: string;
  body_en: string;
  created_at: string;
  severity?: string;
  pinned?: boolean;
  expires_at?: string | null;
}): NoticeRow {
  return {
    id: Number(row.id),
    titleZh: row.title_zh,
    titleEn: row.title_en,
    bodyZh: row.body_zh,
    bodyEn: row.body_en,
    createdAt: String(row.created_at),
    severity:
      row.severity === "warning" || row.severity === "critical" ? row.severity : "info",
    pinned: Boolean(row.pinned),
    expiresAt: row.expires_at ?? null,
  };
}

export type NoticeFilter = {
  /** Include notices whose `expires_at` has passed. Off for the public list. */
  includeExpired?: boolean;
  /** Include deactivated notices. Off for the public list. */
  includeInactive?: boolean;
  limit?: number;
};

/**
 * Live notices, pinned first.
 *
 * Two filters do the work the delete button used to: `active` and
 * `expires_at`. A notice with a passed deadline is not an error state — it is a
 * notice that finished saying what it had to say — so it is filtered here rather
 * than swept, and the row stays in the console for the record.
 */
export const listNotices = createServerFn({ method: "GET" })
  .validator((input: unknown): NoticeFilter => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const limit = typeof raw.limit === "number" && Number.isFinite(raw.limit) ? Math.max(1, Math.min(50, Math.round(raw.limit))) : 12;
    return {
      includeExpired: raw.includeExpired === true,
      includeInactive: raw.includeInactive === true,
      limit,
    };
  })
  .handler(async ({ data }): Promise<NoticeRow[]> => {
    const sql = await getSql();
    // Composed as text + params, NOT as `where ${data.includeInactive ? "active" : "true"}`:
    // the tagged template binds every interpolation, so the condition would be
    // sent as a parameter and the statement would fail. See `admin/sql-where.ts`.
    // `active = true`, not a bare `active` — without the comparison Postgres
    // reads `active (...)` as a call to a function named `active`.
    const where = whereBody([
      data.includeInactive ? null : { text: "active = true", params: [] },
      data.includeExpired ? null : { text: "(expires_at is null or expires_at > now())", params: [] },
    ]);
    const rows = await sql.query<{
      id: number;
      title_zh: string;
      title_en: string;
      body_zh: string;
      body_en: string;
      created_at: string;
      severity: string;
      pinned: boolean;
      expires_at: string | null;
    }>(
      `select id, title_zh, title_en, body_zh, body_en, created_at::text as created_at,
              severity, pinned, expires_at::text as expires_at
       from notices${where.text}
       order by pinned desc, id desc
       limit ${data.limit}`,
      where.params,
    );
    return rows.map(mapNotice);
  });

export const getMyAtlas = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AtlasMe> => {
    const role = await roleOf(context.userId);
    const sql = await getSql();
    const rows = await sql<{ contest_slug: string }>`
      select contest_slug from favorites where user_id = ${context.userId} order by created_at desc
    `;
    return { role, slugs: rows.map((row) => row.contest_slug) };
  });

export const toggleFavorite = createServerFn({ method: "POST" })
  .validator(asSlug)
  .middleware([authMiddleware])
  .handler(async ({ context, data: slug }) => {
    await roleOf(context.userId);
    await assertKnownSlug(slug);
    const sql = await getSql();
    const existing = await sql<{ contest_slug: string }>`
      select contest_slug from favorites where user_id = ${context.userId} and contest_slug = ${slug}
    `;
    if (existing.length > 0) {
      await sql`delete from favorites where user_id = ${context.userId} and contest_slug = ${slug}`;
      return { favorited: false };
    }
    await sql`insert into favorites (user_id, contest_slug) values (${context.userId}, ${slug})`;
    return { favorited: true };
  });

/**
 * Idempotent add — the write the saved-list import needs.
 *
 * `toggleFavorite` is the wrong primitive for a bulk import for two reasons:
 * it *flips*, so re-importing a file would turn already-saved contests off;
 * and a slug that is in the database but not in local state (a stale tab) would
 * be removed rather than added. `on conflict do nothing` makes the operation
 * safe to repeat and immune to both.
 */
export const addFavorite = createServerFn({ method: "POST" })
  .validator(asSlug)
  .middleware([authMiddleware])
  .handler(async ({ context, data: slug }) => {
    await roleOf(context.userId);
    await assertKnownSlug(slug);
    const sql = await getSql();
    await sql`
      insert into favorites (user_id, contest_slug)
      values (${context.userId}, ${slug})
      on conflict (user_id, contest_slug) do nothing
    `;
    return { favorited: true };
  });

export const getMyNote = createServerFn({ method: "GET" })
  .validator(asSlug)
  .middleware([authMiddleware])
  .handler(async ({ context, data: slug }) => {
    const sql = await getSql();
    const rows = await sql<{ body: string }>`
      select body from contest_notes where user_id = ${context.userId} and contest_slug = ${slug}
    `;
    return { body: rows[0]?.body ?? "" };
  });

export const saveMyNote = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { slug?: unknown; body?: unknown };
    return { slug: asSlug(raw.slug), body: clip(raw.body, 500) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertKnownSlug(data.slug);
    const sql = await getSql();
    if (!data.body) {
      await sql`delete from contest_notes where user_id = ${context.userId} and contest_slug = ${data.slug}`;
      return { body: "" };
    }
    await sql`
      insert into contest_notes (user_id, contest_slug, body)
      values (${context.userId}, ${data.slug}, ${data.body})
      on conflict (user_id, contest_slug)
      do update set body = excluded.body, updated_at = now()
    `;
    return { body: data.body };
  });

export const adminOverview = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminOverview> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const users = await sql<{
      id: string;
      name: string;
      email: string;
      role: string | null;
      created_at: string;
    }>`
      select u.id, u.name, u.email, p.role, u."createdAt"::text as created_at
      from "user" u
      left join profiles p on p.user_id = u.id
      order by u."createdAt" asc
    `;
    const notices = await sql<{
      id: number;
      title_zh: string;
      title_en: string;
      body_zh: string;
      body_en: string;
      created_at: string;
    }>`
      select id, title_zh, title_en, body_zh, body_en, created_at::text as created_at
      from notices
      order by id desc
      limit 20
    `;
    const ranks = await sql<{ slug: string; count: number }>`
      select contest_slug as slug, count(*)::int as count
      from favorites
      group by contest_slug
      order by count desc, contest_slug
      limit 8
    `;
    return {
      users: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role === "admin" ? "admin" : "user",
        createdAt: String(user.created_at),
      })),
      notices: notices.map(mapNotice),
      ranks: ranks.map((row) => ({ slug: row.slug, count: Number(row.count) })),
    };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { userId?: unknown; role?: unknown };
    if (typeof raw.userId !== "string" || raw.userId.length < 1 || raw.userId.length > 128) {
      throw new Error("Bad input");
    }
    if (raw.role !== "admin" && raw.role !== "user") throw new Error("Bad input");
    return { userId: raw.userId, role: raw.role };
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
    }
    await sql`
      insert into profiles (user_id, role)
      values (${data.userId}, ${data.role})
      on conflict (user_id) do update set role = excluded.role
    `;
    await writeAudit({
      actorId: context.userId,
      action: "user.role_set",
      targetType: "user",
      targetId: data.userId,
      detail: { role: data.role },
    });
    return { ok: true as const };
  });

export const createNotice = createServerFn({ method: "POST" })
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
      action: "notice.create",
      targetType: "notice",
      detail: { titleZh: data.titleZh, titleEn: data.titleEn },
    });
    return { ok: true as const };
  });

export const deleteNotice = createServerFn({ method: "POST" })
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
      action: "notice.delete",
      targetType: "notice",
      targetId: String(id),
    });
    return { ok: true as const };
  });
