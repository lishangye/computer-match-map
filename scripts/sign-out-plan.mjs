// @ts-check
/**
 * The sign-out sequence used by `src/lib/auth/client.ts`, kept here as a pure
 * module so its effects can be unit-tested (`node --test` covers `scripts/`).
 *
 * Sessions ride an HttpOnly `__Host-` cookie that JS cannot delete, and
 * `server.ts` enables `session.cookieCache` (maxAge 300), so `/get-session`
 * would keep answering from the cached cookie if sign-out did not complete on
 * the server. Redirecting on a timeout or error would show the visitor "signed
 * out" while their session is still live — so we fail loudly instead of
 * pretending, while still bounding the wait so a wedged request lets the
 * visitor retry.
 */

/** Maximum time to wait for the server to confirm sign-out before reporting a timeout. */
export const SIGN_OUT_TIMEOUT_MS = 10_000;

/**
 * Run `start()` but give up after `timeoutMs`, reporting which happened. Never
 * rejects — callers decide what a failure means.
 * @param {() => unknown} start
 * @param {number} timeoutMs
 * @returns {Promise<"ok" | "failed" | "timeout">}
 */
export function settleWithin(start, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("timeout"), timeoutMs);
    /** @param {"ok" | "failed"} outcome */
    const done = (outcome) => {
      clearTimeout(timer);
      resolve(outcome);
    };
    try {
      Promise.resolve(start()).then(
        () => done("ok"),
        () => done("failed"),
      );
    } catch {
      done("failed");
    }
  });
}

/**
 * @typedef {object} SignOutSteps
 * @property {() => unknown} requestSignOut Ask the server to end the session; must reject on a failed response.
 * @property {() => void} redirect Leave the page after the server confirms sign-out.
 * @property {number} [timeoutMs]
 */

/**
 * End the session on the server, then redirect. Throws on timeout or failure so
 * the caller never claims sign-out succeeded while the session cookie is live.
 * @param {SignOutSteps} steps
 * @returns {Promise<void>}
 */
export async function runSignOut({
  requestSignOut,
  redirect,
  timeoutMs = SIGN_OUT_TIMEOUT_MS,
}) {
  const outcome = await settleWithin(requestSignOut, timeoutMs);
  if (outcome !== "ok") {
    throw new Error(
      outcome === "timeout"
        ? "Sign-out timed out — you are still signed in. Please try again."
        : "Sign-out failed — you are still signed in. Please try again.",
    );
  }
  redirect();
}
