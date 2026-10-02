/**
 * Keep `contest_sources` in step with the links the catalog actually carries.
 *
 * ## Why this exists at all
 *
 * Migration 0008 backfills the registry from `contests.payload`, and on a database
 * that already has contests that works. But migrations run inside `getSql()`, and
 * the catalog is seeded *after* that — `seedOnce()` checks whether `contests` is
 * empty and only then inserts the 18 seed rows. So on a fresh database 0008 runs
 * against an empty table, inserts nothing, and is recorded in `_migrations` as
 * applied. It never runs again. The registry would be permanently empty on every
 * new deploy and every fresh local database — with no error anywhere, because
 * "backfilled zero rows" and "backfilled all rows" are the same statement.
 *
 * So the backfill also runs here, as an idempotent step on the write path rather
 * than as a one-shot migration.
 *
 * ## What it will and will not do
 *
 * Insert-only, `on conflict (contest_slug, href) do nothing`. It never rewrites a
 * row: a label an editor typed, a kind they classified, a `checked_at` they
 * recorded and a `broken` flag they set all survive a re-run untouched. That is
 * the whole reason this is a function and not a `truncate and reload`.
 *
 * The one consequence worth knowing: removing a row in the console does not stop
 * it coming back if the catalog still lists that link, because the next save of
 * that contest re-registers it. The console says so on the button.
 */
import { getSql } from "@/lib/db";

type ContestPayload = {
  official_url?: unknown;
  extra_links?: unknown;
};

/** Labels for the row derived from `official_url`, which has no label of its own. */
const OFFICIAL_LABEL_ZH = "官方网站";
const OFFICIAL_LABEL_EN = "Official site";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Register the links one contest's payload declares, if they are not registered
 * already. Returns how many rows were actually inserted.
 *
 * `extra_links` are registered as `other` — "in the catalog, not classified".
 * Their labels are hand-written things like "赛事日历聚合", and inferring a kind
 * from a label would be inventing exactly the first-party/third-party line this
 * table exists to keep honest. Reclassifying is a click in the console and leaves
 * a record that somebody actually made the call.
 */
export async function ensureContestSources(slug: string): Promise<number> {
  const sql = await getSql();
  const rows = await sql<{ payload: ContestPayload }>`
    select payload from contests where slug = ${slug}
  `;
  const payload = rows[0]?.payload;
  if (!payload) return 0;

  let inserted = 0;

  const official = text(payload.official_url);
  if (official) {
    const added = await sql<{ id: number }>`
      insert into contest_sources
        (contest_slug, kind, label_zh, label_en, href, sort_order, created_at, updated_at)
      values (${slug}, 'official', ${OFFICIAL_LABEL_ZH}, ${OFFICIAL_LABEL_EN}, ${official}, 0, now(), now())
      on conflict (contest_slug, href) do nothing
      returning id
    `;
    inserted += added.length;
  }

  const extra = Array.isArray(payload.extra_links) ? payload.extra_links : [];
  let order = 1;
  for (const entry of extra) {
    const link = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const href = text(link.href);
    if (!href) continue;
    const added = await sql<{ id: number }>`
      insert into contest_sources
        (contest_slug, kind, label_zh, label_en, href, sort_order, created_at, updated_at)
      values (
        ${slug}, 'other', ${text(link.label_zh)}, ${text(link.label_en)}, ${href},
        ${order}, now(), now()
      )
      on conflict (contest_slug, href) do nothing
      returning id
    `;
    inserted += added.length;
    order += 1;
  }

  return inserted;
}

/**
 * Register missing links for every contest.
 *
 * The safety net behind the console: if somebody edits a contest's payload
 * through a path that bypasses `upsertRow`, or a row is deleted by hand in the
 * database, this puts the registry back in step without touching judgements.
 */
export async function ensureAllContestSources(): Promise<{ contests: number; inserted: number }> {
  const sql = await getSql();
  const rows = await sql<{ slug: string }>`select slug from contests order by slug`;
  let inserted = 0;
  for (const row of rows) inserted += await ensureContestSources(row.slug);
  return { contests: rows.length, inserted };
}
