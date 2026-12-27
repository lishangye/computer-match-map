import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  consoleCreateNotice,
  consoleDeleteNotice,
  consoleListNotices,
  consoleSetNoticeLifecycle,
  consoleUpdateNotice,
  type ConsoleNotice,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/notices")({
  component: ConsoleNotices,
});

type FormState = {
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
  severity: "info" | "warning" | "critical";
  pinned: boolean;
  active: boolean;
  /** `YYYY-MM-DD` in the admin's own terms; blank means no deadline. */
  expiresAt: string;
};

const empty: FormState = {
  titleZh: "",
  titleEn: "",
  bodyZh: "",
  bodyEn: "",
  severity: "info",
  pinned: false,
  active: true,
  expiresAt: "",
};

const SEVERITIES: ReadonlyArray<[FormState["severity"], string]> = [
  ["info", "普通"],
  ["warning", "注意"],
  ["critical", "重要"],
];

/** `expires_at` is a `timestamptz`; the form edits the Shanghai calendar day. */
function toDayInput(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(parsed);
}

function isExpired(notice: ConsoleNotice): boolean {
  return Boolean(notice.expiresAt && new Date(notice.expiresAt).getTime() <= Date.now());
}

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (message === "Missing fields") return "请填完整中英标题与正文";
  if (message === "Unknown notice") return "公告不存在（可能已被删除）";
  return message || "操作失败，请稍后重试";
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
      severity: notice.severity,
      pinned: notice.pinned,
      active: notice.active,
      expiresAt: toDayInput(notice.expiresAt),
    });
    setEditingId(notice.id);
  };

  /**
   * Fast toggles, separate from the full edit.
   *
   * Pinning and expiring are the two actions performed while looking at the live
   * home page, and routing them through the edit form meant re-typing the body
   * to flip a boolean — which is how a notice ends up truncated.
   */
  const setLifecycle = (notice: ConsoleNotice, patch: { pinned?: boolean; active?: boolean; expiresAt?: string }) => {
    setError("");
    void consoleSetNoticeLifecycle({ data: { id: notice.id, ...patch } })
      .then(() => reload())
      .catch((err: unknown) => setError(errorText(err)));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">站点公告</h2>
        <p className="mt-1 text-sm text-slate-400">
          发布到前台首页的中英双语公告。点「编辑」可修改已发布的公告，会保留原作者与发布时间。
          设置「到期时间」后过期自动从前台和 RSS 消失；「显示中」可以随时手动下架而不删除。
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
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <label className="block text-xs text-slate-400">
            级别
            <select
              name="severity"
              value={form.severity}
              onChange={(e) => setForm({ ...form, severity: e.target.value as FormState["severity"] })}
              className="mt-1 h-11 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
            >
              {SEVERITIES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            到期时间（留空 = 永不过期）
            <input
              type="date"
              name="expiresAt"
              value={form.expiresAt}
              onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
              className="mt-1 h-11 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input
              type="checkbox"
              name="pinned"
              checked={form.pinned}
              onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
              className="h-4 w-4"
            />
            置顶
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input
              type="checkbox"
              name="active"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              className="h-4 w-4"
            />
            显示中
          </label>
        </div>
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
                <p className="mt-2 text-[11px] text-slate-500">
                  #{notice.id} · 发布 {notice.createdAt.slice(0, 19)}
                  {notice.updatedAt !== notice.createdAt
                    ? ` · 最后修改 ${notice.updatedAt.slice(0, 19)}`
                    : ""}
                  {notice.expiresAt ? ` · 到期 ${notice.expiresAt.slice(0, 10)}` : " · 永不过期"}
                </p>
                <p className="mt-1 flex flex-wrap gap-2 text-[11px]">
                  {notice.pinned ? (
                    <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-cyan-200">已置顶</span>
                  ) : null}
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                    {SEVERITIES.find(([v]) => v === notice.severity)?.[1] ?? "普通"}
                  </span>
                  {notice.active ? (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-200">显示中</span>
                  ) : (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-400">已下架</span>
                  )}
                  {isExpired(notice) ? (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">已过期</span>
                  ) : null}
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
                  data-testid={`pin-${notice.id}`}
                  aria-pressed={notice.pinned}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() => setLifecycle(notice, { pinned: !notice.pinned })}
                >
                  {notice.pinned ? "取消置顶" : "置顶"}
                </button>
                <button
                  type="button"
                  data-testid={`active-${notice.id}`}
                  aria-pressed={notice.active}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() => setLifecycle(notice, { active: !notice.active })}
                >
                  {notice.active ? "下架" : "重新上架"}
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
