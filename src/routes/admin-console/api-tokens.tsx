import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  consoleCreateApiToken,
  consoleListApiTokens,
  consoleRevokeApiToken,
  type ConsoleApiToken,
} from "@/lib/admin/console.functions";

export const Route = createFileRoute("/admin-console/api-tokens")({
  component: ConsoleApiTokens,
});

function ConsoleApiTokens() {
  const [rows, setRows] = useState<ConsoleApiToken[]>([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState("contests:read,contests:write");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);

  const reload = () =>
    consoleListApiTokens()
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload();
  }, []);

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFreshToken(null);
    void consoleCreateApiToken({
      data: {
        name,
        scopes,
        webhookUrl: webhookUrl.trim() || null,
      },
    })
      .then((result) => {
        setFreshToken(result.token);
        setName("");
        setWebhookUrl("");
        return reload();
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">Agent API Tokens</h2>
        <p className="mt-1 text-sm text-slate-400">
          为自动化 Agent 签发 Bearer Token。完整 token 仅创建时显示一次；也可使用环境变量{" "}
          <code className="rounded bg-black/30 px-1">ADMIN_API_TOKEN</code> /{" "}
          <code className="rounded bg-black/30 px-1">ATLAS_AGENT_TOKEN</code>。
          文档见 <code className="rounded bg-black/30 px-1">docs/agent-api.md</code>。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {freshToken ? (
        <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm">
          <p className="font-medium text-cyan-100">请立即复制完整 Token（只显示一次）</p>
          <code className="mt-2 block break-all rounded bg-black/40 px-3 py-2 text-cyan-50">{freshToken}</code>
          <button
            type="button"
            className="mt-2 h-9 rounded-lg border border-white/15 px-3 text-xs"
            onClick={() => {
              void navigator.clipboard?.writeText(freshToken);
            }}
          >
            复制
          </button>
        </div>
      ) : null}
      <form
        onSubmit={onCreate}
        className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2"
      >
        <label className="block text-xs text-slate-400">
          名称
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
            placeholder="e.g. contest-agent"
          />
        </label>
        <label className="block text-xs text-slate-400">
          scopes（逗号分隔）
          <input
            value={scopes}
            onChange={(e) => setScopes(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-400 sm:col-span-2">
          webhook_url（预留，可选）
          <input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
            placeholder="https://example.com/hooks/atlas"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60 sm:col-span-2"
        >
          {busy ? "创建中…" : "创建 Token"}
        </button>
      </form>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium">
                  {row.name}{" "}
                  <span className="text-xs text-slate-500">{row.tokenPrefix}…</span>
                  {row.revokedAt ? (
                    <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] uppercase text-rose-200">
                      revoked
                    </span>
                  ) : (
                    <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] uppercase text-emerald-100">
                      active
                    </span>
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  scopes: {row.scopes}
                  {row.webhookUrl ? ` · webhook: ${row.webhookUrl}` : ""}
                </p>
                <p className="text-xs text-slate-600">
                  created {row.createdAt}
                  {row.lastUsedAt ? ` · last used ${row.lastUsedAt}` : " · never used"}
                  {row.revokedAt ? ` · revoked ${row.revokedAt}` : ""}
                </p>
              </div>
              {!row.revokedAt ? (
                <button
                  type="button"
                  disabled={busy}
                  className="h-10 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200 disabled:opacity-40"
                  onClick={() => {
                    if (!window.confirm(`撤销 token ${row.name}？`)) return;
                    setBusy(true);
                    void consoleRevokeApiToken({ data: row.id })
                      .then(() => reload())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
                      .finally(() => setBusy(false));
                  }}
                >
                  撤销
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
