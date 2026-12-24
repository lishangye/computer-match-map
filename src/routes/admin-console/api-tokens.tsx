import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  consoleCreateApiToken,
  consoleListApiTokens,
  consoleListWebhookDeliveries,
  consoleRevokeApiToken,
  type ConsoleApiToken,
  type ConsoleWebhookDelivery,
} from "@/lib/admin/console.functions";
import { PageMeta, Pager, Panel } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/api-tokens")({
  component: ConsoleApiTokens,
});

function ConsoleApiTokens() {
  const [rows, setRows] = useState<ConsoleApiToken[]>([]);
  const [total, setTotal] = useState(0);
  const paging = usePaging(20);
  const [deliveries, setDeliveries] = useState<ConsoleWebhookDelivery[]>([]);
  const [deliveryTotal, setDeliveryTotal] = useState(0);
  const deliveryPaging = usePaging(20);
  const [scopeToken, setScopeToken] = useState("");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState("contests:read,contests:write");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [userId, setUserId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);

  const reload = (page = paging) =>
    consoleListApiTokens({ data: { limit: page.limit, offset: page.offset } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  const reloadDeliveries = (page = deliveryPaging, token = scopeToken) =>
    consoleListWebhookDeliveries({ data: { limit: page.limit, offset: page.offset, tokenId: token } })
      .then((result) => {
        setDeliveries(result.rows);
        setDeliveryTotal(result.total);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload(paging);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging.limit, paging.offset]);

  useEffect(() => {
    void reloadDeliveries(deliveryPaging, scopeToken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryPaging.limit, deliveryPaging.offset, scopeToken]);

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
        userId: userId.trim() || null,
      },
    })
      .then((result) => {
        setFreshToken(result.token);
        setName("");
        setWebhookUrl("");
        setUserId("");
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
          {/* Was labelled 「预留，可选」 while dispatch was already live on every
              agent mutation. A label that understates what a field does is worse
              than no field: an operator reads "reserved", saves a URL, and
              concludes a broken endpoint means the feature is not implemented. */}
          webhook_url（赛事变更后用 HMAC-SHA256 签名回调，可选）
          <input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
            placeholder="https://example.com/hooks/atlas"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            仅接受 https 公网地址（本机回环可用 http 便于本地接收器）；内网与云元数据地址会在保存时直接拒绝。
            回调失败不会让写入失败，投递结果见下方「Webhook 投递记录」。
          </span>
        </label>
        <label className="block text-xs text-slate-400 sm:col-span-2">
          绑定用户 ID（可选）
          <input
            name="userId"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
            placeholder="留空 = 部署级令牌"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            收藏与备忘按用户存储，所以 Agent 要读写它们，令牌必须绑定到某个用户。填的是 user id
            （用户管理页可见），不是邮箱。留空的令牌调用收藏/备忘接口会返回 403，而不是操作某个默认用户。
          </span>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60 sm:col-span-2"
        >
          {busy ? "创建中…" : "创建 Token"}
        </button>
      </form>
      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="令牌" />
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
                  {row.userId ? ` · 绑定用户: ${row.userId}` : " · 部署级"}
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
      <Panel title="Webhook 投递记录">
        {/*
          The delivery log was written by every agent mutation and had no
          reader: the table, the insert, and the `listWebhookDeliveries` query
          all existed while nothing in the console could show them. A callback
          that has been 404ing for a month looked identical to one that works.
        */}
        <p className="text-xs text-slate-500">
          Agent API 每次改动赛事后的回调结果。投递失败不会影响写入本身，但会在这里留痕。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={scopeToken}
            onChange={(event) => {
              deliveryPaging.reset();
              setScopeToken(event.target.value.trim());
            }}
            placeholder="按 token_id 过滤（留空看全部）"
            className="h-10 min-w-[16rem] flex-1 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
          />
          {scopeToken ? (
            <button
              type="button"
              className="h-10 rounded-lg border border-white/15 px-3 text-sm"
              onClick={() => {
                deliveryPaging.reset();
                setScopeToken("");
              }}
            >
              清除
            </button>
          ) : null}
        </div>
        <PageMeta
          shown={deliveries.length}
          total={deliveryTotal}
          offset={deliveryPaging.offset}
          label="投递"
        />
        <Pager
          total={deliveryTotal}
          limit={deliveryPaging.limit}
          offset={deliveryPaging.offset}
          onChange={(next) => {
            deliveryPaging.setLimit(next.limit);
            deliveryPaging.setOffset(next.offset);
          }}
        />
        {deliveries.length === 0 ? (
          <p className="text-sm text-slate-500">
            暂无投递记录。若某个令牌配了 webhook_url 却一直没有记录，说明 Agent API 从未通过该令牌写入过内容。
          </p>
        ) : null}
        <ul className="space-y-2">
          {deliveries.map((row) => (
            <li
              key={row.id}
              className={`rounded-xl border px-4 py-3 text-sm ${
                row.ok
                  ? "border-emerald-500/20 bg-emerald-500/[0.04]"
                  : "border-rose-500/30 bg-rose-500/[0.05]"
              }`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-mono text-cyan-200">
                  {row.event}
                  {row.slug ? ` · ${row.slug}` : ""}
                </p>
                <p className="text-xs text-slate-500">{row.createdAt.slice(0, 19)}</p>
              </div>
              <p className="mt-1 break-all text-xs text-slate-400">{row.url}</p>
              <p className="mt-1 text-xs">
                <span className={row.ok ? "text-emerald-300" : "text-rose-300"}>
                  {row.ok ? "成功" : "失败"}
                </span>
                <span className="text-slate-500">
                  {row.status === null ? "" : ` · HTTP ${row.status}`} · {row.durationMs}ms
                </span>
                {row.tokenId ? (
                  <span className="ml-2 text-slate-600">{row.tokenId}</span>
                ) : null}
              </p>
              {row.error ? (
                <p className="mt-1 break-all text-[11px] text-rose-300/80">{row.error}</p>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
