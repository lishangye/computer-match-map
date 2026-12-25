import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { clampPage, type Paged } from "@/lib/admin/pagination";
import { whereBody } from "@/lib/admin/sql-where";
import { CSV_BOM, toCsv } from "@/lib/admin/csv";
import { writeAudit } from "@/lib/audit.server";
import {
  assertTransition,
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  resolvedAtFor,
  type FeedbackKind,
  type FeedbackStatus,
} from "@/lib/feedback";

/**
 * What to write to `resolved_at`.
 *
 * Entering a terminal state stamps it, once. Staying in the same state does not:
 * `canTransition` deliberately permits a no-op save so the resolution text can be
 * corrected, and restamping on every such save made the completion time track the last
 * edit rather than the decision.
 */
function resolvedStamp(
  next: FeedbackStatus,
  previous: FeedbackStatus,
  previousStamp: string | null,
): string | null {
  if (!resolvedAtFor(next)) return null;
  return next === previous ? previousStamp : new Date().toISOString();
}

/**
 * The admin gate.
 *
 * Duplicated rather than imported from `console.functions.ts` on purpose. That
 * module is imported by client components, and the build's import-protection
 * plugin only tolerates `*.server` imports in a file whose every runtime export
 * is a server function — so exporting a plain `assertAdmin` from it would drag
 * `bootstrap-admin.server` into the browser graph and fail the build. Two
 * identical five-line gates beat a bundler workaround.
 */
async function assertAdmin(userId: string): Promise<void> {
  const { ensureBootstrapAdmin } = await import("@/lib/auth/bootstrap-admin.server");
  const sql = await getSql();
  await ensureBootstrapAdmin();
  await sql`
    insert into profiles (user_id, role) values (${userId}, 'user')
    on conflict (user_id) do nothing
  `;
  const rows = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  if (rows[0]?.role !== "admin") throw new Error("Forbidden");
}

/**
 * The correction queue (admin-only server functions).
 *
 * 18 contests and 36 phases are typed by hand from official sites. Before this
 * page existed, a reader who spotted a wrong date had no way to say so short of
 * already knowing the right answer and emailing the operator privately — so
 * corrections were lost silently and the catalog decayed without anyone being
 * able to tell an old date from an abandoned one.
 *
 * A report marked `resolved` without changing anything is worse than no queue:
 * it is a record of the site choosing to believe it was right. The console links
 * each item back to the contest so the operator checks the official site rather
 * than their memory.
 *
 * Every list here goes through `sql.query(text, params)` rather than the tagged
 * template. The template binds EVERY interpolation, so `where ${where.text}`
 * would send the fragment as a parameter — see `admin/sql-where.ts`.
 */

export type ConsoleFeedback = {
  id: number;
  kind: FeedbackKind;
  contestSlug: string | null;
  /** Resolved contest name when the slug still exists, else null. */
  contestName: string | null;
  body: string;
  contact: string | null;
  /** Structured payload for `kind = 'submission'`; null for ordinary reports. */
  payload: Record<string, string> | null;
  status: FeedbackStatus;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
  /** True when the reporter signed in; false for an anonymous correction. */
  fromMember: boolean;
};

type FeedbackFilter = {
  status?: FeedbackStatus;
  kind?: FeedbackKind;
  contestSlug?: string;
  limit: number;
  offset: number;
};

function feedbackFilter(input: unknown): FeedbackFilter {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const status = (FEEDBACK_STATUSES as readonly string[]).includes(String(raw.status))
    ? (raw.status as FeedbackStatus)
    : undefined;
  const kind = (FEEDBACK_KINDS as readonly string[]).includes(String(raw.kind))
    ? (raw.kind as FeedbackKind)
    : undefined;
  const contestSlug = typeof raw.contestSlug === "string" ? raw.contestSlug.trim() : "";
  return { status, kind, contestSlug: contestSlug || undefined, ...clampPage(raw) };
}

function partsOf(filter: FeedbackFilter) {
  return [
    filter.status ? { text: "f.status = $1", params: [filter.status] } : null,
    filter.kind ? { text: "f.kind = $1", params: [filter.kind] } : null,
    filter.contestSlug ? { text: "f.contest_slug = $1", params: [filter.contestSlug] } : null,
  ];
}

type FeedbackDbRow = {
  id: number;
  kind: string;
  contest_slug: string | null;
  body: string;
  contact: string | null;
  payload?: unknown;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  from_member?: boolean;
};

const SELECT_COLUMNS = `
  f.id, f.kind, f.contest_slug, f.body, f.contact, f.payload, f.status, f.resolution,
  f.created_at::text as created_at, f.resolved_at::text as resolved_at,
  f.user_id is not null as from_member`;

function payloadObject(value: unknown): Record<string, string> | null {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
    if (entry == null) continue;
    out[key] = typeof entry === "string" ? entry : JSON.stringify(entry);
  }
  return out;
}

function mapRow(row: FeedbackDbRow, names: Map<string, string>): ConsoleFeedback {
  return {
    id: Number(row.id),
    kind: (FEEDBACK_KINDS as readonly string[]).includes(row.kind) ? (row.kind as FeedbackKind) : "other",
    contestSlug: row.contest_slug,
    contestName: row.contest_slug ? (names.get(row.contest_slug) ?? null) : null,
    body: row.body,
    contact: row.contact,
    payload: payloadObject(row.payload),
    status: (FEEDBACK_STATUSES as readonly string[]).includes(row.status) ? (row.status as FeedbackStatus) : "new",
    resolution: row.resolution,
    createdAt: String(row.created_at),
    resolvedAt: row.resolved_at,
    fromMember: Boolean(row.from_member),
  };
}

export const consoleListFeedback = createServerFn({ method: "GET" })
  .validator(feedbackFilter)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Paged<ConsoleFeedback>> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const where = whereBody(partsOf(data));

    const [rows, counted] = await Promise.all([
      // `limit`/`offset` are inlined because `clampPage` has already coerced
      // them to bounded integers — the alternative is making `whereBody` shift
      // around two extra placeholders, which is the kind of index arithmetic
      // that silently binds the wrong value.
      sql.query<FeedbackDbRow>(
        `select${SELECT_COLUMNS} from feedback f${where.text}
         order by (f.status = 'new') desc, f.id desc
         limit ${data.limit} offset ${data.offset}`,
        where.params,
      ),
      sql.query<{ n: number }>(`select count(*)::int as n from feedback f${where.text}`, where.params),
    ]);

    // Slug → name in one pass, so a page of 50 rows is 51 queries rather than
    // 50. A deleted contest resolves to null and renders as the bare slug, which
    // is the honest state: the report outlived the thing it was about.
    const { getBySlug } = await import("@/lib/contests-store.server");
    const slugs = [...new Set(rows.map((row) => row.contest_slug).filter((s): s is string => Boolean(s)))];
    const names = new Map<string, string>();
    await Promise.all(
      slugs.map(async (slug) => {
        const contest = await getBySlug(slug, { includeHidden: true });
        if (contest) names.set(slug, contest.name_zh);
      }),
    );

    return {
      rows: rows.map((row) => mapRow(row, names)),
      total: Number(counted[0]?.n ?? 0),
      limit: data.limit,
      offset: data.offset,
    };
  });

export const consoleUpdateFeedback = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { id?: unknown; status?: unknown; resolution?: unknown };
    const id = typeof raw.id === "number" ? raw.id : Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("Bad input");
    const status = String(raw.status);
    if (!(FEEDBACK_STATUSES as readonly string[]).includes(status)) throw new Error("Bad status");
    const resolution = typeof raw.resolution === "string" ? raw.resolution.trim().slice(0, 500) : "";
    return { id, status: status as FeedbackStatus, resolution };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const before = await sql<{ status: string; resolution: string | null; resolved_at: string | null }>`
      select status, resolution, resolved_at::text as resolved_at from feedback where id = ${data.id}
    `;
    if (!before[0]) throw new Error("Unknown report");
    // The legal moves live in `feedback.ts` so they are testable without a
    // database; a terminal item is never silently reopened.
    assertTransition(before[0].status as FeedbackStatus, data.status);
    // `canTransition` allows a same-status save so an operator can edit the
    // resolution text. That must not restamp the completion time: "how long has
    // this been settled" stops being a fact the moment a typo in the note rewrites
    // it, and the whole point of a terminal state is that it is a moment in time.

    await sql`
      update feedback
      set status = ${data.status},
          resolution = ${data.resolution || null},
          resolved_at = ${resolvedStamp(data.status, before[0].status as FeedbackStatus, before[0].resolved_at)}::timestamptz
      where id = ${data.id}
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.feedback_status",
      targetType: "feedback",
      targetId: String(data.id),
      detail: { before: before[0].status, after: data.status },
    });
    return { ok: true as const };
  });

export const consolePromoteSubmission = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Bad input");
    const raw = input as { id?: unknown };
    const id = typeof raw.id === "number" ? raw.id : Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("Bad input");
    return { id };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; slug: string }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      kind: string;
      status: string;
      payload: unknown;
      resolution: string | null;
    }>`
      select id, kind, status, payload, resolution from feedback where id = ${data.id}
    `;
    const row = rows[0];
    if (!row) throw new Error("Unknown report");
    if (row.kind !== "submission") throw new Error("Not a submission");
    if (row.status === "resolved" || row.status === "rejected") {
      throw new Error("Already resolved");
    }
    const payload = payloadObject(row.payload);
    if (!payload) throw new Error("Submission has no structured payload");

    const { listAll, create, validateContestInput } = await import("@/lib/contests-store.server");
    const { buildContestFromSubmission } = await import("@/lib/submission");
    const existing = await listAll({ includeHidden: true });
    const built = buildContestFromSubmission(
      payload,
      existing.map((contest) => contest.slug),
    );
    const input = validateContestInput(built);
    const created = await create(input, context.userId);

    const resolution = `已转正为赛事 / Promoted to contest: ${created.slug}`;
    await sql`
      update feedback
      set status = ${"resolved"},
          resolution = ${resolution},
          resolved_at = now()
      where id = ${data.id}
    `;
    await writeAudit({
      actorId: context.userId,
      action: "admin.feedback_promote",
      targetType: "feedback",
      targetId: String(data.id),
      detail: {
        slug: created.slug,
        name_zh: created.name_zh,
        name_en: created.name_en,
      },
    });
    try {
      const { announceContestWrite } = await import("@/lib/admin/announce.server");
      const { contestDiff } = await import("@/lib/admin/contest-diff");
      await announceContestWrite(created, contestDiff({}, created).changed, "contest.created");
    } catch {
      // Promotion already committed; notification fan-out must not turn a
      // successful promotion into an error the operator would retry.
    }
    return { ok: true as const, slug: created.slug };
  });

const EXPORT_MAX = 20_000;

export const consoleExportFeedback = createServerFn({ method: "GET" })
  .validator(feedbackFilter)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    // All three parts, not the first two. Dropping the third meant an export taken
    // with a contest filter selected contained EVERY report, including unrelated
    // anonymous ones — which is the one thing a filtered export must never do.
    const where = whereBody(partsOf(data));
    const rows = await sql.query<Omit<FeedbackDbRow, "from_member">>(
      `select${SELECT_COLUMNS} from feedback f${where.text} order by f.id`,
      where.params,
    );
    const { csv, written, truncated } = toCsv(
      rows,
      [
        { header: "id", value: (row) => Number(row.id) },
        { header: "created_at", value: (row) => String(row.created_at) },
        { header: "status", value: (row) => row.status },
        { header: "kind", value: (row) => row.kind },
        { header: "contest_slug", value: (row) => row.contest_slug ?? "" },
        { header: "body", value: (row) => row.body },
        { header: "contact", value: (row) => row.contact ?? "" },
        { header: "payload", value: (row) => (row.payload == null ? "" : typeof row.payload === "string" ? row.payload : JSON.stringify(row.payload)) },
        { header: "resolution", value: (row) => row.resolution ?? "" },
        { header: "resolved_at", value: (row) => row.resolved_at ?? "" },
      ],
      { maxRows: EXPORT_MAX },
    );
    return {
      filename: `feedback-${new Date().toISOString().slice(0, 10)}.csv`,
      contentType: "text/csv;charset=utf-8",
      body: CSV_BOM + csv,
      written,
      total: rows.length,
      truncated,
      omitted: [],
    };
  });
