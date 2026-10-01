/**
 * Webhook dispatch for Agent API mutations.
 *
 * `admin_api_tokens.webhook_url` has been stored since the token console shipped,
 * but nothing ever called it — an admin could point a token at an endpoint, see
 * the URL saved, and reasonably assume changes were being announced. This module
 * makes that true, and records every attempt so a dead endpoint is visible
 * instead of silently rotting.
 *
 * Design notes:
 * - **Delivery never fails the request.** The mutation already committed. A
 *   webhook that 500s must not turn a successful `PUT` into an error the client
 *   will retry, which would double-apply the change.
 * - **The payload is signed.** `X-Atlas-Signature` is an HMAC-SHA256 of the raw
 *   body under `ATLAS_WEBHOOK_SECRET`, so a receiver can verify the call really
 *   came from this deployment. A timestamp is included and signed to blunt replay.
 * - **The URL is validated before it is fetched.** `webhook_url` is attacker-
 *   controlled for anyone who can mint a token, and a blind `fetch` is a server
 *   side request forgery primitive into the deployment's own network.
 */
import { getSql } from "@/lib/db";
import { signPayload, validateWebhookUrl } from "@/lib/agent/webhook-url";
import { whereBody } from "@/lib/admin/sql-where";
import { env } from "@/lib/env.server";

export type WebhookResult = {
  attempted: boolean;
  ok: boolean;
  status: number | null;
  durationMs: number;
  error: string | null;
  /** Set when the URL was rejected before any request left the process. */
  rejected: string | null;
};

const SKIPPED: WebhookResult = {
  attempted: false,
  ok: false,
  status: null,
  durationMs: 0,
  error: null,
  rejected: null,
};

const TIMEOUT_MS = 5000;

export async function dispatchAgentWebhook(input: {
  url: string | null;
  tokenId: string | null;
  event: string;
  slug: string | null;
  payload: Record<string, unknown>;
}): Promise<WebhookResult> {
  if (!input.url) return SKIPPED;
  // Narrowed into a local so the delivery log can require a real URL.
  const url = input.url;
  const base = { url, tokenId: input.tokenId, event: input.event, slug: input.slug };

  const checked = validateWebhookUrl(url);
  if (!checked.ok) {
    const error = `rejected: ${checked.reason}`;
    await recordDelivery({ ...base, ok: false, status: null, durationMs: 0, error });
    console.warn(`[agent-webhook] refused ${input.event}: ${checked.reason} (${url})`);
    return { ...SKIPPED, attempted: true, rejected: checked.reason, error };
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ event: input.event, slug: input.slug, data: input.payload });
  const secret = env("ATLAS_WEBHOOK_SECRET");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "ContestAtlas-Webhook/1",
    "X-Atlas-Event": input.event,
    "X-Atlas-Timestamp": timestamp,
  };
  if (secret) headers["X-Atlas-Signature"] = signPayload(secret, body, timestamp);

  const started = Date.now();
  try {
    const response = await fetch(checked.url, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const durationMs = Date.now() - started;
    const ok = response.ok;
    const error = ok ? null : `responded ${response.status}`;
    await recordDelivery({ ...base, ok, status: response.status, durationMs, error });
    return { attempted: true, ok, status: response.status, durationMs, error, rejected: null };
  } catch (err) {
    const durationMs = Date.now() - started;
    const error = err instanceof Error ? err.message : String(err);
    await recordDelivery({ ...base, ok: false, status: null, durationMs, error });
    return { attempted: true, ok: false, status: null, durationMs, error, rejected: null };
  }
}

async function recordDelivery(input: {
  url: string;
  tokenId: string | null;
  event: string;
  slug: string | null;
  ok: boolean;
  status: number | null;
  durationMs: number;
  error: string | null;
}): Promise<void> {
  try {
    const sql = await getSql();
    await sql`
      insert into agent_webhook_deliveries
        (token_id, event, target_slug, url, status_code, ok, error, duration_ms)
      values (
        ${input.tokenId}, ${input.event}, ${input.slug}, ${input.url},
        ${input.status}, ${input.ok}, ${input.error ? input.error.slice(0, 500) : null}, ${input.durationMs}
      )
    `;
  } catch (err) {
    // A missing table (migration not applied yet) must not break the mutation.
    console.warn("[agent-webhook] could not record delivery:", err instanceof Error ? err.message : err);
  }
}

export type WebhookDeliveryRow = {
  id: number;
  tokenId: string | null;
  event: string;
  slug: string | null;
  url: string;
  status: number | null;
  ok: boolean;
  error: string | null;
  durationMs: number;
  createdAt: string;
};

/**
 * Delivery attempts, newest first.
 *
 * `offset` exists so the admin console can page; the total comes from
 * `countWebhookDeliveries` alongside it. A fixed `limit 50` with no count
 * renders a list that looks complete when it is not, and for a log whose whole
 * job is "did my callback fire" that is the difference between a two-second
 * check and an afternoon of guessing.
 */
export async function listWebhookDeliveries(
  limit = 50,
  offset = 0,
  tokenId?: string | null,
): Promise<WebhookDeliveryRow[]> {
  const sql = await getSql();
  const filter = whereBody([
    tokenId ? { text: "token_id = $1", params: [tokenId] } : null,
  ]);
  const rows = await sql.query<{
    id: number;
    token_id: string | null;
    event: string;
    target_slug: string | null;
    url: string;
    status_code: number | null;
    ok: boolean;
    error: string | null;
    duration_ms: number;
    created_at: string;
  }>(
    `select id, token_id, event, target_slug, url, status_code, ok, error, duration_ms,
            created_at::text as created_at
     from agent_webhook_deliveries${filter.text}
     order by id desc
     limit $${filter.params.length + 1} offset $${filter.params.length + 2}`,
    [...filter.params, limit, offset],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    tokenId: row.token_id,
    event: row.event,
    slug: row.target_slug,
    url: row.url,
    status: row.status_code === null ? null : Number(row.status_code),
    ok: row.ok,
    error: row.error,
    durationMs: Number(row.duration_ms),
    createdAt: String(row.created_at),
  }));
}

export async function countWebhookDeliveries(tokenId?: string | null): Promise<number> {
  const sql = await getSql();
  const filter = whereBody([
    tokenId ? { text: "token_id = $1", params: [tokenId] } : null,
  ]);
  const rows = await sql.query<{ n: number }>(
    `select count(*)::int as n from agent_webhook_deliveries${filter.text}`,
    filter.params,
  );
  return Number(rows[0]?.n ?? 0);
}
