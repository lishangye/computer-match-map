/**
 * Database-backed rate limiting for the Agent API.
 *
 * Two layers, on purpose:
 *
 * 1. **Pre-auth, in memory, per IP** (`rate-limit.ts`). A rejected request must
 *    not cost a database round trip, or "limit the API" turns into "let anyone
 *    exhaust the connection pool". Per-instance, so it is a blunt abuse brake
 *    rather than a quota.
 * 2. **Post-auth, here, per actor.** Once a token resolves we know the real
 *    identity, and a DB counter survives cold starts and horizontal scale. This
 *    is the limit that actually holds on a serverless deploy.
 */
import { getSql } from "@/lib/db";
import type { Quota } from "@/lib/agent/rate-limit";

export type { Quota };

/** Read quotas. Generous: these endpoints are read-mostly and cheap. */
export const AGENT_READ_QUOTA = { limit: 300, windowSec: 60 } as const;
/** Write quotas. Tighter: a burst of PUTs is a runaway sync script, not a client. */
export const AGENT_WRITE_QUOTA = { limit: 60, windowSec: 60 } as const;
/** Unauthenticated attempts per IP. High enough for a typo, low enough to stop a sweep. */
export const AGENT_IP_QUOTA = { limit: 60, windowSec: 60 } as const;

/**
 * Fixed-window counter in Postgres, keyed by actor.
 *
 * A single upsert does window-rollover and increment, so two concurrent requests
 * cannot both see a stale window. `window_start` comes back as an epoch integer
 * rather than text on purpose: `pg` and PGLite stringify the same `timestamptz`
 * differently, and re-parsing that text in JS is how a limiter starts rejecting
 * or admitting requests at random.
 */
export async function consumeDbQuota(
  bucket: string,
  { limit, windowSec }: { limit: number; windowSec: number },
): Promise<Quota> {
  const sql = await getSql();
  const rows = await sql<{ count: number; window_start_epoch: number }>`
    insert into agent_rate_limits (bucket, count, window_start)
    values (${bucket}, 1, now())
    on conflict (bucket) do update set
      count = case
        when agent_rate_limits.window_start <= now() - (${windowSec}::int * interval '1 second')
          then 1
        else agent_rate_limits.count + 1
      end,
      window_start = case
        when agent_rate_limits.window_start <= now() - (${windowSec}::int * interval '1 second')
          then now()
        else agent_rate_limits.window_start
      end
    returning count, extract(epoch from window_start)::int as window_start_epoch
  `;

  const row = rows[0];
  if (!row) {
    // Should not happen; never fail a request because the limiter misbehaved.
    return { allowed: true, limit, remaining: limit, retryAfter: 0 };
  }
  const resetAtMs = Number(row.window_start_epoch) * 1000 + windowSec * 1000;
  return {
    allowed: row.count <= limit,
    limit,
    remaining: Math.max(0, limit - row.count),
    retryAfter: Math.max(1, Math.ceil((resetAtMs - Date.now()) / 1000)),
  };
}

/** Best-effort cleanup so the table does not grow one row per actor forever. */
export async function pruneExpiredQuotas(): Promise<void> {
  const sql = await getSql();
  await sql`
    delete from agent_rate_limits
    where window_start <= now() - interval '1 day'
  `.catch(() => undefined);
}
