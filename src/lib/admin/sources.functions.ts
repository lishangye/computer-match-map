import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { writeAudit } from "@/lib/audit.server";
import { whereBody } from "@/lib/admin/sql-where";
import { SLUG_RE } from "@/lib/slug";
import {
  isFirstParty,
  lacksFirstPartySource,
  parseSourceInput,
  SOURCE_STALE_AFTER_DAYS,
  sourceCoverage,
  sourceAgeDaysSql,
  sourceState,
  sortSourcesForDisplay,
  stampToDay,
  SourceInputError,
  type SourceCoverage,
  type SourceKind,
  type SourceRow,
  type SourceState,
  type PublicSource as SourcesPublicSource,
} from "@/lib/sources";

/**
 * Admin CRUD for the information-source registry, plus the one public read the
 * detail page needs.
 *
 * Kept out of `console.functions.ts` deliberately: that module is imported by
 * client components (`AtlasProvider` calls `listPublicContests`), and a plain
 * runtime export from it drags `bootstrap-admin.server` into the browser graph and
 * fails the build's import-protection check. `assertAdmin` is duplicated in its
 * five lines for the same reason.
 */

/** Module-private on purpose — see the header. */
async function assertAdmin(userId: string): Promise<void> {
  const { ensureBootstrapAdmin } = await import("@/lib/auth/bootstrap-admin.server");
  await ensureBootstrapAdmin();
  const sql = await getSql();
  const rows = await sql<{ role: string | null }>`
    select role from profiles where user_id = ${userId}
  `;
  const role = rows[0]?.role ?? null;
  if (role !== "admin") throw new Error("Forbidden");
}

type Row = {
  id: number;
  contest_slug: string;
  kind: string;
  label_zh: string;
  label_en: string;
  href: string;
  checked_at: string | null;
  broken: boolean;
  note_zh: string;
  note_en: string;
  sort_order: number;
};

/**
 * The stale cutoff, as a SQL literal.
 *
 * Safe to inline because it is a number out of our own module, not input. It
 * cannot go through a bound parameter here because this expression lives in
 * `ORDER BY`, past the renumbered `$N` range `whereBody` owns, and inventing a
 * counter for it is the exact footgun `sql-where.ts` exists to avoid.
 */
const STALE_DAYS_SQL = String(SOURCE_STALE_AFTER_DAYS);
const AGE_DAYS_SQL = sourceAgeDaysSql("s");

function mapRow(row: Row): SourceRow {
  return {
    id: Number(row.id),
    contestSlug: row.contest_slug,
    kind: row.kind,
    labelZh: row.label_zh,
    labelEn: row.label_en,
    href: row.href,
    // `stampToDay`, not `slice(0, 10)`: a stamp at 2026-10-01 23:00 UTC is already
    // the 2nd in Asia/Shanghai, and the two must not disagree about which day a
    // human opened this link. The *display* form is left to the renderer, which
    // knows the language — formatting it here would tie the wire format to a
    // language the server function does not otherwise care about.
    checkedAt: stampToDay(row.checked_at),
    broken: Boolean(row.broken),
    noteZh: row.note_zh,
    noteEn: row.note_en,
    sortOrder: Number(row.sort_order),
  };
}

export type ConsoleSource = SourceRow & {
  contestNameZh: string;
  contestNameEn: string;
  state: SourceState;
  firstParty: boolean;
};

export type SourceFilter = {
  /** Empty means every contest. */
  slug?: string;
  state?: SourceState | "";
  kind?: SourceKind | "";
  q?: string;
};

const FILTER_STATES: readonly SourceState[] = ["fresh", "stale", "unchecked", "broken"];

/** Every registered source, worst first — the console's default order. */
export const consoleListSources = createServerFn({ method: "GET" })
  .validator((input: unknown): SourceFilter => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const slug = typeof raw.slug === "string" && SLUG_RE.test(raw.slug) ? raw.slug : undefined;
    const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : undefined;
    return {
      slug,
      q: q || undefined,
      state: FILTER_STATES.includes(raw.state as SourceState) ? (raw.state as SourceState) : "",
      kind: typeof raw.kind === "string" ? (raw.kind as SourceKind) : "",
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<ConsoleSource[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    // `broken` and `checked_at` are filtered in SQL, not in JS: the console's whole
    // point is "show me what nobody has looked at", which is a set query, and
    // loading every row to discard most of them in memory is the same mistake the
    // webhook fan-out had.
    const parts = [
      data.slug ? { text: "s.contest_slug = $1", params: [data.slug] } : null,
      data.q
        ? {
            // `contests` has no name columns -- the names live in the payload jsonb.
            text: "(c.payload ->> 'name_zh' ilike $1 or c.payload ->> 'name_en' ilike $1 or s.href ilike $1 or s.label_zh ilike $1 or s.label_en ilike $1)",
            params: [`%${data.q}%`],
          }
        : null,
      data.kind ? { text: "s.kind = $1", params: [data.kind] } : null,
      data.state === "broken" ? { text: "s.broken", params: [] } : null,
      data.state === "unchecked" ? { text: "s.checked_at is null and not s.broken", params: [] } : null,
      data.state === "stale"
        ? { text: `s.checked_at is not null and not s.broken and ${AGE_DAYS_SQL} > ${STALE_DAYS_SQL}`, params: [] }
        : null,
      data.state === "fresh"
        ? { text: `s.checked_at is not null and not s.broken and ${AGE_DAYS_SQL} <= ${STALE_DAYS_SQL}`, params: [] }
        : null,
    ];
    const where = whereBody(parts);
    const rows = await sql.query<Row & { name_zh: string; name_en: string }>(
      `select s.id, s.contest_slug, s.kind, s.label_zh, s.label_en, s.href,
              s.checked_at::text as checked_at, s.broken, s.note_zh, s.note_en, s.sort_order,
              c.payload ->> 'name_zh' as name_zh, c.payload ->> 'name_en' as name_en
         from contest_sources s
         join contests c on c.slug = s.contest_slug${where.text}
        order by case
                   when s.broken then 0
                   when s.checked_at is null then 1
                   when ${AGE_DAYS_SQL} > ${STALE_DAYS_SQL} then 2
                   else 3
                 end,
                 c.payload ->> 'name_zh', s.sort_order, s.id`,
      where.params,
    );
    return rows.map((row) => ({
      ...mapRow(row),
      contestNameZh: row.name_zh,
      contestNameEn: row.name_en,
      state: sourceState({ checkedAt: row.checked_at, broken: row.broken }),
      firstParty: isFirstParty(row.kind),
    }));
  });

/**
 * Create or update one source.
 *
 * `checked: true` is an explicit "I just opened this link and it still says what we
 * recorded" — it is deliberately not a side effect of saving, because saving a label
 * is not evidence that anybody looked at the page.
 */
export const consoleSaveSource = createServerFn({ method: "POST" })
  .validator(parseSourceInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ id: number }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const contest = await sql<{ slug: string }>`select slug from contests where slug = ${data.contestSlug}`;
    if (!contest[0]) throw new SourceInputError("contestSlug", "赛事不存在 / Unknown contest");

    // `on conflict (contest_slug, href) do update` makes a re-save idempotent, so a
    // double click does not create two rows for the same address.
    const rows = await sql<{ id: number }>`
      insert into contest_sources
        (contest_slug, kind, label_zh, label_en, href, broken, note_zh, note_en, sort_order,
         checked_at, created_at, updated_at)
      values (
        ${data.contestSlug}, ${data.kind}, ${data.labelZh}, ${data.labelEn}, ${data.href},
        ${data.broken}, ${data.noteZh}, ${data.noteEn}, ${data.sortOrder},
        ${data.checked ? new Date().toISOString() : null}, now(), now()
      )
      on conflict (contest_slug, href) do update set
        kind = excluded.kind,
        label_zh = excluded.label_zh,
        label_en = excluded.label_en,
        broken = excluded.broken,
        note_zh = excluded.note_zh,
        note_en = excluded.note_en,
        sort_order = excluded.sort_order,
        -- Only a deliberate check stamps this. Re-saving a label must not make an
        -- unlooked-at link look looked-at.
        checked_at = case
          when excluded.checked_at is not null then excluded.checked_at
          else contest_sources.checked_at
        end,
        updated_at = now()
      returning id
    `;
    const id = Number(rows[0]?.id ?? 0);
    await writeAudit({
      actorId: context.userId,
      action: data.id ? "admin.source_update" : "admin.source_create",
      targetType: "contest_source",
      targetId: String(id),
      detail: { contestSlug: data.contestSlug, kind: data.kind, href: data.href, checked: data.checked, broken: data.broken },
    });
    return { id };
  });

/**
 * Remove a source row from the registry.
 *
 * These rows mirror `contests.payload->official_url` / `extra_links`, which the
 * public detail page still renders. So this does not delete a link from the world —
 * it drops it from the registry. Marking it `broken` first is the reversible path,
 * and it is the one the console offers by default.
 */
export const consoleDeleteSource = createServerFn({ method: "POST" })
  .validator((input: unknown): number => {
    const id = Number((input as { id?: unknown })?.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("Bad input");
    return id;
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const before = await sql<{ contest_slug: string; href: string }>`
      select contest_slug, href from contest_sources where id = ${data}
    `;
    await sql`delete from contest_sources where id = ${data}`;
    await writeAudit({
      actorId: context.userId,
      action: "admin.source_delete",
      targetType: "contest_source",
      targetId: String(data),
      detail: { contestSlug: before[0]?.contest_slug ?? null, href: before[0]?.href ?? null },
    });
    return { ok: true as const };
  });

/** One line per contest, for the "needs attention" view. */
export type ContestSourceHealth = {
  slug: string;
  nameZh: string;
  nameEn: string;
  coverage: SourceCoverage;
  lacksFirstParty: boolean;
};

/**
 * Coverage for every contest, not just the ones that already have sources.
 *
 * The `left join` is the point. An inner join made the one contest nobody has
 * registered a single link for invisible — the most alarming row in this table,
 * and the only one a reader's dates cannot be checked against. It appears here as
 * `total: 0, lacksFirstParty: true`.
 */
export const consoleSourceHealth = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ContestSourceHealth[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql.query<{
      slug: string;
      name_zh: string;
      name_en: string;
      kind: string | null;
      checked_at: string | null;
      broken: boolean | null;
    }>(
      `select c.slug,
              c.payload ->> 'name_zh' as name_zh, c.payload ->> 'name_en' as name_en,
              s.kind, s.checked_at::text as checked_at, s.broken
         from contests c
         left join contest_sources s on s.contest_slug = c.slug
        order by c.payload ->> 'name_zh', s.sort_order nulls last, s.id nulls last`,
      [],
    );

    const bySlug = new Map<string, { nameZh: string; nameEn: string; sources: { kind: string; checkedAt: string | null; broken: boolean }[] }>();
    for (const row of rows) {
      const entry = bySlug.get(row.slug) ?? { nameZh: row.name_zh, nameEn: row.name_en, sources: [] };
      // A contest with no sources still contributes a row (all-null columns) — it
      // is the `sources: []` case, not a phantom link.
      if (row.kind !== null) {
        entry.sources.push({ kind: row.kind, checkedAt: row.checked_at, broken: Boolean(row.broken) });
      }
      bySlug.set(row.slug, entry);
    }

    return [...bySlug.entries()].map(([slug, entry]) => ({
      slug,
      nameZh: entry.nameZh,
      nameEn: entry.nameEn,
      coverage: sourceCoverage(entry.sources),
      lacksFirstParty: lacksFirstPartySource(entry.sources),
    }));
  });

/**
 * Re-register the links every contest's payload declares, without touching
 * anything a person has already judged.
 *
 * The console's "find what is missing" job is only trustworthy if the registry
 * actually mirrors the catalog. This is the button that repairs a drift — after a
 * payload edited outside the normal write path, or after a row removed by hand.
 */
export const consoleSyncSources = createServerFn({ method: "POST" })
  .validator((input: unknown): void => {
    if (input !== undefined && input !== null && typeof input !== "object") throw new Error("Bad input");
  })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ contests: number; inserted: number }> => {
    await assertAdmin(context.userId);
    const { ensureAllContestSources } = await import("@/lib/sources-backfill.server");
    const result = await ensureAllContestSources();
    await writeAudit({
      actorId: context.userId,
      action: "admin.source_sync",
      targetType: "contest_source",
      detail: result,
    });
    return result;
  });

export type PublicSource = SourcesPublicSource;
/**
 * The one public read: the sources behind a single contest.
 *
 * Broken links are included rather than filtered. A link that has moved is the one
 * a reader is most likely to have bookmarked, and the row still explains what
 * happened (`note`) — hiding it would leave them with a dead bookmark and no story.
 */
export const getContestSources = createServerFn({ method: "GET" })
  .validator((input: unknown): string => {
    const slug = (input as { slug?: unknown })?.slug;
    if (typeof slug !== "string" || !SLUG_RE.test(slug)) throw new Error("Unknown contest");
    return slug;
  })
  .handler(async ({ data }): Promise<PublicSource[]> => {
    const sql = await getSql();
    const rows = await sql.query<Row>(
      `select id, contest_slug, kind, label_zh, label_en, href,
              checked_at::text as checked_at, broken, note_zh, note_en, sort_order
         from contest_sources
        where contest_slug = $1
        order by sort_order, id`,
      [data],
    );
    return sortSourcesForDisplay(
      rows.map((row) => ({
        ...mapRow(row),
        state: sourceState({ checkedAt: row.checked_at, broken: row.broken }),
        firstParty: isFirstParty(row.kind),
      })),
    );
  });
