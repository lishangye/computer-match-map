import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dictionary } from "./dictionary.ts";

const gates = readFileSync(
  fileURLToPath(new URL("../lib/auth/gates.tsx", import.meta.url)),
  "utf8",
);

test("UserButton uses localized labels for the account fallback and sign-out", () => {
  assert.match(gates, /\bt\.navAccount\b/);
  assert.match(gates, /\bt\.signOut\b/);
  assert.match(gates, /\bt\.signingOut\b/);
  assert.doesNotMatch(gates, /"Account"|"Sign out"|"Signing out…"/);
});

test("UserButton sign-out labels exist in both locales", () => {
  assert.equal(dictionary.en.navAccount, "Account");
  assert.equal(dictionary.en.signOut, "Sign out");
  assert.equal(dictionary.en.signingOut, "Signing out…");
  assert.equal(dictionary.zh.navAccount, "账号");
  assert.equal(dictionary.zh.signOut, "退出");
  assert.equal(dictionary.zh.signingOut, "正在退出…");
});
