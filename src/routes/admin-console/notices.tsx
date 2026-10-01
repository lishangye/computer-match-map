import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  consoleCreateNotice,
  consoleDeleteNotice,
  consoleListNotices,
  consoleUpdateNotice,
  type ConsoleNotice,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/notices")({
  component: ConsoleNotices,
});

const empty = { titleZh: "", titleEn: "", bodyZh: "", bodyEn: "" };

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (message === "Missing fields") return "请填完整中英标题与正文";
  if (message === "Unknown notice") return "公告不存在（可能已被删除）";
  return message || "Error";
}

function ConsoleNotices() {
  const [rows, setRows] = useState<ConsoleNotice[]>([]);
  const [total, setTotal] = useState(0);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState<number | null>(null);
  const paging = usePaging(20);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = (page = paging) =>
    consoleListNotices({ data: { limit: page.limit, offset: page.offset } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(errorText(err)));

  useEffect(() => {
    void reload(paging);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging.limit, paging.offset]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const request = editingId
      ? consoleUpdateNotice({ data: { id: editingId, ...form } })
      : consoleCreateNotice({ data: form });
    void request
      .then(() => {
        setForm(empty);
        setEditingId(null);
        return reload();
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  const startEdit = (notice: ConsoleNotice) => {
    setError("");
    setForm({
      titleZh: notice.titleZh,
      titleEn: notice.titleEn,
      bodyZh: notice.bodyZh,
      bodyEn: notice.bodyEn,
    });
    setEditingId(notice.id);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">站点公告</h2>
        <p className="mt-1 text-sm text-slate-400">
          发布到前台首页的中英双语公告。点「编辑」可修改已发布的公告，会保留原作者与发布时间。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2">
        {(
          [
            ["titleZh", "标题（中）"],
            ["titleEn", "Title (EN)"],
            ["bodyZh", "正文（中）"],
            ["bodyEn", "Body (EN)"],
          ] as const
        ).map(([key, label]) =>
          key.startsWith("body") ? (
            <label key={key} className="block text-xs text-slate-400">
              {label}
              <textarea
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 min-h-24 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 py-2 text-base text-slate-100"
              />
            </label>
          ) : (
            <label key={key} className="block text-xs text-slate-400">
              {label}
              <input
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
              />
            </label>
          ),
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60"
          >
            {busy ? "保存中…" : editingId ? "保存修改" : "发布公告"}
          </button>
          {editingId ? (
            <button
              type="button"
              className="h-11 rounded-lg border border-white/15 px-4 text-sm"
              onClick={() => {
                setForm(empty);
                setEditingId(null);
              }}
            >
              取消编辑
            </button>
          ) : null}
        </div>
      </form>
      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="公告" />
      <Pager
        total={total}
        limit={paging.limit}
        offset={paging.offset}
        onChange={(next) => {
          paging.setLimit(next.limit);
          paging.setOffset(next.offset);
        }}
      />
      <ul className="space-y-2">
        {rows.map((notice) => (
          <li key={notice.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{notice.titleZh}</p>
                <p className="text-sm text-slate-400">{notice.titleEn}</p>
                {/* Both bodies render. The English one used to be fetched and
                    typed but never displayed, so an operator could not proof
                    what English readers actually see. */}
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <p className="whitespace-pre-wrap rounded-lg bg-black/20 p-2 text-sm text-slate-300">
                    <span className="block text-[10px] uppercase tracking-wide text-slate-500">中文</span>
                    {notice.bodyZh}
                  </p>
                  <p className="whitespace-pre-wrap rounded-lg bg-black/20 p-2 text-sm text-slate-300">
                    <span className="block text-[10px] uppercase tracking-wide text-slate-500">English</span>
                    {notice.bodyEn}
                  </p>
                </div>
                <p className="mt-2 text-[11px] text-slate-600">
                  #{notice.id} · 发布 {notice.createdAt.slice(0, 19)}
                  {notice.updatedAt !== notice.createdAt
                    ? ` · 最后修改 ${notice.updatedAt.slice(0, 19)}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-2">
                <button
                  type="button"
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() => startEdit(notice)}
                >
                  编辑
                </button>
                <button
                  type="button"
                  className="h-10 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200"
                  onClick={() => {
                    if (!window.confirm(`确认删除公告「${notice.titleZh}」？`)) return;
                    void consoleDeleteNotice({ data: notice.id })
                      .then(() => reload())
                      .catch((err: unknown) => setError(errorText(err)));
                  }}
                >
                  删除
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
