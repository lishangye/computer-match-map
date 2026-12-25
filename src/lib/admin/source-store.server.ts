import { getSql } from "@/lib/db";
import { SourceInputError, type SourceInput } from "@/lib/sources";

/**
 * Persist one source-registry row.
 *
 * Editing an existing row is keyed by `id`. The previous implementation always
 * inserted with `on conflict (contest_slug, href)`, which meant changing an
 * existing row's URL created a second row and left the old link behind — the
 * edit looked saved only because the new row showed up. New rows still use the
 * href unique constraint so a double-submit is idempotent.
 */
export async function saveSourceRow(data: SourceInput): Promise<{ id: number }> {
  const sql = await getSql();
  const contest = await sql<{ slug: string }>`select slug from contests where slug = ${data.contestSlug}`;
  if (!contest[0]) throw new SourceInputError("contestSlug", "赛事不存在 / Unknown contest");

  if (data.id !== undefined) {
    const clash = await sql<{ id: number }>`
      select id from contest_sources
      where contest_slug = ${data.contestSlug} and href = ${data.href} and id <> ${data.id}
      limit 1
    `;
    if (clash[0]) {
      throw new SourceInputError("href", "该链接已登记 / This URL is already registered for this contest");
    }
    const rows = await sql<{ id: number }>`
      update contest_sources set
        contest_slug = ${data.contestSlug},
        kind = ${data.kind},
        label_zh = ${data.labelZh},
        label_en = ${data.labelEn},
        href = ${data.href},
        broken = ${data.broken},
        note_zh = ${data.noteZh},
        note_en = ${data.noteEn},
        sort_order = ${data.sortOrder},
        -- Only a deliberate check stamps this; re-saving a label preserves the old stamp.
        checked_at = case when ${data.checked} then now() else checked_at end,
        updated_at = now()
      where id = ${data.id}
      returning id
    `;
    if (!rows[0]) throw new SourceInputError("id", "源头记录不存在 / Source not found");
    return { id: Number(rows[0].id) };
  }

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
      checked_at = case
        when excluded.checked_at is not null then excluded.checked_at
        else contest_sources.checked_at
      end,
      updated_at = now()
    returning id
  `;
  return { id: Number(rows[0]?.id ?? 0) };
}
