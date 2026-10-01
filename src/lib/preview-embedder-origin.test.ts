import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isGrokEmbedderOrigin,
  isSandboxPreviewGuestHost,
  resolveParentEmbedderOrigin,
} from "./preview-embedder-origin.ts";

/**
 * This module decides which window may be trusted with `postMessage` data and
 * which origin the embedded app is allowed to talk back to. It had no tests,
 * and a permissive branch here is a cross-origin data leak rather than a
 * cosmetic bug, so the cases below are mostly negative: the interesting
 * assertions are the origins that must be refused.
 */

test("grok.com and its subdomains are trusted embedders", () => {
  for (const origin of [
    "https://grok.com",
    "https://www.grok.com",
    "https://app.grok.com",
    "http://grok.com",
    "https://GROK.COM",
  ]) {
    assert.equal(isGrokEmbedderOrigin(origin), true, origin);
  }
});

test("loopback is trusted so a local dev session works", () => {
  for (const origin of ["http://localhost:8080", "http://127.0.0.1:5173", "http://[::1]:3000"]) {
    assert.equal(isGrokEmbedderOrigin(origin), true, origin);
  }
});

test("lookalike hosts are refused", () => {
  // The classic allowlist bypass. `evilgrok.com` ends with the *string*
  // "grok.com" but is a different registrable domain.
  for (const origin of [
    "https://evilgrok.com",
    "https://grok.com.evil.example",
    "https://notgrok.com",
    "https://grok.co",
    "https://xgrok.com",
  ]) {
    assert.equal(isGrokEmbedderOrigin(origin), false, origin);
  }
});

test("non-http schemes and junk are refused rather than throwing", () => {
  for (const origin of ["", "not a url", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd"]) {
    assert.equal(isGrokEmbedderOrigin(origin), false, JSON.stringify(origin));
  }
});

test("sandbox preview guest hosts are recognised by exact suffix", () => {
  assert.equal(isSandboxPreviewGuestHost("grok-sandbox.com"), true);
  assert.equal(isSandboxPreviewGuestHost("abc.grok-sandbox.com"), true);
  assert.equal(isSandboxPreviewGuestHost("GROK-SANDBOX.COM"), true);
  assert.equal(isSandboxPreviewGuestHost("evilgrok-sandbox.com"), false);
  assert.equal(isSandboxPreviewGuestHost("grok-sandbox.com.evil.example"), false);
  assert.equal(isSandboxPreviewGuestHost(""), false);
});

test("a self-referential parent is never trusted, whatever the referrer says", () => {
  // parentIsSelf means the app is not embedded; there is no parent to talk to,
  // so a referrer must not be able to manufacture one.
  assert.equal(
    resolveParentEmbedderOrigin(true, "https://grok.com", "https://grok.com", ""),
    null,
  );
});

test("an untrusted referrer yields no parent origin", () => {
  assert.equal(
    resolveParentEmbedderOrigin(false, "https://evil.example", null, ""),
    null,
  );
  assert.equal(resolveParentEmbedderOrigin(false, "", null, ""), null);
  assert.equal(resolveParentEmbedderOrigin(false, "garbage", "also garbage", ""), null);
});

test("a trusted grok referrer is accepted and normalised to an origin", () => {
  assert.equal(
    resolveParentEmbedderOrigin(false, "https://grok.com/chat/123?x=1", null, ""),
    "https://grok.com",
  );
  // A bare hostname is treated as https rather than rejected.
  assert.equal(resolveParentEmbedderOrigin(false, "grok.com", null, ""), "https://grok.com");
});

test("the ancestor origin is used when the referrer is unusable", () => {
  assert.equal(
    resolveParentEmbedderOrigin(false, "https://evil.example", "https://grok.com", ""),
    "https://grok.com",
  );
});

test("an untrusted ancestor cannot override a missing referrer", () => {
  assert.equal(
    resolveParentEmbedderOrigin(false, "", "https://evil.example", ""),
    null,
  );
});

test("a sandbox guest host accepts its remint parent pair", () => {
  // <label>.preview.<parent> -> parent, or grok.<parent>.
  assert.equal(
    resolveParentEmbedderOrigin(false, "", "https://apps.grok.me", "demo.preview.apps.grok.me"),
    "https://apps.grok.me",
  );
  assert.equal(
    resolveParentEmbedderOrigin(false, "", "https://grok.apps.grok.me", "demo.preview.apps.grok.me"),
    "https://grok.apps.grok.me",
  );
});

test("a preview host does not get to claim an arbitrary parent", () => {
  for (const parent of [
    "https://evil.example",
    "https://attacker.test",
    "https://grok.com.evil.example",
  ]) {
    assert.equal(
      resolveParentEmbedderOrigin(false, "", parent, "demo.preview.apps.grok.me"),
      null,
      parent,
    );
  }
});

test("a malformed preview host is not accepted", () => {
  for (const guest of [
    ".preview.apps.grok.me", // empty label
    "a.b.preview.apps.grok.me", // label contains a dot
    "demo.preview.", // nothing after the separator
    "demoXpreview.apps.grok.me",
  ]) {
    assert.equal(
      resolveParentEmbedderOrigin(false, "", "https://apps.grok.me", guest),
      null,
      guest,
    );
  }
});

test("a sandbox guest host accepts any parent, which is the documented exception", () => {
  // This is intentionally looser than the remint rule: inside the sandbox the
  // guest may be framed by tooling that is not grok.com. Recorded here so the
  // exception is a decision someone can see, not an accident.
  const resolved = resolveParentEmbedderOrigin(false, "", "https://tooling.internal", "abc.grok-sandbox.com");
  assert.equal(resolved, "https://tooling.internal");
});
