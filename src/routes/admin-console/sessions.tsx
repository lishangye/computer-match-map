import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  consoleDeleteSession,
  consoleListAuthGuards,
  consoleListRecentAuthFailures,
  consoleListSessions,
  consoleUnlockAuthGuard,
  type ConsoleAuthFailure,
  type ConsoleAuthGuard,
  type ConsoleSession,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/sessions")({
  component: ConsoleSessions,
});

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "操作失败，请稍后重试";
}

function ConsoleSessions() {
  const [rows, setRows] = useState<ConsoleSession[]>([]);
  const [total, setTotal] = useState(0);
  const paging = usePaging(20);
  const [error, setError] = useState("");
  const [guards, setGuards] = useState<ConsoleAuthGuard[]>([]);
  const [lockedCount, setLockedCount] = useState(0);
  const [failures, setFailures] = useState<ConsoleAuthFailure[]>([]);
  const [securityError, setSecurityError] = useState("");
  const [notice, setNotice] = useState("");
  const [unlocking, setUnlocking] = useState<string | null>(null);

  const reload = (page = paging) =>
    consoleListSessions({ data: { limit: page.limit, offset: page.offset } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(errorMessage(err)));

  const reloadSecurity = () =>
    Promise.all([
      consoleListAuthGuards({ data: { limit: 50 } }),
      consoleListRecentAuthFailures(),
    ])
      .then(([guardResult, failureRows]) => {
        setGuards(guardResult.rows);
        setLockedCount(guardResult.lockedCount);
        setFailures(failureRows);
        setSecurityError("");
      })
      .catch((err: unknown) => setSecurityError(errorMessage(err)));

  useEffect(() => {
    void reload(paging);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging.limit, paging.offset]);

  useEffect(() => {
    void reloadSecurity();
  }, []);

  return (
    <div className="space-y-6">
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
                <p className="mt-1 break-all text-xs text-slate-500">{row.userAgent ?? "—"}</p>
              </div>
              <button
                type="button"
                className="h-10 shrink-0 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200"
                onClick={() => {
                  void consoleDeleteSession({ data: row.id })
                    .then(() => reload())
                    .catch((err: unknown) => setError(errorMessage(err)));
                }}
              >
                结束会话
              </button>
            </div>
          </li>
        ))}
      </ul>

      <section
        data-testid="auth-guards-section"
        className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
      >
        <div>
          <h3 className="text-lg font-semibold">登录防护（锁定与失败计数）</h3>
          <p className="mt-1 text-sm text-slate-400">
            当前被锁定或累计失败的账号 / IP。解锁会清除该桶的失败计数与锁定，并记入审计日志。锁定中 {lockedCount} 个。
          </p>
        </div>
        {securityError ? <p className="text-sm text-rose-400">{securityError}</p> : null}
        {notice ? <p className="text-sm text-cyan-300">{notice}</p> : null}
        {guards.length === 0 ? (
          <p className="text-sm text-slate-500">当前没有被锁定或累计失败的账号/IP。</p>
        ) : (
          <ul className="space-y-2">
            {guards.map((guard) => (
              <li
                key={guard.bucketKey}
                data-testid="auth-guard-row"
                data-bucket-key={guard.bucketKey}
                className="rounded-lg border border-white/10 bg-[#0a0e14] px-3 py-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                        {guard.scope}
                      </span>
                      <span className="break-all">{guard.subjectLabel || guard.bucketKey}</span>
                      {guard.isLocked ? (
                        <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-200">
                          已锁定
                        </span>
                      ) : (
                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200">
                          失败计数
                        </span>
                      )}
                    </p>
                    <p className="break-all text-xs text-slate-500">
                      {guard.bucketKey} · 失败 {guard.failCount} · 尝试 {guard.attemptCount}
                      {guard.lockedUntil ? ` · 锁定至 ${guard.lockedUntil.slice(0, 19)}` : ""}
                      {guard.lastFailedAt ? ` · 最近失败 ${guard.lastFailedAt.slice(0, 19)}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="auth-guard-unlock"
                    disabled={unlocking === guard.bucketKey}
                    className="h-10 shrink-0 rounded-lg border border-amber-500/40 px-3 text-sm text-amber-200 disabled:opacity-40"
                    onClick={() => {
                      setUnlocking(guard.bucketKey);
                      setNotice("");
                      setSecurityError("");
                      void consoleUnlockAuthGuard({ data: { bucketKey: guard.bucketKey } })
                        .then(() => {
                          setNotice(`已解锁并清除 ${guard.subjectLabel || guard.bucketKey}`);
                          return Promise.all([reloadSecurity(), reload()]);
                        })
                        .catch((err: unknown) => setSecurityError(errorMessage(err)))
                        .finally(() => setUnlocking(null));
                    }}
                  >
                    {unlocking === guard.bucketKey ? "解除中" : "解锁"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        data-testid="auth-failures-section"
        className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
      >
        <div>
          <h3 className="text-lg font-semibold">最近失败的登录</h3>
          <p className="mt-1 text-sm text-slate-400">
            最近 30 条失败/锁定事件（来自 audit_logs，绝不包含密码）。
          </p>
        </div>
        {failures.length === 0 ? (
          <p className="text-sm text-slate-500">还没有失败登录记录。</p>
        ) : (
          <ul className="space-y-2">
            {failures.map((failure) => (
              <li
                key={failure.id}
                data-testid="auth-failure-row"
                className="rounded-lg border border-white/10 bg-[#0a0e14] px-3 py-2 text-xs text-slate-400"
              >
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-slate-200">{failure.action}</span>
                  <span className="break-all text-slate-300">{failure.targetId ?? "—"}</span>
                  <span className="text-slate-500">{failure.createdAt.slice(0, 19)}</span>
                </p>
                <p className="mt-1 break-all text-slate-500">
                  IP {failure.ipAddress ?? "—"}
                  {failure.detail ? ` · ${failure.detail.slice(0, 200)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
