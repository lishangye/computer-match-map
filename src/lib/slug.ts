/**
 * Slug rules, shared by the server store and the browser.
 *
 * This lived in `contests-store.server.ts`, which the saved-list export cannot
 * import — a `.server` module pulls in the database, and the export runs in the
 * browser. The constant is re-exported from the old location so existing
 * imports (`contests-store.server`, `console.functions`, the agent routes) keep
 * resolving; new client-side code should import from here.
 */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_RE.test(value);
}
