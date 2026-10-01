import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  consoleDeleteSession,
  consoleListSessions,
  type ConsoleSession,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/sessions")({
  component: ConsoleSessions,
});

function ConsoleSessions() {
  const [rows, setRows] = useState<ConsoleSession[]>([]);
  const [total, setTotal] = useState(0);
  const paging = usePaging(20);
  const [error, setError] = useState("");

  const reload = (page = paging) =>
    consoleListSessions({ data: { limit: page.limit, offset: page.offset } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload(paging);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging.limit, paging.offset]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">登录会话审计</h2>
        <p className="mt-1 text-sm text-slate-400">当前未过期的 Better Auth 会话（含 IP / UA）。</p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="会话" />
      <Pager
        total={total}
        limit={paging.limit}
        offset={paging.offset}
        onChange={(next) => {
          paging.setLimit(next.limit);
          paging.setOffset(next.offset);
        }}
      />
      {rows.length === 0 ? <p className="text-sm text-slate-500">暂无活跃会话。</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{row.userName}</p>
                <p className="truncate text-sm text-slate-400">{row.userEmail}</p>
                <p className="mt-1 break-all text-xs text-slate-500">
                  IP {row.ipAddress ?? "—"} · {row.createdAt.slice(0, 19)} → {row.expiresAt.slice(0, 19)}
                </p>
                <p className="mt-1 break-all text-xs text-slate-600">{row.userAgent ?? "—"}</p>
              </div>
              <button
                type="button"
                className="h-10 shrink-0 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200"
                onClick={() => {
                  void consoleDeleteSession({ data: row.id })
                    .then(() => reload())
                    .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));
                }}
              >
                结束会话
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
