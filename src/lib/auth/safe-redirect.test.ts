import assert from "node:assert/strict";
import { test } from "node:test";
import { safeRedirectPath } from "./safe-redirect.ts";

test("accepts same-origin relative paths", () => {
  assert.equal(safeRedirectPath("/"), "/");
  assert.equal(safeRedirectPath("/account"), "/account");
  assert.equal(safeRedirectPath("/contest?lang=zh"), "/contest?lang=zh");
  assert.equal(safeRedirectPath("/admin-console/users"), "/admin-console/users");
});

test("rejects open redirects", () => {
  assert.equal(safeRedirectPath("//evil.com"), "/");
  assert.equal(safeRedirectPath("https://evil.com"), "/");
  assert.equal(safeRedirectPath("http://evil.com"), "/");
  assert.equal(safeRedirectPath("//evil.com/phish"), "/");
  assert.equal(safeRedirectPath("\\/evil.com"), "/");
  assert.equal(safeRedirectPath("/\\evil.com"), "/");
  assert.equal(safeRedirectPath(null), "/");
  assert.equal(safeRedirectPath(""), "/");
  assert.equal(safeRedirectPath("account"), "/");
});

test("custom fallback", () => {
  assert.equal(safeRedirectPath("//x", "/login"), "/login");
});
