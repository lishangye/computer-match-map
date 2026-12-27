import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  consoleExportAudits,
  consoleListAudits,
  type ConsoleAudit,
  type ConsoleAuditFilter,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { downloadText, usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/logs")({
  component: ConsoleLogs,
});

/** All fields required and string-typed: this is the form's own shape. */
type DraftFilter = Required<ConsoleAuditFilter>;

const emptyFilter: DraftFilter = {
  action: "",
  actor: "",
  targetType: "",
  targetId: "",
  from: "",
  to: "",
};

function ConsoleLogs() {
  const [rows, setRows] = useState<ConsoleAudit[]>([]);
  const [total, setTotal] = useState(0);
  const [draft, setDraft] = useState<DraftFilter>(emptyFilter);
  const [filter, setFilter] = useState<DraftFilter>(emptyFilter);
  const paging = usePaging(50);
  const [error, setError] = useState("");
  const [exportNote, setExportNote] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setError("");
    void consoleListAudits({ data: { limit: paging.limit, offset: paging.offset, ...filter } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"));
  }, [paging.limit, paging.offset, filter]);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    // Filters and paging interact: a narrower filter has fewer rows, so keeping
    // the old offset could land past the end and render an empty page.
    paging.reset();
    setFilter({ ...draft, action: draft.action.trim() });
  };

  const onExport = () => {
    setExporting(true);
    setExportNote("");
    setError("");
    void consoleExportAudits({ data: filter })
      .then((result) => {
        downloadText(result.filename, result.contentType, result.body);
        // The export is the whole filtered set, not the visible page, and it
        // says so — including when the cap dropped rows.
        setExportNote(
          result.truncated > 0
            ? `已导出 ${result.written} 条；另有 ${result.truncated} 条超过单次上限未包含。`
            : `已导出全部 ${result.written} 条。`,
        );
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"))
      .finally(() => setExporting(false));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">应用审计日志</h2>
        <p className="mt-1 text-sm text-slate-400">
          结构化 <code className="rounded bg-black/30 px-1">audit_logs</code>
          ：登录建会话、注册、角色变更、公告与赛事覆盖等。所有筛选条件为「且」关系。
        </p>
      </div>
      <form onSubmit={onSearch} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block text-xs text-slate-400">
          action 前缀（如 admin. / agent.）
          <input
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
            placeholder="admin."
            className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-400">
          actor（含 agent:token:）
          <input
            value={draft.actor}
            onChange={(e) => setDraft({ ...draft, actor: e.target.value })}
            className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-400">
          target_type（contest / notice / user…）
          <input
            value={draft.targetType}
            onChange={(e) => setDraft({ ...draft, targetType: e.target.value })}
            className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-400">
          target_id（含 noip）
          <input
            value={draft.targetId}
            onChange={(e) => setDraft({ ...draft, targetId: e.target.value })}
            className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-400">
          起始日期（含）
          <input
            type="date"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-400">
          结束日期（含当天）
          <input
            type="date"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
            className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
          <button type="submit" className="h-10 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14]">
            查询
          </button>
          <button
            type="button"
            className="h-10 rounded-lg border border-white/15 px-3 text-sm"
            onClick={() => {
              setDraft(emptyFilter);
              paging.reset();
              setFilter(emptyFilter);
            }}
          >
            重置
          </button>
          <button
            type="button"
            disabled={exporting}
            className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
            onClick={onExport}
          >
            {exporting ? "导出中…" : "导出 CSV（当前筛选）"}
          </button>
          {exportNote ? <span className="text-xs text-cyan-300">{exportNote}</span> : null}
        </div>
      </form>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="日志" />
      <Pager
        total={total}
        limit={paging.limit}
        offset={paging.offset}
        onChange={(next) => {
          paging.setLimit(next.limit);
          paging.setOffset(next.offset);
        }}
      />
      {rows.length === 0 ? <p className="text-sm text-slate-500">暂无日志。</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-mono text-cyan-200">{row.action}</p>
              <p className="text-xs text-slate-500">
                #{row.id} · {row.createdAt.slice(0, 19)}
              </p>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              actor {row.actorId ?? "—"} · {row.targetType ?? "—"}/{row.targetId ?? "—"} · IP{" "}
              {row.ipAddress ?? "—"}
            </p>
            {/* user_agent was selected and typed but never rendered here, even
                though the sessions page shows the same field. A log entry you
                cannot attribute to a client is a log entry you cannot act on. */}
            {row.userAgent ? (
              <p className="mt-1 break-all text-[11px] text-slate-500">UA {row.userAgent}</p>
            ) : null}
            {row.detail ? (
              <pre className="mt-2 overflow-x-auto rounded-lg bg-black/40 p-2 text-[11px] text-slate-400">
                {row.detail}
              </pre>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
