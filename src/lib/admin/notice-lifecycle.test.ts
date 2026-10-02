import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNoticeExpiry, resolveExpiry } from "./notice-lifecycle.ts";

test("a bare day expires at the end of that local day, not its UTC start", () => {
  // 23:59:59 on 2026-10-12 in Asia/Shanghai is 15:59:59Z, not 00:00:00Z. Reading it
  // as UTC midnight would hide the notice a full day early — the opposite of the
  // bug this module was extracted to make testable.
  assert.equal(parseNoticeExpiry("2026-10-12"), "2026-10-12T15:59:59.000Z");
  // And it is after noon UTC on the same day, so a notice expiring "today" in
  // Asia/Shanghai is not already expired when Postgres compares against now().
  const parsed = new Date(parseNoticeExpiry("2026-10-12") as string);
  assert.equal(parsed.toISOString().slice(11, 19), "15:59:59");
});

test("an empty or unparseable field means no expiry rather than an invalid date", () => {
  // A malformed value must not become `Invalid Date` in SQL: that is a 500 on save
  // for a typo in a form field, and the operator loses the edit.
  assert.equal(parseNoticeExpiry(""), null);
  assert.equal(parseNoticeExpiry("   "), null);
  assert.equal(parseNoticeExpiry("not a date"), null);
  assert.equal(parseNoticeExpiry(undefined), null);
  assert.equal(parseNoticeExpiry(null), null);
  assert.equal(parseNoticeExpiry({}), null);
});

test("a full timestamp is taken as given", () => {
  assert.equal(parseNoticeExpiry("2026-10-12T08:00:00Z"), "2026-10-12T08:00:00.000Z");
});

test("an absurdly long field is clipped, not passed to Date", () => {
  assert.equal(parseNoticeExpiry("x".repeat(500)), null);
});

test("an absent field keeps the previous expiry; an explicit null clears it", () => {
  // This is the defect: `provided ?? previous` returns `previous` for `null`, so
  // clearing an expiry wrote the old timestamp back and `listNotices` kept filtering
  // the notice out forever. There was no way to un-expire a notice.
  assert.equal(resolveExpiry(undefined, "2020-01-01T00:00:00.000Z"), "2020-01-01T00:00:00.000Z");
  assert.equal(resolveExpiry(null, "2020-01-01T00:00:00.000Z"), null);
  assert.equal(resolveExpiry("2026-10-12T15:59:59.000Z", "2020-01-01T00:00:00.000Z"), "2026-10-12T15:59:59.000Z");
});

test("a cleared expiry survives being written and read back", () => {
  // The full path the console takes: parse the cleared form field, resolve it against
  // the stored value, write null, then read it back as the un-expiring state.
  const previous = "2020-01-01T00:00:00.000Z";
  const resolved = resolveExpiry(parseNoticeExpiry(""), previous);
  assert.equal(resolved, null);
  assert.equal(resolveExpiry(resolved, previous), null, "null must not resurrect the old value");
});

test("all three states stay distinct", () => {
  // Negative case, zero distance from the trigger: `null` and `undefined` are the two
  // inputs the buggy `??` merged. Asserting only "a value is returned" would pass for
  // both and hide the defect.
  assert.notEqual(resolveExpiry(null, "P"), resolveExpiry(undefined, "P"));
  assert.equal(resolveExpiry(null, null), null);
  assert.equal(resolveExpiry(undefined, null), null);
});
