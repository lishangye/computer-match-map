/**
 * Agent API Bearer auth.
 *
 * Accepted credentials (first match wins):
 * 1. Env fallback: ADMIN_API_TOKEN or ATLAS_AGENT_TOKEN (full plain secret)
 * 2. DB row in admin_api_tokens (sha256 hex of full token), not revoked
 *
 * Extension points for new resources under /api/agent/v1/*:
 * - Reuse requireAgentAuth(request, requiredScopes)
 * - Add scope strings like "contests:read" / "contests:write" (comma-separated on token)
 * - Write audit_logs via writeAudit on mutating handlers
 * - Keep response envelope { ok, data } / { ok:false, error:{code,message} }
 */
import { createHash, randomBytes } from "node:crypto";
import { writeAudit } from "@/lib/audit.server";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import {
  AGENT_IP_QUOTA,
  AGENT_READ_QUOTA,
  AGENT_WRITE_QUOTA,
  consumeDbQuota,
  type Quota,
} from "@/lib/agent/rate-limit.server";
import { consumeMemoryQuota } from "@/lib/agent/rate-limit";
import { validateWebhookUrl } from "@/lib/agent/webhook-url";

export const AGENT_API_VERSION = "1";

export type AgentAuth = {
  kind: "env" | "db";
  tokenId: string | null;
  name: string;
  scopes: Set<string>;
  actorId: string;
  /** Where mutations for this token get announced. Null when the token opted out. */
  webhookUrl: string | null;
  /**
   * The reader this token acts as, or null when it is not bound to one.
   *
   * Favorites and notes are per-user rows, so an agent can only reach them by
   * acting as a specific identity. Binding is a property of the TOKEN, not of
   * the request: accepting a `?user=` parameter would let any valid token read
   * and write any reader's saved list by guessing an id. Unbound tokens keep
   * working for everything that is not user-scoped; the personal endpoints
   * return 403 rather than falling back to some default identity.
   */
  userId: string | null;
};

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function parseScopes(raw: string | null | undefined): Set<string> {
  const set = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const s = part.trim();
    if (s) set.add(s);
  }
  if (set.size === 0) {
    // Default for a token minted before the scope list grew. The new entries
    // are all non-sensitive reads over data the site serves publicly anyway
    // (`notices`) or that the caller must already be trusted for
    // (`feedback:write` files a correction, it does not read the queue).
    set.add("contests:read");
    set.add("contests:write");
    set.add("notices:read");
    set.add("reminders:read");
    set.add("feedback:write");
  }
  return set;
}

export function extractBearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

/**
 * A deployment running on the single env token has no token row to hang a
 * webhook off, so it gets one here. Validated the same way as the stored case —
 * an operator must learn their URL is unusable when they set it, not on the
 * first mutation a month later.
 */
function resolveEnvWebhook(): string | null {
  const raw = env("ATLAS_AGENT_WEBHOOK_URL");
  if (!raw) return null;
  const check = validateWebhookUrl(raw);
  if (!check.ok) {
    console.warn(`[agent] ignoring ATLAS_AGENT_WEBHOOK_URL: ${check.reason}`);
    return null;
  }
  return raw;
}

export async function resolveAgentAuth(token: string): Promise<AgentAuth | null> {
  const envToken = env("ADMIN_API_TOKEN") || env("ATLAS_AGENT_TOKEN");
  if (envToken && token === envToken) {
    // A deployment that runs on the single env token has no token row to hang a
    // webhook off, so it gets one here. Validated the same way as the stored
    // case — an operator must learn their URL is unusable at boot, not on the
    // first mutation.
    const envWebhook = resolveEnvWebhook();
    return {
      kind: "env",
      tokenId: null,
      name: "env",
      scopes: new Set(["contests:read", "contests:write", "notices:read", "reminders:read", "feedback:write"]),
      actorId: "agent:env",
      webhookUrl: envWebhook,
      // The env token is deployment-level, not a reader's. It can never reach
      // the personal endpoints, and saying so here beats a silent 403 later.
      userId: null,
    };
  }

  const sql = await getSql();
  const digest = hashToken(token);
  const rows = await sql<{
    id: string;
    name: string;
    scopes: string;
    revoked_at: string | null;
    webhook_url: string | null;
    user_id: string | null;
  }>`
    select id, name, scopes, revoked_at::text as revoked_at, webhook_url, user_id
    from admin_api_tokens
    where token_hash = ${digest}
    limit 1
  `;
  const row = rows[0];
  if (!row || row.revoked_at) return null;

  await sql`
    update admin_api_tokens set last_used_at = now() where id = ${row.id}
  `.catch(() => undefined);

  return {
    kind: "db",
    tokenId: row.id,
    name: row.name,
    scopes: parseScopes(row.scopes),
    actorId: `agent:token:${row.id}`,
    webhookUrl: row.webhook_url ?? null,
    userId: row.user_id ?? null,
  };
}

export function hasScope(auth: AgentAuth, scope: string): boolean {
  if (auth.scopes.has(scope)) return true;
  if (scope.endsWith(":read") && auth.scopes.has(scope.replace(/:read$/, ":write"))) return true;
  return false;
}

/** Best-effort client IP. Only ever used as a rate-limit key, never trusted for authz. */
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

function rateLimited(quota: Quota, cors: HeadersInit): Response {
  return Response.json(
    {
      ok: false as const,
      error: {
        code: "rate_limited",
        message: `Too many requests. Retry in ${quota.retryAfter}s.`,
      },
    },
    {
      status: 429,
      headers: {
        ...cors,
        "Retry-After": String(quota.retryAfter),
        "X-RateLimit-Limit": String(quota.limit),
        "X-RateLimit-Remaining": "0",
      },
    },
  );
}

export async function requireAgentAuth(
  request: Request,
  requiredScope: string,
): Promise<{ auth: AgentAuth } | { response: Response }> {
  if (request.method === "OPTIONS") {
    return { response: corsPreflight(request) };
  }
  const cors = corsHeaders(request);
  const quota = requiredScope.endsWith(":write") ? AGENT_WRITE_QUOTA : AGENT_READ_QUOTA;

  // Layer 1 — unauthenticated traffic, in memory. A rejected request must not
  // cost a database round trip, so this runs before the token is even resolved.
  const ipQuota = consumeMemoryQuota(`agent-ip:${clientIp(request)}`, AGENT_IP_QUOTA);
  if (!ipQuota.allowed) return { response: rateLimited(ipQuota, cors) };

  const token = extractBearer(request);
  if (!token) {
    return { response: jsonError(401, "unauthorized", "Missing Bearer token", cors) };
  }
  const auth = await resolveAgentAuth(token);
  if (!auth) {
    return { response: jsonError(401, "unauthorized", "Invalid token", cors) };
  }
  if (!hasScope(auth, requiredScope)) {
    return { response: jsonError(403, "forbidden", `Missing scope ${requiredScope}`, cors) };
  }

  // Layer 2 — authenticated traffic, in the DB, keyed by actor. This is the one
  // that survives a cold start and holds across instances.
  const actorQuota = await consumeDbQuota(`${requiredScope}:${auth.actorId}`, quota);
  if (!actorQuota.allowed) return { response: rateLimited(actorQuota, cors) };

  return { auth };
}

/**
 * CORS for the Agent API.
 *
 * This was `Access-Control-Allow-Origin: *` with `Authorization` in the allowed
 * headers, which meant any page on the internet could attempt authenticated
 * calls and read the responses. A Bearer token is not ambient (the browser will
 * not attach it by itself), so this was not exploitable on its own — but it
 * meant the API had no opinion about who was calling it, and a token that ever
 * did leak was readable from anywhere.
 *
 * Now: CORS is **off by default**. These endpoints are for server-to-server
 * clients, which ignore CORS entirely, so the strict default costs nothing
 * real. An operator that genuinely needs a browser client opts in per origin
 * with `ATLAS_AGENT_CORS_ORIGINS` (comma-separated exact origins).
 */
export function corsHeaders(request?: Request): HeadersInit {
  const base: Record<string, string> = {
    Vary: "Origin",
  };
  const origin = request?.headers.get("origin");
  if (!origin) return base;
  if (!corsOriginAllowed(origin)) return base;
  return {
    ...base,
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
  };
}

export function corsOriginAllowed(origin: string): boolean {
  const configured = (env("ATLAS_AGENT_CORS_ORIGINS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.length === 0) return false;
  if (configured.includes("*")) return true;
  return configured.includes(origin);
}

export function corsPreflight(request?: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export function jsonOk<T>(data: T, init?: { status?: number; request?: Request }): Response {
  return Response.json(
    { ok: true as const, data },
    { status: init?.status ?? 200, headers: corsHeaders(init?.request) },
  );
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
): Response {
  return Response.json(
    { ok: false as const, error: { code, message } },
    { status, headers: headers ?? {} },
  );
}

export function mintApiTokenValue(): { token: string; prefix: string; hash: string } {
  const token = `atlas_${randomBytes(24).toString("base64url")}`;
  return {
    token,
    prefix: token.slice(0, 8),
    hash: hashToken(token),
  };
}

export type ApiTokenRow = {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string;
  webhookUrl: string | null;
  createdBy: string | null;
  /** Reader this token acts as, or null when it is deployment-scoped. */
  userId: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

/**
 * Token rows, newest first.
 *
 * `limit`/`offset` are explicit rather than a fixed `limit 200` so the admin
 * console can page and report the true total instead of silently showing a
 * prefix of the list. The defaults keep the old single-page behaviour for any
 * caller that does not ask for a page.
 */
/**
 * Tokens that should receive a contest-change webhook.
 *
 * Filtered in SQL, not in JavaScript. The fan-out used to page
 * `listApiTokens(50, 0)` and discard the ineligible rows in memory, which bounds
 * the *page*, not the *subscribers*: with more than 50 tokens the eligible ones on
 * page 2 were dropped with no signal, and the count the console reported
 * understated the gap instead of admitting to it.
 */
export async function listWebhookTargets(
  limit = 50,
): Promise<{ id: string; webhookUrl: string }[]> {
  const sql = await getSql();
  // `scopes` is a comma-separated text column, so membership is a substring match
  // on a *delimited* value: the commas in the haystack are what stop
  // `contests:write` from matching a hypothetical `xcontests:write` scope.
  const rows = await sql<{ id: string; webhook_url: string }>`
    select id, webhook_url
    from admin_api_tokens
    where revoked_at is null
      and webhook_url is not null
      and (',' || scopes || ',') like ${"%," + "contests:write" + "%,"}
    order by created_at desc, id desc
    limit ${limit}
  `;
  return rows.map((row) => ({ id: row.id, webhookUrl: row.webhook_url }));
}

export async function listApiTokens(
  limit = 200,
  offset = 0,
): Promise<ApiTokenRow[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    token_prefix: string;
    scopes: string;
    webhook_url: string | null;
    created_by: string | null;
    user_id: string | null;
    created_at: string;
    last_used_at: string | null;
    revoked_at: string | null;
  }>`
    select id, name, token_prefix, scopes, webhook_url, created_by, user_id,
           created_at::text as created_at,
           last_used_at::text as last_used_at,
           revoked_at::text as revoked_at
    from admin_api_tokens
    order by created_at desc, id desc
    limit ${limit} offset ${offset}
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    scopes: row.scopes,
    webhookUrl: row.webhook_url,
    createdBy: row.created_by,
    userId: row.user_id,
    createdAt: String(row.created_at),
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
  }));
}

export async function createApiToken(input: {
  name: string;
  scopes?: string;
  webhookUrl?: string | null;
  createdBy?: string | null;
  /** Reader this token acts as. Null keeps the token deployment-scoped. */
  userId?: string | null;
}): Promise<{ row: ApiTokenRow; token: string }> {
  const sql = await getSql();
  const minted = mintApiTokenValue();
  const id = `tok_${randomBytes(12).toString("hex")}`;
  const scopes = (input.scopes?.trim() || "contests:read,contests:write").slice(0, 200);
  const webhook = input.webhookUrl?.trim() || null;
  // Validate at mint time, not at delivery time. An operator who saved a URL
  // deserves to know it is unreachable-or-refused the moment they save it, not
  // the first time something changes three weeks later.
  if (webhook) {
    const check = validateWebhookUrl(webhook);
    if (!check.ok) throw new Error(`Invalid webhook_url: ${check.reason}`);
  }
  await sql`
    insert into admin_api_tokens (
      id, name, token_prefix, token_hash, scopes, webhook_url, created_by, user_id
    )
    values (
      ${id}, ${input.name.slice(0, 80)}, ${minted.prefix}, ${minted.hash},
      ${scopes}, ${webhook}, ${input.createdBy ?? null}, ${input.userId ?? null}
    )
  `;
  // Read the row back by id rather than scanning a page of tokens for it:
  // `order by created_at desc` puts it first today, but that is a coincidence
  // of the sort, not a guarantee, and a miss here reports a successful mint as
  // a failure.
  const found = await sql<{
    id: string;
    name: string;
    token_prefix: string;
    scopes: string;
    webhook_url: string | null;
    created_by: string | null;
    user_id: string | null;
    created_at: string;
    last_used_at: string | null;
    revoked_at: string | null;
  }>`
    select id, name, token_prefix, scopes, webhook_url, created_by, user_id,
           created_at::text as created_at,
           last_used_at::text as last_used_at,
           revoked_at::text as revoked_at
    from admin_api_tokens
    where id = ${id}
  `;
  const row = found[0];
  if (!row) throw new Error("Token create failed");
  return {
    row: {
      id: row.id,
      name: row.name,
      tokenPrefix: row.token_prefix,
      scopes: row.scopes,
      webhookUrl: row.webhook_url,
      createdBy: row.created_by,
      userId: row.user_id,
      createdAt: String(row.created_at),
      lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    },
    token: minted.token,
  };
}

export async function revokeApiToken(id: string): Promise<boolean> {
  const sql = await getSql();
  const rows = await sql<{ id: string; revoked_at: string | null }>`
    select id, revoked_at::text as revoked_at from admin_api_tokens where id = ${id}
  `;
  if (!rows[0]) return false;
  if (rows[0].revoked_at) return true;
  await sql`update admin_api_tokens set revoked_at = now() where id = ${id}`;
  return true;
}

export async function auditAgent(
  auth: AgentAuth,
  action: string,
  targetId?: string | null,
  detail?: Record<string, unknown>,
  request?: Request,
): Promise<void> {
  await writeAudit({
    actorId: auth.actorId,
    action,
    targetType: "contest",
    targetId: targetId ?? null,
    detail: { ...(detail ?? {}), tokenKind: auth.kind, tokenName: auth.name },
    ipAddress: request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: request?.headers.get("user-agent") ?? null,
  });
}
