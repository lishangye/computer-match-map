// @ts-check
/**
 * Auth configuration decisions shared by `server.ts` and the unit tests.
 *
 * Kept as a dependency-free module so production gating, base URL derivation,
 * trusted origins, and reverse-proxy settings can be tested with `node --test`
 * without loading Better Auth, Postgres/PGLite, or TanStack Start.
 *
 * Modes:
 * - **Production** (`NODE_ENV=production`): `BETTER_AUTH_SECRET` is required.
 *   When missing, auth fails closed (email/password disabled; no process-local
 *   dev fallback secret).
 * - **Development / local**: uses `BETTER_AUTH_SECRET` when provided, else a
 *   process-stable secret in `server.ts`, backed by Postgres (`DATABASE_URL`)
 *   or embedded PGLite.
 * - **Off** (`VITE_AUTH_ENABLED=false`): auth disabled; server functions use
 *   the dev fallback locally and fail closed when `DATABASE_URL` is set.
 */

export const LOCAL_DEV_ORIGINS = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://[::1]:8080",
];

export const LOCAL_DEV_ALLOWED_HOSTS = [
  "localhost",
  "localhost:*",
  "127.0.0.1",
  "127.0.0.1:*",
  "[::1]",
  "[::1]:*",
];

/**
 * @typedef {Record<string, string | undefined>} EnvRecord
 *
 * @typedef {{
 *   allowedHosts: string[],
 *   protocol: "auto",
 *   fallback: string,
 * }} DynamicBaseURL
 *
 * @typedef {{
 *   isProductionAuth: boolean,
 *   authDisabled: boolean,
 *   injectedSecret: string | undefined,
 *   productionSecretMissing: boolean,
 *   authConfigured: boolean,
 *   emailAndPasswordEnabled: boolean,
 *   explicitBaseURL: string | undefined,
 *   baseURL: string | DynamicBaseURL,
 *   trustedOrigins: string[],
 *   trustedProxyHeaders: boolean,
 *   errors: string[],
 *   warnings: string[],
 * }} AuthConfig
 */

/**
 * @param {EnvRecord} source
 * @returns {(key: string) => string | undefined}
 */
function reader(source) {
  return (key) => {
    const value = source[key]?.trim();
    return value ? value : undefined;
  };
}

/**
 * Strip trailing slashes from an explicit origin/URL so Better Auth's
 * `baseURL` and `trustedOrigins` comparisons stay normalized.
 * @param {string | undefined} raw
 * @returns {string | undefined}
 */
function normalizeBaseUrl(raw) {
  if (!raw) return undefined;
  const trimmed = raw.replace(/\/+$/, "");
  return trimmed || undefined;
}

/**
 * Resolve Better Auth gating, base URL, trusted origins, and proxy behavior
 * for a given environment.
 *
 * @param {EnvRecord} source
 * @returns {AuthConfig}
 */
export function resolveAuthConfig(source) {
  const read = reader(source);
  const nodeEnv = read("NODE_ENV");
  const isProductionAuth = nodeEnv === "production";
  const authDisabled = read("VITE_AUTH_ENABLED") === "false";

  const injectedSecret = read("BETTER_AUTH_SECRET");
  const productionSecretMissing = isProductionAuth && !injectedSecret;

  const authConfigured = !authDisabled && !productionSecretMissing;
  const emailAndPasswordEnabled = authConfigured;

  const explicitBaseURL = normalizeBaseUrl(read("BETTER_AUTH_URL"));
  /** @type {string | DynamicBaseURL} */
  const baseURL = explicitBaseURL ?? {
    allowedHosts: [...LOCAL_DEV_ALLOWED_HOSTS],
    protocol: "auto",
    fallback: "http://localhost:8080",
  };

  // Origins Better Auth accepts on credentialed POSTs (sign-up/sign-in, etc.).
  // In production with BETTER_AUTH_URL set, trust only that origin; in local
  // dev, also trust loopback origins on port 8080.
  const trustedOrigins = explicitBaseURL
    ? isProductionAuth
      ? [explicitBaseURL]
      : [explicitBaseURL, ...LOCAL_DEV_ORIGINS]
    : [...LOCAL_DEV_ORIGINS];

  // Better Auth 1.7 ignores x-forwarded-host / x-forwarded-proto unless
  // `advanced.trustedProxyHeaders` is explicitly enabled. Contest Atlas runs
  // behind reverse proxies (nginx / Cloudflare / Vercel), so opt in by default
  // while allowing explicit opt-out via BETTER_AUTH_TRUSTED_PROXY_HEADERS=false.
  const trustedProxyHeaders =
    read("BETTER_AUTH_TRUSTED_PROXY_HEADERS") !== "false";

  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];

  if (productionSecretMissing) {
    errors.push(
      "[auth] PRODUCTION FAIL-CLOSED: missing BETTER_AUTH_SECRET. " +
        "Email/password auth is disabled; refusing dev secret fallback.",
    );
  }

  return {
    isProductionAuth,
    authDisabled,
    injectedSecret,
    productionSecretMissing,
    authConfigured,
    emailAndPasswordEnabled,
    explicitBaseURL,
    baseURL,
    trustedOrigins,
    trustedProxyHeaders,
    errors,
    warnings,
  };
}
