import { createMiddleware } from "@tanstack/react-start";

/**
 * Auth middleware for server functions — the standard way to get the caller's
 * verified user id from the same-origin session cookie.
 *
 *   import { createServerFn } from "@tanstack/react-start";
 *   import { getSql } from "@/lib/db";
 *   import { authMiddleware } from "@/lib/auth/middleware";
 *
 *   export const listItems = createServerFn({ method: "GET" })
 *     .middleware([authMiddleware])
 *     .handler(async ({ context }) => {
 *       const sql = await getSql();
 *       return sql`select * from items where user_id = ${context.userId}`;
 *     });
 *
 * Signed out with auth on -> throws `UnauthorizedError` (see `verify.server.ts`).
 * With auth disabled (`VITE_AUTH_ENABLED=false`) it resolves the shared dev user
 * locally, and fails closed when `DATABASE_URL` is set.
 */
export const authMiddleware = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    // ONLY import `*.server` modules inside `.server()` so Vite never bundles
    // server-only modules into the browser graph.
    const { assertSameSiteRequest } = await import("./isolation.server");
    const { requireUserId } = await import("./verify.server");
    // Reject scripted cross-site/sibling requests before touching per-user data.
    assertSameSiteRequest();
    const userId = await requireUserId();
    return next({ context: { userId } });
  },
);
