/**
 * Self-hosted Better Auth for Contest Atlas (server-only).
 *
 * Runs at same-origin `/api/auth/*` with email + password authentication backed
 * by Postgres (`DATABASE_URL`) in production or embedded PGLite in local dev.
 *
 * Modes:
 *   - Production (`NODE_ENV=production`): `BETTER_AUTH_SECRET` is required;
 *     missing secret fails closed (no dev fallback). `BETTER_AUTH_URL` sets the
 *     canonical origin, and `advanced.trustedProxyHeaders` is enabled so
 *     `x-forwarded-host` / `x-forwarded-proto` behind nginx + Cloudflare work
 *     cleanly under Better Auth 1.7+.
 *   - Local dev: uses `BETTER_AUTH_SECRET` if set, otherwise a process-stable
 *     secret on `globalThis` (so Vite HMR does not invalidate PGLite sessions).
 *   - Off (`VITE_AUTH_ENABLED=false`): auth disabled; `requireUserId` resolves
 *     a dev user only when no `DATABASE_URL` is configured, and throws
 *     fail-closed once `DATABASE_URL` is set (see `verify.server.ts`).
 *
 * NEVER import this from client code — it pulls in `pg` and server-only Better
 * Auth internals. The client uses `@/lib/auth/client`; components read the user
 * via `@/lib/auth/use-current-user`; server functions get a verified id via
 * `@/lib/auth/middleware`.
 */
import { betterAuth } from "better-auth";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getCookie } from "@tanstack/react-start/server";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { ensureDbReady, getPglite } from "../db";
import { resolveAuthConfig } from "./auth-config.mjs";
import { emailAndPasswordEnabled as emailPasswordFeatureEnabled } from "./email-password";
import { mailLogUrl, sendMail } from "./mailer";
import { pgliteDialect } from "./pglite-dialect";

// Kick (and share) PGLite bootstrap as soon as the auth server module loads,
// then seed the dedicated bootstrap admin from BOOTSTRAP_ADMIN_EMAIL /
// BOOTSTRAP_ADMIN_PASSWORD (published admin/admin fallback is dev-only).
void ensureDbReady().then(async () => {
  try {
    const { ensureBootstrapAdmin } = await import("./bootstrap-admin.server");
    await ensureBootstrapAdmin();
  } catch (err) {
    console.error("[auth] bootstrap admin after DB ready failed:", err);
  }
});

/**
 * Dev secret must outlive module reloads: PGLite (and its session rows) is
 * stored on `globalThis`, so an HMR re-eval of this file must NOT mint a new
 * signing secret or every existing session becomes invalid mid-dev. Process
 * restart clears both the secret and PGLite together.
 */
const globalAuthRef = globalThis as typeof globalThis & {
  __atlasDevAuthSecret__?: string;
};
function devAuthSecret(): string {
  globalAuthRef.__atlasDevAuthSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__atlasDevAuthSecret__;
}

/** Read an env var, treating empty/whitespace as unset. */
const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
};

// Production = NODE_ENV=production. In that mode BETTER_AUTH_SECRET is required
// and we NEVER fall back to a process-local random secret — missing secrets
// fail closed rather than quietly using insecure defaults.
const authConfig = resolveAuthConfig(process.env);
for (const message of authConfig.errors) console.error(message);
for (const message of authConfig.warnings) console.warn(message);

const isProductionAuth = authConfig.isProductionAuth;
const injectedSecret = authConfig.injectedSecret;

/** True when real auth is enforced. */
export const authConfigured = authConfig.authConfigured;

const databaseUrl = env("DATABASE_URL");

// Real Postgres when `DATABASE_URL` is set (production), else the app's
// embedded PGLite (local dev) via a Kysely dialect — so Better Auth persists
// to the SAME DB as app data. Both use `migrations/0001_auth.sql`.
const database = databaseUrl
  ? new Pool({ connectionString: databaseUrl })
  : { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

/** Session token cookie name. */
export const SESSION_TOKEN_COOKIE = "__Host-contest-atlas.session_token";

export const auth = betterAuth({
  baseURL: authConfig.baseURL,
  // Production: BETTER_AUTH_SECRET required (no dev fallback).
  // Local dev: process-stable secret on globalThis so HMR doesn't invalidate
  // PGLite-backed sessions (see above).
  secret: injectedSecret ?? (isProductionAuth ? "production-missing-secret" : devAuthSecret()),
  database,

  // CSRF / origin check for credentialed auth POSTs (email sign-up/sign-in, …).
  trustedOrigins: authConfig.trustedOrigins,

  // Cache the session in the short-lived signed `session_data` cookie so reads
  // (incl. the client's `/get-session`) skip the DB — this shrinks the "loading"
  // window and reduces auth flicker.
  session: { cookieCache: { enabled: true, maxAge: 300 } },

  // Account self-service. `changeEmail` and `deleteUser` are Better Auth
  // endpoints because they own session validity across email changes and
  // cascade cleanup across `account`/`session`. App tables (favorites,
  // contest_notes, reminder_preferences) declare `on delete cascade`.
  user: {
    changeEmail: { enabled: true },
    deleteUser: { enabled: true },
  },

  // Local email/password — toggled only via `./email-password`.
  // `minPasswordLength: 8` matches Better Auth's floor; the bootstrap admin
  // password is overridable via `BOOTSTRAP_ADMIN_PASSWORD`.
  //
  // `sendResetPassword` is fire-and-forget: `sendMail` never throws, so a
  // missing mail provider logs rather than 500-ing the reader.
  ...(emailPasswordFeatureEnabled && authConfig.emailAndPasswordEnabled
    ? {
        emailAndPassword: {
          enabled: true,
          minPasswordLength: 8,
          // In Better Auth 1.7 the option is `revokeSessionsOnPasswordReset`
          // (not `revokeOtherSessionsOnPasswordReset`): resetting a forgotten
          // password evicts every existing session so a leaked one dies too.
          revokeSessionsOnPasswordReset: true,
          sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
            const result = await sendMail({
              to: user.email,
              subject: "重置你的赛图密码 / Reset your Contest Atlas password",
              text: [
                "有人（可能不是你）请求重置这个账号的密码。",
                "打开下面的链接设置新密码，链接 1 小时内有效：",
                "",
                url,
                "",
                "如果不是你本人，无需任何操作，忽略这封信即可。",
                "",
                "Someone asked to reset the password for this account.",
                "Open the link below to set a new one (valid for 1 hour):",
                "",
                url,
              ].join("\n"),
            });
            console.info(
              `[mail] password reset for ${user.email}: ${result.reason} (${mailLogUrl(url)})`,
            );
          },
        },
      }
    : {}),

  // Always-on rate limits (stricter on credential endpoints). Local + production.
  // This is the fast in-memory first layer; `guard.server.ts` adds the
  // authoritative persistent DB-backed lockout/throttle in front of it.
  rateLimit: {
    enabled: true,
    window: 60,
    // General reads (get-session on every page load, etc.) get a generous
    // per-IP cap; credential endpoints below are much stricter and the DB
    // guard in `guard.server.ts` is authoritative for lockout/throttle.
    max: 600,
    storage: "memory",
    customRules: {
      "/sign-up/email": { window: 60 * 15, max: 10 },
      "/sign-in/email": { window: 60, max: 20 },
      "/request-password-reset": { window: 60 * 15, max: 5 },
    },
  },

  databaseHooks: {
    session: {
      create: {
        after: async (session) => {
          try {
            const { writeAudit } = await import("../audit.server");
            await writeAudit({
              actorId: session.userId,
              action: "auth.session_create",
              targetType: "session",
              targetId: session.id,
              ipAddress: session.ipAddress ?? null,
              userAgent: session.userAgent ?? null,
            });
          } catch {
            /* audit must never break sign-in */
          }
        },
      },
    },
    user: {
      create: {
        after: async (user) => {
          try {
            const { writeAudit } = await import("../audit.server");
            const { ensureBootstrapAdmin } = await import("./bootstrap-admin.server");
            await ensureBootstrapAdmin();
            await writeAudit({
              actorId: user.id,
              action: "auth.user_create",
              targetType: "user",
              targetId: user.id,
              detail: { email: user.email },
            });
          } catch {
            /* audit / seed must never break sign-up */
          }
        },
      },
    },
  },

  // `__Host-` prefixed cookies require Secure + Path=/ + no Domain, preventing
  // sibling subdomains from tossing a session cookie onto this origin. Better
  // Auth otherwise uses `__Secure-` (which permits Domain), so we set the
  // `__Host-` names and `Secure` attribute explicitly. (Browsers treat
  // `http://localhost` and `http://127.0.0.1` as trustworthy origins, so local
  // dev works cleanly.)
  //
  // `trustedProxyHeaders: true` opts into honoring `x-forwarded-host` /
  // `x-forwarded-proto` behind nginx + Cloudflare under Better Auth 1.7+.
  advanced: {
    trustedProxyHeaders: authConfig.trustedProxyHeaders,
    useSecureCookies: false,
    defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: SESSION_TOKEN_COOKIE },
      session_data: { name: "__Host-contest-atlas.session_data" },
      account_data: { name: "__Host-contest-atlas.account_data" },
      dont_remember: { name: "__Host-contest-atlas.dont_remember" },
    },
  },

  plugins: [
    // Bridges Better Auth's Set-Cookie into TanStack Start responses. MUST be
    // last so it runs after every other plugin's hooks.
    tanstackStartCookies(),
  ],
});

export function readSessionToken(): string | null {
  return getCookie(SESSION_TOKEN_COOKIE) ?? null;
}
