/**
 * Local email/password sign-in (this app's Better Auth DB — not the broker).
 *
 * Enabled for Contest Atlas (login + bootstrap admin). Password policy notes:
 * `server.ts` sets `minPasswordLength: 5` TEMPORARILY so the seeded bootstrap
 * credentials `admin` / `admin` work — raise back to 8+ after rotating that
 * account. Do NOT invent other secrets into client bundles.
 *
 * Sign-up / sign-in forms use `authClient.signUp.email` / `authClient.signIn.email`
 * from `@/lib/auth/client`.
 */
export const emailAndPasswordEnabled = true;
