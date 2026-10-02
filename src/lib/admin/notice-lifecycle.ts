// Pure, and in its own file for a reason that is not tidiness: `console.functions.ts`
// is imported by client components (`AtlasProvider` calls `listPublicContests`), and
// TanStack's import protection only tolerates a module whose runtime exports are all
// server functions. Exporting a plain helper from there put `bootstrap-admin.server`
// in the browser graph and broke the production build once already. It is also why
// `assertAdmin` is still module-private.

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A console form field is attacker-controlled text; cap it before it reaches a Date. */
function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * An operator-supplied expiry, as an ISO instant, or `null` for "no expiry".
 *
 * A bare `YYYY-MM-DD` is the end of that **local** day, not the start and not UTC:
 * the console is operated in Asia/Shanghai, and "expires on the 12th" means the 12th
 * is still live. Reading it as UTC midnight would hide the notice one day early.
 */
export function parseNoticeExpiry(value: unknown): string | null {
  const text = clip(value, 40);
  if (!text) return null;
  if (DAY_RE.test(text)) {
    const parsed = new Date(`${text}T23:59:59+08:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * What to write to `notices.expires_at`.
 *
 * Three states have to stay distinct, and the middle one is the whole point:
 *
 *   `undefined` — the field was not in the request; leave the column alone
 *   `null`      — the operator cleared the field; the notice never expires
 *   a string    — set it
 *
 * `provided ?? previous` collapses the second into the first, so clearing an expiry
 * wrote the old timestamp back and the notice stayed hidden forever: once a notice
 * could be expired there was no way to un-expire it. `??` is for "absent", and `null`
 * is a value here, not an absence.
 */
export function resolveExpiry(
  provided: string | null | undefined,
  previous: string | null,
): string | null {
  return provided === undefined ? previous : provided;
}
