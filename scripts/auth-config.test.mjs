import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { betterAuth } from "better-auth";
import {
  LOCAL_DEV_ALLOWED_HOSTS,
  LOCAL_DEV_ORIGINS,
  resolveAuthConfig,
} from "../src/lib/auth/auth-config.mjs";

describe("production auth gating", () => {
  it("enables email/password with BETTER_AUTH_SECRET and normalizes BETTER_AUTH_URL", () => {
    const config = resolveAuthConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "a-long-random-secret",
      BETTER_AUTH_URL: "https://atlas.example///",
      VITE_AUTH_ENABLED: "true",
    });

    assert.equal(config.isProductionAuth, true);
    assert.equal(config.productionSecretMissing, false);
    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.explicitBaseURL, "https://atlas.example");
    assert.equal(config.baseURL, "https://atlas.example");
    assert.deepEqual(config.trustedOrigins, ["https://atlas.example"]);
    assert.equal(config.trustedProxyHeaders, true);
    assert.deepEqual(config.errors, []);
    assert.deepEqual(config.warnings, []);
  });

  it("fails closed when BETTER_AUTH_SECRET is missing in production", () => {
    const config = resolveAuthConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_URL: "https://atlas.example",
      VITE_AUTH_ENABLED: "true",
    });

    assert.equal(config.isProductionAuth, true);
    assert.equal(config.productionSecretMissing, true);
    assert.equal(config.authConfigured, false);
    assert.equal(config.emailAndPasswordEnabled, false);
    assert.ok(
      config.errors.some((message) => /missing BETTER_AUTH_SECRET/.test(message)),
      config.errors.join("\n"),
    );
  });

  it("still fails closed when BETTER_AUTH_SECRET is whitespace", () => {
    const whitespace = resolveAuthConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "   ",
    });
    assert.equal(whitespace.productionSecretMissing, true);
    assert.equal(whitespace.authConfigured, false);
    assert.equal(whitespace.emailAndPasswordEnabled, false);
  });

  it("turns auth off when VITE_AUTH_ENABLED=false even with production secrets", () => {
    const config = resolveAuthConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@pooler.example/db",
      BETTER_AUTH_SECRET: "a-long-random-secret",
      VITE_AUTH_ENABLED: "false",
    });

    assert.equal(config.authDisabled, true);
    assert.equal(config.authConfigured, false);
    assert.equal(config.emailAndPasswordEnabled, false);
  });
});

describe("dev / local auth config", () => {
  it("uses dynamic loopback baseURL and local trusted origins when BETTER_AUTH_URL is unset", () => {
    const config = resolveAuthConfig({ NODE_ENV: "development" });

    assert.equal(config.isProductionAuth, false);
    assert.equal(config.authConfigured, true);
    assert.equal(config.emailAndPasswordEnabled, true);
    assert.equal(config.explicitBaseURL, undefined);
    assert.deepEqual(config.baseURL, {
      allowedHosts: [...LOCAL_DEV_ALLOWED_HOSTS],
      protocol: "auto",
      fallback: "http://localhost:8080",
    });
    assert.deepEqual(config.trustedOrigins, [...LOCAL_DEV_ORIGINS]);
    assert.equal(config.trustedProxyHeaders, true);
    assert.deepEqual(config.errors, []);
    assert.deepEqual(config.warnings, []);
  });

  it("keeps local dev origins trusted alongside BETTER_AUTH_URL outside production", () => {
    const config = resolveAuthConfig({
      NODE_ENV: "development",
      BETTER_AUTH_URL: "https://dev.atlas.example/",
    });

    assert.equal(config.baseURL, "https://dev.atlas.example");
    assert.deepEqual(config.trustedOrigins, [
      "https://dev.atlas.example",
      ...LOCAL_DEV_ORIGINS,
    ]);
  });
});

describe("reverse proxy handling (Better Auth 1.7)", () => {
  it("enables trustedProxyHeaders by default and allows explicit opt-out", () => {
    assert.equal(resolveAuthConfig({ NODE_ENV: "production" }).trustedProxyHeaders, true);
    assert.equal(
      resolveAuthConfig({
        NODE_ENV: "production",
        BETTER_AUTH_TRUSTED_PROXY_HEADERS: "false",
      }).trustedProxyHeaders,
      false,
    );
  });

  it("wires trustedProxyHeaders and explicit BETTER_AUTH_URL into a Better Auth 1.7 instance", async () => {
    const config = resolveAuthConfig({
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: "a-long-random-secret-at-least-32-chars",
      BETTER_AUTH_URL: "https://atlas.ztyrlsy.site/",
    });

    const instance = betterAuth({
      baseURL: config.baseURL,
      secret: config.injectedSecret,
      trustedOrigins: config.trustedOrigins,
      advanced: {
        trustedProxyHeaders: config.trustedProxyHeaders,
      },
    });

    const ctx = await instance.$context;
    assert.equal(ctx.baseURL, "https://atlas.ztyrlsy.site/api/auth");
    assert.equal(ctx.options.advanced?.trustedProxyHeaders, true);

    const res = await instance.handler(
      new Request("http://127.0.0.1:18003/api/auth/ok", {
        headers: {
          host: "127.0.0.1:18003",
          "x-forwarded-host": "atlas.ztyrlsy.site",
          "x-forwarded-proto": "https",
        },
      }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
  });

  it("accepts proxied credentialed origin matching BETTER_AUTH_URL and rejects untrusted origins", async () => {
    const config = resolveAuthConfig({
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: "a-long-random-secret-at-least-32-chars",
      BETTER_AUTH_URL: "https://atlas.ztyrlsy.site",
    });

    const instance = betterAuth({
      baseURL: config.baseURL,
      secret: config.injectedSecret,
      trustedOrigins: config.trustedOrigins,
      emailAndPassword: { enabled: true },
      advanced: {
        trustedProxyHeaders: config.trustedProxyHeaders,
      },
    });

    // Cross-origin cookie-bearing POST with an untrusted Origin must be
    // rejected by Better Auth's origin check (403).
    const untrusted = await instance.handler(
      new Request("http://127.0.0.1:18003/api/auth/sign-out", {
        method: "POST",
        headers: {
          host: "127.0.0.1:18003",
          "x-forwarded-host": "atlas.ztyrlsy.site",
          "x-forwarded-proto": "https",
          cookie: "__Host-contest-atlas.session_token=dummy",
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    assert.equal(untrusted.status, 403);

    // Same-origin cookie-bearing POST behind nginx + Cloudflare (http upstream,
    // https external) must pass origin verification cleanly.
    const trusted = await instance.handler(
      new Request("http://127.0.0.1:18003/api/auth/sign-out", {
        method: "POST",
        headers: {
          host: "127.0.0.1:18003",
          "x-forwarded-host": "atlas.ztyrlsy.site",
          "x-forwarded-proto": "https",
          cookie: "__Host-contest-atlas.session_token=dummy",
          origin: "https://atlas.ztyrlsy.site",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    assert.notEqual(trusted.status, 403);

    // With Origin: null + Sec-Fetch-Site: same-origin behind nginx, Better Auth
    // 1.7 infers the origin from x-forwarded-host / x-forwarded-proto ONLY when
    // trustedProxyHeaders is true.
    const proxiedSameOriginNull = await instance.handler(
      new Request("http://127.0.0.1:18003/api/auth/sign-out", {
        method: "POST",
        headers: {
          host: "127.0.0.1:18003",
          "x-forwarded-host": "atlas.ztyrlsy.site",
          "x-forwarded-proto": "https",
          cookie: "__Host-contest-atlas.session_token=dummy",
          origin: "null",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    assert.notEqual(proxiedSameOriginNull.status, 403);

    const noProxyTrust = betterAuth({
      baseURL: config.baseURL,
      secret: config.injectedSecret,
      trustedOrigins: config.trustedOrigins,
      emailAndPassword: { enabled: true },
      advanced: {
        trustedProxyHeaders: false,
      },
    });
    const rejectedWithoutProxyTrust = await noProxyTrust.handler(
      new Request("http://127.0.0.1:18003/api/auth/sign-out", {
        method: "POST",
        headers: {
          host: "127.0.0.1:18003",
          "x-forwarded-host": "atlas.ztyrlsy.site",
          "x-forwarded-proto": "https",
          cookie: "__Host-contest-atlas.session_token=dummy",
          origin: "null",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    assert.equal(rejectedWithoutProxyTrust.status, 403);
  });

  it("allows dynamic dev requests on localhost:8080, 127.0.0.1:8080, and [::1]:8080", async () => {
    const config = resolveAuthConfig({ NODE_ENV: "development" });
    const instance = betterAuth({
      baseURL: config.baseURL,
      secret: "dev-secret-at-least-32-characters-long",
      trustedOrigins: config.trustedOrigins,
      advanced: {
        trustedProxyHeaders: config.trustedProxyHeaders,
      },
    });

    for (const host of ["localhost:8080", "127.0.0.1:8080", "[::1]:8080"]) {
      const res = await instance.handler(
        new Request(`http://${host}/api/auth/ok`, {
          headers: { host },
        }),
      );
      assert.equal(res.status, 200, `expected 200 for ${host}`);
    }
  });
});
