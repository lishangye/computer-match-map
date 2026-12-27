import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/account-input";
import {
  consoleListUsers,
  consoleRevokeSessions,
  consoleSetRole,
  consoleUnlockAuthGuard,
  consoleUpdateUser,
  type ConsoleUser,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/users")({
  component: ConsoleUsers,
});

const fieldClass =
  "mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100";

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (message === "Last admin") return "不能移除最后一位管理员";
  if (message === "Bootstrap admin") return "不能降权引导管理员";
  if (message === "Bad name") return "姓名需为 1–80 个字符";
  if (message === "Bad email") return "邮箱格式不正确";
  if (message === "Bad password") return `密码至少 ${MIN_PASSWORD_LENGTH} 位，最多 ${MAX_PASSWORD_LENGTH} 位`;
  if (message === "Email taken") return "该邮箱已被其他账号使用";
  if (message === "Unknown user") return "用户不存在";
  return message || "Error";
}

function ConsoleUsers() {
  const [rows, setRows] = useState<ConsoleUser[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const paging = usePaging(20);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", email: "", password: "" });

  const reload = (page = paging, search = query) =>
    consoleListUsers({ data: { limit: page.limit, offset: page.offset, q: search } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(errorText(err)));

  useEffect(() => {
    void reload(paging, query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging.limit, paging.offset, query]);

  const openEdit = (row: ConsoleUser) => {
    setError("");
    setNotice("");
    setEditing(row.id);
    setDraft({ name: row.name, email: row.email, password: "" });
  };

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setBusy(editing);
    setError("");
    setNotice("");
    void consoleUpdateUser({
      data: {
        userId: editing,
        name: draft.name,
        email: draft.email,
        password: draft.password,
      },
    })
      .then((result) => {
        setNotice(result.passwordChanged ? "已保存，该用户的登录会话已退出" : "已保存");
        setEditing(null);
        return reload();
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(null));
  };

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    // A narrower filter must return to the first page, or a search on page 3
    // of the unfiltered list renders an empty page that reads as "no users".
    paging.reset();
    setQuery(q.trim());
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">用户与角色</h2>
        <p className="mt-1 text-sm text-slate-400">
          可修改姓名、邮箱和密码。改密码后该账号会被退出登录。仅邮箱密码账号可直接用新密码登录；只绑了第三方的账号也会补上邮箱密码。
          被暴力尝试锁定的账号会显示「已锁定」，可一键解锁。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {notice ? <p className="text-sm text-cyan-300">{notice}</p> : null}
      <form onSubmit={onSearch} className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="按姓名或邮箱搜索…"
          className="h-10 min-w-[16rem] flex-1 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
        />
        <button type="submit" className="h-10 rounded-lg border border-white/15 px-3 text-sm">
          搜索
        </button>
        {query ? (
          <button
            type="button"
            className="h-10 rounded-lg border border-white/15 px-3 text-sm"
            onClick={() => {
              setQ("");
              paging.reset();
              setQuery("");
            }}
          >
            清除
          </button>
        ) : null}
      </form>
      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="用户" />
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
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">
                  {row.name}{" "}
                  {row.isBootstrap ? (
                    <span className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] uppercase text-amber-200">
                      bootstrap
                    </span>
                  ) : null}
                  {row.lockedUntil ? (
                    <span
                      data-testid="user-locked-badge"
                      title={`锁定至 ${row.lockedUntil}`}
                      className="ml-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-200"
                    >
                      已锁定
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-sm text-slate-400">{row.email}</p>
                <p className="text-xs text-slate-500">
                  {row.role} · sessions {row.sessionCount} · {row.createdAt.slice(0, 19)}
                  {row.lockedUntil ? ` · 锁定至 ${row.lockedUntil.slice(0, 19)}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy === row.id}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                  onClick={() => (editing === row.id ? setEditing(null) : openEdit(row))}
                >
                  {editing === row.id ? "收起" : "编辑资料"}
                </button>
                {row.lockedUntil ? (
                  <button
                    type="button"
                    data-testid="user-unlock"
                    disabled={busy === row.id}
                    className="h-10 rounded-lg border border-amber-500/40 px-3 text-sm text-amber-200 disabled:opacity-40"
                    onClick={() => {
                      setBusy(row.id);
                      setError("");
                      setNotice("");
                      void consoleUnlockAuthGuard({ data: { email: row.email } })
                        .then(() => {
                          setNotice("已解锁该账号");
                          return reload();
                        })
                        .catch((err: unknown) => setError(errorText(err)))
                        .finally(() => setBusy(null));
                    }}
                  >
                    解锁
                  </button>
                ) : null}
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
                      .catch((err: unknown) => setError(errorText(err)))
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
                      .catch((err: unknown) => setError(errorText(err)))
                      .finally(() => setBusy(null));
                  }}
                >
                  吊销会话
                </button>
              </div>
            </div>
            {editing === row.id ? (
              <form onSubmit={onSave} className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
                <label className="block text-sm text-slate-400">
                  姓名
                  <input
                    required
                    maxLength={80}
                    value={draft.name}
                    onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                    className={fieldClass}
                  />
                </label>
                <label className="block text-sm text-slate-400">
                  邮箱
                  <input
                    required
                    type="email"
                    maxLength={254}
                    autoComplete="off"
                    value={draft.email}
                    onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))}
                    className={fieldClass}
                  />
                </label>
                <label className="block text-sm text-slate-400 sm:col-span-2">
                  新密码
                  <input
                    type="password"
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={MAX_PASSWORD_LENGTH}
                    autoComplete="new-password"
                    placeholder="留空则不修改"
                    value={draft.password}
                    onChange={(event) => setDraft((current) => ({ ...current, password: event.target.value }))}
                    className={fieldClass}
                  />
                </label>
                <div className="flex gap-2 sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy === row.id}
                    className="h-11 rounded-lg bg-cyan-500/20 px-4 text-sm text-cyan-100 disabled:opacity-40"
                  >
                    {busy === row.id ? "保存中" : "保存"}
                  </button>
                  <button
                    type="button"
                    className="h-11 rounded-lg border border-white/15 px-4 text-sm"
                    onClick={() => setEditing(null)}
                  >
                    取消
                  </button>
                </div>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}