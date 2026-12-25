import { createAuthClient } from "better-auth/react";
import { runSignOut } from "../../../scripts/sign-out-plan.mjs";
import { safeRedirectPath } from "./safe-redirect";

/**
 * Better Auth client for the browser (talks to same-origin `/api/auth/*`).
 *
 * Sessions use same-origin HttpOnly cookies managed by Better Auth. Use
 * `signOut()` below so the client waits for the server to clear the cookie
 * (with a bounded timeout) before redirecting.
 */
export const authClient = createAuthClient();

/**
 * True when sign-in UI should be shown — i.e. whenever `VITE_AUTH_ENABLED` is
 * not `"false"`.
 */
export const authEnabled = import.meta.env.VITE_AUTH_ENABLED !== "false";

/**
 * Sign out of this app's session, then redirect once the server confirms.
 *
 * Rejects if the server fails or times out so the UI never claims the visitor
 * is signed out while their HttpOnly session cookie is still live.
 */
export async function signOut(redirectTo = "/"): Promise<void> {
  const dest = safeRedirectPath(redirectTo, "/");
  await runSignOut({
    // Better Auth resolves with `{ error }` instead of rejecting, so surface a
    // failed response as a rejection for the sequence to act on.
    requestSignOut: async () => {
      const { error } = await authClient.signOut();
      if (error) throw new Error(error.message ?? "Sign-out failed");
    },
    redirect: () => {
      window.location.href = dest;
    },
  });
}
