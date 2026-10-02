/**
 * A wall-clock budget for work that must not hold a request open.
 *
 * The fan-out after a contest write is bounded by *count* (recipients, webhook
 * targets) but each unit makes a real network call, so the wall time was bounded
 * only by `count × per-call timeout`. Fifty webhooks at 5s each is 250s of
 * awaiting inside one serverless request: the write is committed and safe, but the
 * console shows a 504 and an operator who retries has no way to tell the first
 * attempt partly succeeded.
 *
 * Count caps alone cannot fix that — they say how many, never how long. This does,
 * and it is pure so the boundary is testable: `budget.expired()` is the only thing
 * the loops ask, and the interesting cases are "exactly on the boundary" and
 * "already spent before the first iteration".
 */
export type Deadline = {
  /** True once the budget is used up. Checked *before* each unit of work. */
  expired: () => boolean;
  /** Milliseconds left, never negative. */
  remainingMs: () => number;
  readonly totalMs: number;
};

export function createDeadline(totalMs: number, now: () => number = Date.now): Deadline {
  const startedAt = now();
  return {
    totalMs,
    expired: () => now() - startedAt >= totalMs,
    remainingMs: () => Math.max(0, totalMs - (now() - startedAt)),
  };
}
