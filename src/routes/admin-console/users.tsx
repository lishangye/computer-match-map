import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  consoleListUsers,
  consoleRevokeSessions,
  consoleSetRole,
  type ConsoleUser,
} from "@/lib/admin/console.functions";

export const Route = createFileRoute("/admin-console/users")({
  component: ConsoleUsers,
});

function ConsoleUsers() {
  const [rows, setRows] = useState<ConsoleUser[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const reload = () =>
    consoleListUsers()
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload();
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">用户与角色</h2>
        <p className="mt-1 text-sm text-slate-400">管理登录账号、管理员权限，并可吊销其全部会话。</p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
          >
            <div className="min-w-0">
              <p className="font-medium">
                {row.name}{" "}
                {row.isBootstrap ? (
                  <span className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] uppercase text-amber-200">
                    bootstrap
                  </span>
                ) : null}
              </p>
              <p className="truncate text-sm text-slate-400">{row.email}</p>
              <p className="text-xs text-slate-500">
                {row.role} · sessions {row.sessionCount} · {row.createdAt.slice(0, 19)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy === row.id || row.isBootstrap}
                className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                onClick={() => {
                  const next = row.role === "admin" ? "user" : "admin";
                  setBusy(row.id);
                  setError("");
                  void consoleSetRole({ data: { userId: row.id, role: next } })
                    .then(() => reload())
                    .catch((err: unknown) => {
                      const message = err instanceof Error ? err.message : "";
                      setError(
                        message === "Last admin"
                          ? "不能移除最后一位管理员"
                          : message === "Bootstrap admin"
                            ? "不能降权引导管理员"
                            : message || "Error",
                      );
                    })
                    .finally(() => setBusy(null));
                }}
              >
                {row.role === "admin" ? "降为用户" : "设为管理员"}
              </button>
              <button
                type="button"
                disabled={busy === row.id || row.sessionCount === 0}
                className="h-10 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200 disabled:opacity-40"
                onClick={() => {
                  setBusy(row.id);
                  void consoleRevokeSessions({ data: row.id })
                    .then(() => reload())
                    .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
                    .finally(() => setBusy(null));
                }}
              >
                吊销会话
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
