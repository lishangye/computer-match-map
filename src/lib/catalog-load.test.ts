import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  PUBLIC_DATA_UNAVAILABLE_MESSAGE,
  PUBLIC_DATA_UNAVAILABLE_RETRY_SECONDS,
  PublicDataUnavailableError,
  catalogErrorHeaders,
  catalogUnavailableCopy,
  isPublicDataUnavailableError,
  loadPublicDataOrThrow,
  publicDataUnavailableResponse,
} from "./catalog-load.ts";

const originalError = console.error;
afterEach(() => {
  console.error = originalError;
});

test("loadPublicDataOrThrow preserves real data and a true empty array", async () => {
  const items = [{ id: "a" }];
  assert.deepEqual(await loadPublicDataOrThrow(async () => items), items);
  assert.deepEqual(await loadPublicDataOrThrow(async () => []), []);
});

test("loadPublicDataOrThrow converts a read rejection into a safe unavailable error", async () => {
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  const secretCause = new Error("connect ECONNREFUSED 10.0.0.5 password=super-secret table=contests");
  await assert.rejects(
    () =>
      loadPublicDataOrThrow(async () => {
        throw secretCause;
      }),
    (error: unknown) => {
      assert.ok(error instanceof PublicDataUnavailableError);
      assert.ok(isPublicDataUnavailableError(error));
      assert.equal(error.status, 503);
      assert.equal(error.statusText, "Service Unavailable");
      assert.equal(error.message, PUBLIC_DATA_UNAVAILABLE_MESSAGE);
      assert.ok(!error.message.includes("ECONNREFUSED"));
      assert.ok(!error.message.includes("super-secret"));
      assert.equal(error.cause, secretCause);
      return true;
    },
  );
  assert.equal(logged.length, 1);
  assert.deepEqual(logged[0], ["[atlas] public data read failed", secretCause]);
});

test("catalogErrorHeaders adds no-store and retry guidance only to route errors", () => {
  assert.equal(catalogErrorHeaders({ match: { status: "success" } }), undefined);
  assert.equal(catalogErrorHeaders({}), undefined);
  assert.deepEqual(catalogErrorHeaders({ match: { status: "error" } }), {
    "cache-control": "no-store, max-age=0",
    "retry-after": String(PUBLIC_DATA_UNAVAILABLE_RETRY_SECONDS),
  });
});

test("publicDataUnavailableResponse is a generic retryable 503", async () => {
  const response = publicDataUnavailableResponse();
  assert.equal(response.status, 503);
  assert.equal(response.statusText, "Service Unavailable");
  assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(response.headers.get("retry-after"), String(PUBLIC_DATA_UNAVAILABLE_RETRY_SECONDS));
  const body = await response.text();
  assert.match(body, /temporarily unavailable/i);
  assert.ok(!/ECONNREFUSED|password|postgres|SELECT|atlas-secret|stack/i.test(body));
});

test("catalogUnavailableCopy is complete and bilingual", () => {
  const zh = catalogUnavailableCopy("zh");
  const en = catalogUnavailableCopy("en");
  for (const copy of [zh, en]) {
    for (const value of Object.values(copy)) assert.ok(value.trim().length > 0);
  }
  assert.notEqual(zh.title, en.title);
  assert.notEqual(zh.body, en.body);
  assert.notEqual(zh.retry, en.retry);
  assert.match(zh.title, /暂时不可用/);
  assert.match(en.title, /temporarily unavailable/i);
});
