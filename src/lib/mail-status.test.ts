import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { forgotPasswordMailView, parseMailStatus } from "./mail-status.ts";

test("parseMailStatus reads the documented envelope and treats anything else as unknown", () => {
  assert.equal(parseMailStatus({ ok: true, data: { configured: true } }), true);
  assert.equal(parseMailStatus({ ok: true, data: { configured: false } }), false);
  assert.equal(parseMailStatus({ ok: true, data: {} }), null);
  assert.equal(parseMailStatus({ ok: true, data: { configured: "false" } }), null);
  assert.equal(parseMailStatus({ ok: false }), null);
  assert.equal(parseMailStatus(null), null);
  assert.equal(parseMailStatus("oops"), null);
});

test("an unconfigured mail service is announced before the visitor submits", () => {
  const view = forgotPasswordMailView(false, false);
  assert.equal(view.showPreSubmitNotice, true);
  assert.equal(view.showSentNoMail, false);
  assert.equal(view.showSentSpam, false);
});

test("unknown mail status never asserts that mail is broken", () => {
  assert.deepEqual(forgotPasswordMailView(null, false), {
    showPreSubmitNotice: false,
    showSentNoMail: false,
    showSentSpam: false,
  });
});

test("post-submit copy follows the observed mail status", () => {
  const unconfigured = forgotPasswordMailView(false, true);
  assert.equal(unconfigured.showPreSubmitNotice, false);
  assert.equal(unconfigured.showSentNoMail, true);
  assert.equal(unconfigured.showSentSpam, false);

  const configured = forgotPasswordMailView(true, true);
  assert.equal(configured.showSentNoMail, false);
  assert.equal(configured.showSentSpam, true);
});

test("the forgot-password route probes mail status on mount and drops the password hint", () => {
  const source = readFileSync(new URL("../routes/forgot-password.tsx", import.meta.url), "utf8");
  assert.match(source, /fetch\("\/api\/mail-status"\)/);
  assert.match(source, /showPreSubmitNotice/);
  assert.match(source, /t\.forgotNoMailNotice/);
  assert.match(source, /data-testid="forgot-mail-warning"/);
  assert.doesNotMatch(source, /t\.passwordHint/);
  // The probe must not wait for `sent`; checking `/api/mail-status` only after
  // submit was the bug this replaces.
  const effect = source.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[\]\);/)?.[0] ?? "";
  assert.ok(effect.includes("/api/mail-status"), "mail-status probe not found in mount effect");
  assert.doesNotMatch(effect, /\bsent\b/);
});
