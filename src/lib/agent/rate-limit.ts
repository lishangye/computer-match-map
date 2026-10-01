/**
 * In-process fixed-window rate limiter.
 *
 * Kept separate from the Postgres counter in `rate-limit.server.ts` so it can be
 * unit tested without a database. This layer guards *unauthenticated* traffic,
 * where the whole point is to avoid a database round trip per rejected packet.
 */
export type Quota = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the current window rolls over. Only meaningful when blocked. */
  retryAfter: number;
};

type MemoryWindow = { count: number; resetsAt: number };
const memoryWindows = new Map<string, MemoryWindow>();

/**
 * Drop expired entries so a long-running server does not accumulate one key per
 * source IP forever. The sweep only runs once the map is big enough to matter,
 * and the map only ever holds live keys.
 */
function sweep(now: number): void {
  if (memoryWindows.size < 512) return;
  for (const [key, window] of memoryWindows) {
    if (window.resetsAt <= now) memoryWindows.delete(key);
  }
}

export function consumeMemoryQuota(
  key: string,
  { limit, windowSec }: { limit: number; windowSec: number },
  now = Date.now(),
): Quota {
  const existing = memoryWindows.get(key);
  if (!existing || existing.resetsAt <= now) {
    memoryWindows.set(key, { count: 1, resetsAt: now + windowSec * 1000 });
    return { allowed: true, limit, remaining: limit - 1, retryAfter: 0 };
  }
  existing.count += 1;
  sweep(now);
  const allowed = existing.count <= limit;
  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - existing.count),
    retryAfter: allowed ? 0 : Math.max(1, Math.ceil((existing.resetsAt - now) / 1000)),
  };
}

/** Test seam: the module-level map is otherwise invisible between cases. */
export function resetMemoryQuotas(): void {
  memoryWindows.clear();
}
