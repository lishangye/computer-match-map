import assert from "node:assert/strict";
import { test } from "node:test";
import { mailConfigured, mailLogUrl, mailTokenLoggingEnabled, redactResetUrl, sendMail } from "./mailer.ts";

/**
 * Recovery mail is the one flow where a bug leaks a credential or lies to a
 * user. Three properties matter, and none of them were covered:
 *
 *  1. a reset token never reaches a log unless someone opted in explicitly
 *  2. `delivered` is only true when a provider actually accepted the message
 *  3. the module never throws — a mail failure must not 500 the reset form
 */

/** Synchronous: sets env, runs `fn`, always restores. */
function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const previous: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    previous[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const URL_WITH_TOKEN = "https://atlas.example/reset-password?token=abc123DEF&lang=zh";

test("redactResetUrl hides the token and keeps the rest", () => {
  const redacted = redactResetUrl(URL_WITH_TOKEN);
  assert.ok(!redacted.includes("abc123DEF"), redacted);
  assert.ok(redacted.includes("token=<redacted>"), redacted);
  // The surrounding URL stays readable so a log line can still be correlated.
  assert.ok(redacted.includes("/reset-password"), redacted);
  assert.ok(redacted.includes("lang=zh"), redacted);
});

test("redactResetUrl leaves a URL with no token untouched", () => {
  const plain = "https://atlas.example/reset-password?lang=zh";
  assert.equal(redactResetUrl(plain), plain);
});

test("redactResetUrl is case-insensitive on the parameter name", () => {
  assert.ok(!redactResetUrl("https://x/r?TOKEN=leakme").includes("leakme"));
  assert.ok(!redactResetUrl("https://x/r?Token=leakme").includes("leakme"));
});

test("the token is redacted by default and only revealed on explicit opt-in", () => {
  withEnv({ ATLAS_MAIL_LOG_TOKEN: undefined }, () => {
    assert.equal(mailTokenLoggingEnabled(), false);
    assert.ok(!mailLogUrl(URL_WITH_TOKEN).includes("abc123DEF"));
  });
  withEnv({ ATLAS_MAIL_LOG_TOKEN: "1" }, () => {
    assert.equal(mailTokenLoggingEnabled(), true);
    assert.equal(mailLogUrl(URL_WITH_TOKEN), URL_WITH_TOKEN);
  });
  withEnv({ ATLAS_MAIL_LOG_TOKEN: "true" }, () => {
    assert.equal(mailTokenLoggingEnabled(), true);
  });
  // Anything that is not an explicit yes stays off. A log is exactly the place
  // a bearer credential should not quietly end up.
  for (const value of ["0", "false", "no", "yes", "on", " "]) {
    withEnv({ ATLAS_MAIL_LOG_TOKEN: value }, () => {
      assert.equal(mailTokenLoggingEnabled(), false, `ATLAS_MAIL_LOG_TOKEN=${JSON.stringify(value)}`);
    });
  }
});

test("mailConfigured reflects the webhook setting", () => {
  withEnv({ ATLAS_MAIL_WEBHOOK: undefined }, () => {
    assert.equal(mailConfigured(), false);
  });
  withEnv({ ATLAS_MAIL_WEBHOOK: "   " }, () => {
    assert.equal(mailConfigured(), false, "whitespace is not configuration");
  });
  withEnv({ ATLAS_MAIL_WEBHOOK: "https://mail.example/hook" }, () => {
    assert.equal(mailConfigured(), true);
  });
});

test("with no provider, sendMail reports not delivered and never pretends", async () => {
  const warnings: unknown[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
  try {
    const result = await withEnv({ ATLAS_MAIL_WEBHOOK: undefined }, () =>
      sendMail({ to: "a@b.c", subject: "s", text: "t" }),
    );
    assert.deepEqual(result, { delivered: false, reason: "not-configured" });
    // The refusal has to be visible, otherwise "no mail configured" and "mail
    // sent" look identical from the outside.
    assert.equal(warnings.length, 1, "the refusal was not logged");
    assert.match(String(warnings[0]), /not set/i);
    assert.match(String(warnings[0]), /a@b\.c/);
  } finally {
    console.warn = originalWarn;
  }
});

test("a rejected webhook is a failure, not a delivery", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("nope", { status: 500 })) as typeof fetch;
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await withEnv({ ATLAS_MAIL_WEBHOOK: "https://mail.example/hook" }, () =>
      sendMail({ to: "a@b.c", subject: "s", text: "t" }),
    );
    assert.deepEqual(result, { delivered: false, reason: "failed" });
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});

test("a throwing webhook is a failure, not an exception", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await withEnv({ ATLAS_MAIL_WEBHOOK: "https://mail.example/hook" }, () =>
      sendMail({ to: "a@b.c", subject: "s", text: "t" }),
    );
    // The reset form must render an error state, not a 500 page.
    assert.deepEqual(result, { delivered: false, reason: "failed" });
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});

test("a 2xx webhook is reported as delivered and receives the message body", async () => {
  const originalFetch = globalThis.fetch;
  let seen: { url: string; init: RequestInit } | null = null;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response("{}", { status: 202 });
  }) as unknown as typeof fetch;
  try {
    const result = await withEnv({ ATLAS_MAIL_WEBHOOK: "https://mail.example/hook" }, () =>
      sendMail({ to: "a@b.c", subject: "subject line", text: "body text" }),
    );
    assert.deepEqual(result, { delivered: true, reason: "sent" });
    assert.equal(seen!.url, "https://mail.example/hook");
    const body = JSON.parse(String(seen!.init.body));
    assert.deepEqual(body, { to: "a@b.c", subject: "subject line", text: "body text" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
