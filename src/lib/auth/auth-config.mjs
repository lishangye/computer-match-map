// @ts-check
/**
 * Auth configuration decisions shared by `server.ts` and the unit tests.
 *
 * Kept as a dependency-free module so production gating can be tested with
 * `node --test` without loading Better Auth, Postgres/PGLite, or TanStack Start.
 *
 * Modes:
 * - **Production / deployed** (`NODE_ENV=production` OR `GROK_PROJECT_ID` set):
 *   `BETTER_AUTH_SECRET` is the only required auth secret. Email/password is
 *   enabled when it is present; when it is missing, auth fails closed and the
 *   preview-secret fallback is refused.
 * - **Grok OAuth (optional everywhere):** mounted only when BOTH
 *   `GROK_AUTH_CLIENT_ID` and `GROK_AUTH_CLIENT_SECRET` are present. In
 *   non-production preview, when neither is provided, the shared preview client
 *   is still used so the sandbox live preview keeps working as before.
 * - **Off** (`VITE_AUTH_ENABLED=false`): no providers; server functions use the
 *   dev fallback / fail closed when a database is configured.
 */

/**
 * @typedef {Record<string, string | undefined>} EnvRecord
 *
 * @typedef {{
 *   previewClientId?: string,
 *   previewClientSecret?: string,
 * }} AuthConfigOptions
 *
 * @typedef {{
 *   isProductionAuth: boolean,
 *   authDisabled: boolean,
 *   injectedSecret: string | undefined,
 *   productionSecretMissing: boolean,
 *   authConfigured: boolean,
 *   emailAndPasswordEnabled: boolean,
 *   grokClientId: string | undefined,
 *   grokClientSecret: string | undefined,
 *   grokOAuthEnabled: boolean,
 *   grokOAuthSource: "injected" | "preview" | null,
 *   databaseMissingWithProjectId: boolean,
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
 * Resolve the auth gating for a given environment.
 *
 * @param {EnvRecord} source
 * @param {AuthConfigOptions} [options]
 * @returns {AuthConfig}
 */
export function resolveAuthConfig(source, options = {}) {
  const read = reader(source);
  const nodeEnv = read("NODE_ENV");
  const projectId = read("GROK_PROJECT_ID");
  const isProductionAuth = nodeEnv === "production" || Boolean(projectId);
  const authDisabled = read("VITE_AUTH_ENABLED") === "false";

  const injectedSecret = read("BETTER_AUTH_SECRET");
  const injectedClientId = read("GROK_AUTH_CLIENT_ID");
  const injectedClientSecret = read("GROK_AUTH_CLIENT_SECRET");

  const productionSecretMissing = isProductionAuth && !injectedSecret;

  const injectedGrokComplete = Boolean(injectedClientId && injectedClientSecret);
  const partialGrok = Boolean(injectedClientId) !== Boolean(injectedClientSecret);
  const previewFallback =
    !isProductionAuth && !injectedClientId && !injectedClientSecret;

  const previewClientId = previewFallback ? options.previewClientId : undefined;
  const previewClientSecret = previewFallback ? options.previewClientSecret : undefined;

  const grokClientId = injectedGrokComplete
    ? injectedClientId
    : previewFallback
      ? previewClientId
      : undefined;
  const grokClientSecret = injectedGrokComplete
    ? injectedClientSecret
    : previewFallback
      ? previewClientSecret
      : undefined;

  const grokOAuthSource = injectedGrokComplete
    ? "injected"
    : previewFallback && previewClientId && previewClientSecret
      ? "preview"
      : null;

  const authConfigured = !authDisabled && !productionSecretMissing;
  const emailAndPasswordEnabled = authConfigured;
  const grokOAuthEnabled = authConfigured && Boolean(grokClientId && grokClientSecret);

  const databaseMissingWithProjectId = Boolean(projectId) && !read("DATABASE_URL");

  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];

  if (productionSecretMissing) {
    errors.push(
      "[auth] PRODUCTION FAIL-CLOSED: missing BETTER_AUTH_SECRET. Email/password and " +
        "federated auth are disabled; refusing preview secret fallback.",
    );
  }
  if (partialGrok) {
    warnings.push(
      "[auth] Grok OAuth disabled: set both GROK_AUTH_CLIENT_ID and " +
        "GROK_AUTH_CLIENT_SECRET (only one was provided).",
    );
  }
  if (databaseMissingWithProjectId) {
    errors.push(
      "[auth] PRODUCTION FAIL-CLOSED: GROK_PROJECT_ID set but DATABASE_URL missing — " +
        "persisted auth/sessions cannot run safely.",
    );
  }

  return {
    isProductionAuth,
    authDisabled,
    injectedSecret,
    productionSecretMissing,
    authConfigured,
    emailAndPasswordEnabled,
    grokClientId,
    grokClientSecret,
    grokOAuthEnabled,
    grokOAuthSource,
    databaseMissingWithProjectId,
    errors,
    warnings,
  };
}
