/**
 * Local email/password sign-in (this app's Better Auth DB — not the broker).
 *
 * Enabled for Contest Atlas (login + bootstrap admin). Password policy notes:
 * `server.ts` sets `minPasswordLength: 8` for sign-up and password-setting
 * flows; the dev bootstrap admin can still sign in with its legacy short
 * default until it is rotated. Do NOT invent other secrets into client bundles.
 *
 * Sign-up / sign-in forms use `authClient.signUp.email` / `authClient.signIn.email`
 * from `@/lib/auth/client`.
 */
export const emailAndPasswordEnabled = true;
