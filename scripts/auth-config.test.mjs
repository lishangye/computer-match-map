import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveAuthConfig } from "../src/lib/auth/auth-config.mjs";

const PREVIEW = {
  previewClientId: "grok_preview",
  previewClientSecret: "preview-secret",
};

function resolve(env) {
  return resolveAuthConfig(env, PREVIEW);
}

describe("production auth gating", () => {
  it("enables email/password with only BETTER_AUTH_SECRET (self-hosted, no Grok vars)", () => {
    const config = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "a-long-random-secret",
      BETTER_AUTH_URL: "https://atlas.example",
      VITE_AUTH_ENABLED: "true",
    });

    assert.equal(config.isProductionAuth, true);
    assert.equal(config.productionSecretMissing, false);
    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.grokOAuthEnabled, false);
    assert.equal(config.grokOAuthSource, null);
    assert.equal(config.grokClientId, undefined);
    assert.equal(config.grokClientSecret, undefined);
    assert.deepEqual(config.errors, []);
    assert.deepEqual(config.warnings, []);
  });

  it("fails closed when BETTER_AUTH_SECRET is missing in production", () => {
    const config = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_URL: "https://atlas.example",
      VITE_AUTH_ENABLED: "true",
    });

    assert.equal(config.isProductionAuth, true);
    assert.equal(config.productionSecretMissing, true);
    assert.equal(config.authConfigured, false);
    assert.equal(config.emailAndPasswordEnabled, false);
    assert.equal(config.grokOAuthEnabled, false);
    assert.equal(config.grokClientId, undefined);
    assert.equal(config.grokClientSecret, undefined);
    assert.ok(
      config.errors.some((message) => /missing BETTER_AUTH_SECRET/.test(message)),
      config.errors.join("\n"),
    );
    assert.ok(
      !config.errors.some((message) => /missing BETTER_AUTH_SECRET and\/or/.test(message)),
      "the old misleading message must be gone",
    );
  });

  it("still fails closed when BETTER_AUTH_SECRET is whitespace or Grok creds are present alone", () => {
    const whitespace = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "   ",
    });
    assert.equal(whitespace.productionSecretMissing, true);
    assert.equal(whitespace.authConfigured, false);
    assert.equal(whitespace.emailAndPasswordEnabled, false);

    const grokOnly = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      GROK_AUTH_CLIENT_ID: "client-id",
      GROK_AUTH_CLIENT_SECRET: "client-secret",
    });
    assert.equal(grokOnly.productionSecretMissing, true);
    assert.equal(grokOnly.authConfigured, false);
    assert.equal(grokOnly.grokOAuthEnabled, false);
  });

  it("keeps Grok OAuth configured when both broker creds and BETTER_AUTH_SECRET are present", () => {
    const config = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "a-long-random-secret",
      GROK_AUTH_CLIENT_ID: "client-id",
      GROK_AUTH_CLIENT_SECRET: "client-secret",
      GROK_PROJECT_ID: "proj-1",
    });

    assert.equal(config.isProductionAuth, true);
    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.grokOAuthEnabled, true);
    assert.equal(config.grokOAuthSource, "injected");
    assert.equal(config.grokClientId, "client-id");
    assert.equal(config.grokClientSecret, "client-secret");
    assert.deepEqual(config.errors, []);
  });

  it("disables only Grok OAuth when just one broker credential is provided", () => {
    const config = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "a-long-random-secret",
      GROK_AUTH_CLIENT_ID: "client-id",
    });

    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.grokOAuthEnabled, false);
    assert.equal(config.grokOAuthSource, null);
    assert.equal(config.grokClientId, undefined);
    assert.equal(config.grokClientSecret, undefined);
    assert.ok(config.warnings.some((message) => /set both GROK_AUTH_CLIENT_ID/.test(message)));
  });

  it("treats GROK_PROJECT_ID as production and keeps the missing DATABASE_URL check", () => {
    const config = resolve({
      GROK_PROJECT_ID: "proj-1",
      BETTER_AUTH_SECRET: "a-long-random-secret",
    });

    assert.equal(config.isProductionAuth, true);
    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.grokOAuthEnabled, false);
    assert.equal(config.databaseMissingWithProjectId, true);
    assert.ok(
      config.errors.some((message) =>
        /GROK_PROJECT_ID set but DATABASE_URL missing/.test(message),
      ),
    );
  });

  it("turns auth off when VITE_AUTH_ENABLED=false even with production secrets", () => {
    const config = resolve({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "a-long-random-secret",
      GROK_AUTH_CLIENT_ID: "client-id",
      GROK_AUTH_CLIENT_SECRET: "client-secret",
      VITE_AUTH_ENABLED: "false",
    });

    assert.equal(config.authDisabled, true);
    assert.equal(config.authConfigured, false);
    assert.equal(config.emailAndPasswordEnabled, false);
    assert.equal(config.grokOAuthEnabled, false);
  });
});

describe("preview/dev auth gating", () => {
  it("keeps the shared preview Grok client when no broker creds are injected", () => {
    const config = resolve({ NODE_ENV: "development" });

    assert.equal(config.isProductionAuth, false);
    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.grokOAuthEnabled, true);
    assert.equal(config.grokOAuthSource, "preview");
    assert.equal(config.grokClientId, "grok_preview");
    assert.equal(config.grokClientSecret, "preview-secret");
    assert.deepEqual(config.errors, []);
    assert.deepEqual(config.warnings, []);
  });

  it("uses injected broker creds when both are provided outside production", () => {
    const config = resolve({
      NODE_ENV: "development",
      GROK_AUTH_CLIENT_ID: "client-id",
      GROK_AUTH_CLIENT_SECRET: "client-secret",
    });

    assert.equal(config.grokOAuthEnabled, true);
    assert.equal(config.grokOAuthSource, "injected");
    assert.equal(config.grokClientId, "client-id");
    assert.equal(config.grokClientSecret, "client-secret");
  });
});
