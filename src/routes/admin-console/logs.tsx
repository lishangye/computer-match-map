import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { consoleListAudits, type ConsoleAudit } from "@/lib/admin/console.functions";

export const Route = createFileRoute("/admin-console/logs")({
  component: ConsoleLogs,
});

function ConsoleLogs() {
  const [rows, setRows] = useState<ConsoleAudit[]>([]);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");

  const reload = (action = filter) =>
    consoleListAudits({ data: { limit: 120, action: action.trim() || undefined } })
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">应用审计日志</h2>
        <p className="mt-1 text-sm text-slate-400">
          结构化 <code className="rounded bg-black/30 px-1">audit_logs</code>
          ：登录建会话、注册、角色变更、公告与赛事覆盖等。
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="按 action 过滤，如 auth.session_create"
          className="h-11 min-w-[16rem] flex-1 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
        />
        <button
          type="button"
          className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14]"
          onClick={() => void reload(filter)}
        >
          查询
        </button>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {rows.length === 0 ? <p className="text-sm text-slate-500">暂无日志。</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-mono text-cyan-200">{row.action}</p>
              <p className="text-xs text-slate-500">{row.createdAt.slice(0, 19)}</p>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              actor {row.actorId ?? "—"} · {row.targetType ?? "—"}/{row.targetId ?? "—"} · IP{" "}
              {row.ipAddress ?? "—"}
            </p>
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
