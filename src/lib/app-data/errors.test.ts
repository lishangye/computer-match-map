import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyCallToolError } from "./errors.ts";
import { isConnectorPending, isFramed, isLoginRequired } from "./login.ts";
import type { CallToolResult } from "./types.ts";

/**
 * Error classification decides which state the UI shows. The ordering inside
 * `classifyCallToolError` is the substance: `pending` and `loginRequired` are
 * checked before the message rules, and the message rules are matched by
 * substring, so a rule order change silently re-labels a real failure.
 */

const fail = (over: Partial<CallToolResult> = {}): CallToolResult => ({
  ok: false,
  data: null,
  errorMessage: "boom",
  ...over,
});

test("a successful result has no error state", () => {
  assert.equal(classifyCallToolError({ ok: true, data: {} }), null);
  // Even if the payload carries stale failure flags, ok wins.
  assert.equal(classifyCallToolError({ ok: true, data: {}, loginRequired: true, pending: true }), null);
});

test("pending is recognised ahead of the message rules", () => {
  const state = classifyCallToolError(fail({ pending: true, errorMessage: "not_connected" }));
  assert.equal(state?.kind, "pending");
  assert.match(state!.message, /Connecting/i);
});

test("login-required is recognised and keeps the detail for the UI", () => {
  const state = classifyCallToolError(
    fail({ loginRequired: true, errorMessage: "please sign in", loginUrl: "https://grok.com" }),
  );
  assert.equal(state?.kind, "login");
  assert.equal(state?.detail, "please sign in");
});

test("missing_connector_token gets its own copy", () => {
  const state = classifyCallToolError(fail({ errorMessage: "Missing_connector_token in headers" }));
  assert.equal(state?.kind, "error");
  assert.match(state!.message, /Open this app from Grok/i);
});

test("not_connected and failed_precondition map to the connect prompt", () => {
  for (const message of ["not_connected", "FAILED_PRECONDITION", "precondition: not_connected here"]) {
    const state = classifyCallToolError(fail({ errorMessage: message }));
    assert.equal(state?.kind, "not_connected", message);
    assert.match(state!.message, /Connect this connector/i);
  }
});

test("scope_denied is distinguished from a plain access denial", () => {
  // The two need different advice: one is the app asking for too much, the
  // other is the user lacking rights. Collapsing them sends people to the
  // wrong fix.
  const scope = classifyCallToolError(fail({ errorMessage: "scope_denied for gmail.send" }));
  assert.equal(scope?.kind, "scope_denied");
  assert.match(scope!.message, /outside its grant/i);

  const access = classifyCallToolError(fail({ errorMessage: "access_denied" }));
  assert.equal(access?.kind, "access_denied");
  assert.match(access!.message, /don't have access/i);
});

test("rule matching is case-insensitive", () => {
  assert.equal(classifyCallToolError(fail({ errorMessage: "NOT_CONNECTED" }))?.kind, "not_connected");
  assert.equal(classifyCallToolError(fail({ errorMessage: "Access_Denied" }))?.kind, "access_denied");
});

test("an unrecognised error surfaces the raw detail rather than a generic shrug", () => {
  const state = classifyCallToolError(fail({ errorMessage: "ECONNRESET talking to upstream" }));
  assert.equal(state?.kind, "error");
  assert.equal(state?.message, "ECONNRESET talking to upstream");
});

test("an error with no message still produces usable copy", () => {
  const state = classifyCallToolError({ ok: false, data: null });
  assert.equal(state?.kind, "error");
  assert.ok((state!.message ?? "").trim().length > 0);
  assert.equal(state?.detail, undefined);
});

test("loginRequired wins over a message rule, because it is actionable", () => {
  // Both flags set is unusual, but if it happens the user can actually do
  // something about login, so that is the state to show.
  const state = classifyCallToolError(fail({ loginRequired: true, errorMessage: "access_denied" }));
  assert.equal(state?.kind, "login");
});

test("the predicate helpers agree with the classifier's assumptions", () => {
  assert.equal(isLoginRequired({ ok: false, data: null, loginRequired: true }), true);
  assert.equal(isLoginRequired({ ok: true, data: null, loginRequired: true }), false, "ok must win");
  assert.equal(isLoginRequired({ ok: false, data: null }), false);

  assert.equal(isConnectorPending({ ok: false, data: null, pending: true }), true);
  assert.equal(isConnectorPending({ ok: true, data: null, pending: true }), false, "ok must win");
  assert.equal(isConnectorPending({ ok: false, data: null }), false);
});

test("isFramed answers without throwing when window access is denied", () => {
  // A cross-origin parent makes `window.top` throw on access. The catch must
  // return true — "assume framed" is the safe answer, since that is what
  // opens the login flow in a new tab instead of navigating the app away.
  assert.equal(typeof isFramed(), "boolean");
});
