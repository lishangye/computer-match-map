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

export const AGENT_API_VERSION = "1";

export type AgentAuth = {
  kind: "env" | "db";
  tokenId: string | null;
  name: string;
  scopes: Set<string>;
  actorId: string;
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
    set.add("contests:read");
    set.add("contests:write");
  }
  return set;
}

export function extractBearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export async function resolveAgentAuth(token: string): Promise<AgentAuth | null> {
  const envToken = env("ADMIN_API_TOKEN") || env("ATLAS_AGENT_TOKEN");
  if (envToken && token === envToken) {
    return {
      kind: "env",
      tokenId: null,
      name: "env",
      scopes: new Set(["contests:read", "contests:write"]),
      actorId: "agent:env",
    };
  }

  const sql = await getSql();
  const digest = hashToken(token);
  const rows = await sql<{
    id: string;
    name: string;
    scopes: string;
    revoked_at: string | null;
  }>`
    select id, name, scopes, revoked_at::text as revoked_at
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
  };
}

export function hasScope(auth: AgentAuth, scope: string): boolean {
  if (auth.scopes.has(scope)) return true;
  if (scope.endsWith(":read") && auth.scopes.has(scope.replace(/:read$/, ":write"))) return true;
  return false;
}

export async function requireAgentAuth(
  request: Request,
  requiredScope: string,
): Promise<{ auth: AgentAuth } | { response: Response }> {
  if (request.method === "OPTIONS") {
    return { response: corsPreflight() };
  }
  const token = extractBearer(request);
  if (!token) {
    return { response: jsonError(401, "unauthorized", "Missing Bearer token", corsHeaders()) };
  }
  const auth = await resolveAgentAuth(token);
  if (!auth) {
    return { response: jsonError(401, "unauthorized", "Invalid token", corsHeaders()) };
  }
  if (!hasScope(auth, requiredScope)) {
    return { response: jsonError(403, "forbidden", `Missing scope ${requiredScope}`, corsHeaders()) };
  }
  return { auth };
}

export function corsHeaders(): HeadersInit {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

export function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export function jsonOk<T>(data: T, init?: { status?: number }): Response {
  return Response.json(
    { ok: true as const, data },
    { status: init?.status ?? 200, headers: corsHeaders() },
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
    { status, headers: headers ?? corsHeaders() },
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
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export async function listApiTokens(): Promise<ApiTokenRow[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    token_prefix: string;
    scopes: string;
    webhook_url: string | null;
    created_by: string | null;
    created_at: string;
    last_used_at: string | null;
    revoked_at: string | null;
  }>`
    select id, name, token_prefix, scopes, webhook_url, created_by,
           created_at::text as created_at,
           last_used_at::text as last_used_at,
           revoked_at::text as revoked_at
    from admin_api_tokens
    order by created_at desc
    limit 200
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    scopes: row.scopes,
    webhookUrl: row.webhook_url,
    createdBy: row.created_by,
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
}): Promise<{ row: ApiTokenRow; token: string }> {
  const sql = await getSql();
  const minted = mintApiTokenValue();
  const id = `tok_${randomBytes(12).toString("hex")}`;
  const scopes = (input.scopes?.trim() || "contests:read,contests:write").slice(0, 200);
  const webhook = input.webhookUrl?.trim() || null;
  await sql`
    insert into admin_api_tokens (
      id, name, token_prefix, token_hash, scopes, webhook_url, created_by
    )
    values (
      ${id}, ${input.name.slice(0, 80)}, ${minted.prefix}, ${minted.hash},
      ${scopes}, ${webhook}, ${input.createdBy ?? null}
    )
  `;
  const rows = await listApiTokens();
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error("Token create failed");
  return { row, token: minted.token };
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
