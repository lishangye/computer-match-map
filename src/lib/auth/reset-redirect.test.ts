import assert from "node:assert/strict";
import { test } from "node:test";
import { buildResetPasswordRedirectUrl } from "./reset-redirect.ts";

const ORIGIN = "https://atlas.example";

test("zh keeps the language on the reset-password redirect", () => {
  assert.equal(buildResetPasswordRedirectUrl(ORIGIN, "zh"), `${ORIGIN}/reset-password?lang=zh`);
});

test("en stays bare because it is the default language", () => {
  assert.equal(buildResetPasswordRedirectUrl(ORIGIN, "en"), `${ORIGIN}/reset-password`);
});

test("Better Auth appending token or error preserves lang=zh", () => {
  // Mirrors Better Auth's redirectCallback / redirectError: `new URL(redirectTo)`
  // followed by `searchParams.set("token" | "error", ...)`.
  const valid = new URL(buildResetPasswordRedirectUrl(ORIGIN, "zh"));
  valid.searchParams.set("token", "abc123");
  assert.equal(valid.href, `${ORIGIN}/reset-password?lang=zh&token=abc123`);

  const invalid = new URL(buildResetPasswordRedirectUrl(ORIGIN, "en"));
  invalid.searchParams.set("error", "INVALID_TOKEN");
  assert.equal(invalid.href, `${ORIGIN}/reset-password?error=INVALID_TOKEN`);
});
