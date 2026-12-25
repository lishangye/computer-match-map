/**
 * Local email/password sign-in (Contest Atlas Better Auth DB).
 *
 * Enabled for Contest Atlas (login + bootstrap admin). Password policy notes:
 * `server.ts` sets `minPasswordLength: 8` for sign-up and password-setting
 * flows; the dev bootstrap admin can still sign in with its legacy short
 * default until it is rotated. Do NOT put secrets in client bundles.
 *
 * Sign-up / sign-in forms use `authClient.signUp.email` / `authClient.signIn.email`
 * from `@/lib/auth/client`.
 */
export const emailAndPasswordEnabled = true;
