/**
 * Shared console widgets: the page summary line, the pager, and a section
 * wrapper.
 *
 * These exist because the paged lists all needed the same things, and writing
 * them per page produced four lists that quietly truncated. `PageMeta` is the
 * important one: it always renders the real total, so "there are more rows" is
 * stated rather than inferred from a list that happens to end.
 *
 * Only components live here; hooks and the download helper are in
 * `paging-ui.ts` so React Fast Refresh keeps working.
 */
import type { ReactNode } from "react";
import { pageCount, pageSummary } from "@/lib/admin/pagination";
import { PAGE_SIZES } from "@/lib/admin/paging-ui";

/** "第 21–40 条 / 共 137 条" plus a warning when rows are still on the table. */
export function PageMeta({
  shown,
  total,
  offset,
  label,
}: {
  shown: number;
  total: number;
  offset: number;
  label: string;
}) {
  const summary = pageSummary({ shown, total, offset });
  return (
    <p className="text-xs text-slate-500">
      {label} 第 {summary.from}–{summary.to} 条 / 共 {summary.total} 条
      {summary.remaining > 0 ? (
        <span className="ml-2 text-amber-300/90">（还有 {summary.remaining} 条未显示，请翻页或导出）</span>
      ) : null}
    </p>
  );
}

export function Pager({
  total,
  limit,
  offset,
  onChange,
}: {
  total: number;
  limit: number;
  offset: number;
  onChange: (next: { limit: number; offset: number }) => void;
}) {
  const pages = pageCount(total, limit);
  const current = Math.floor(offset / Math.max(limit, 1)) + 1;
  if (total <= limit) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={offset === 0}
        className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-40"
        onClick={() => onChange({ limit, offset: Math.max(offset - limit, 0) })}
      >
        上一页
      </button>
      <span className="text-xs text-slate-400">
        第 {current} / {pages} 页
      </span>
      <button
        type="button"
        disabled={current >= pages}
        className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-40"
        onClick={() => onChange({ limit, offset: offset + limit })}
      >
        下一页
      </button>
      <select
        value={limit}
        onChange={(event) => onChange({ limit: Number(event.target.value), offset: 0 })}
        className="h-9 rounded-lg border border-white/15 bg-[#0a0e14] px-2 text-xs"
      >
        {PAGE_SIZES.map((size) => (
          <option key={size} value={size}>
            每页 {size}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium uppercase tracking-wide text-slate-400">{title}</h3>
      {children}
    </section>
  );
}
