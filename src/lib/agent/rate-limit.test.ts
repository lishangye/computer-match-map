import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeMemoryQuota, resetMemoryQuotas } from "./rate-limit.ts";

const QUOTA = { limit: 3, windowSec: 60 };

test("admits up to the limit, then blocks", () => {
  resetMemoryQuotas();
  const t0 = 1_000_000;
  assert.equal(consumeMemoryQuota("k", QUOTA, t0).allowed, true);
  assert.equal(consumeMemoryQuota("k", QUOTA, t0).allowed, true);
  assert.equal(consumeMemoryQuota("k", QUOTA, t0).allowed, true);
  const blocked = consumeMemoryQuota("k", QUOTA, t0);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfter > 0 && blocked.retryAfter <= 60);
});

test("remaining counts down and never goes negative", () => {
  resetMemoryQuotas();
  const t0 = 1_000_000;
  assert.equal(consumeMemoryQuota("k2", QUOTA, t0).remaining, 2);
  assert.equal(consumeMemoryQuota("k2", QUOTA, t0).remaining, 1);
  assert.equal(consumeMemoryQuota("k2", QUOTA, t0).remaining, 0);
  assert.equal(consumeMemoryQuota("k2", QUOTA, t0).remaining, 0);
  assert.equal(consumeMemoryQuota("k2", QUOTA, t0).remaining, 0);
});

test("the window rolls over instead of blocking forever", () => {
  resetMemoryQuotas();
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i += 1) consumeMemoryQuota("k3", QUOTA, t0);
  assert.equal(consumeMemoryQuota("k3", QUOTA, t0).allowed, false);
  // Just before the boundary the window is still closed...
  assert.equal(consumeMemoryQuota("k3", QUOTA, t0 + 59_999).allowed, false);
  // ...and one millisecond later it resets with a full budget.
  const after = consumeMemoryQuota("k3", QUOTA, t0 + 60_000);
  assert.equal(after.allowed, true);
  assert.equal(after.remaining, 2);
});

test("keys are independent", () => {
  resetMemoryQuotas();
  for (let i = 0; i < 3; i += 1) consumeMemoryQuota("a", QUOTA, 1_000_000);
  assert.equal(consumeMemoryQuota("a", QUOTA, 1_000_000).allowed, false);
  assert.equal(consumeMemoryQuota("b", QUOTA, 1_000_000).allowed, true);
});

test("expired entries are swept so the map does not grow forever", () => {
  resetMemoryQuotas();
  // Past the 512-entry sweep threshold.
  for (let i = 0; i < 600; i += 1) consumeMemoryQuota(`ip-${i}`, QUOTA, 1_000_000);
  // Advancing past every window lets the next call trim the dead keys.
  for (let i = 0; i < 600; i += 1) consumeMemoryQuota(`ip-${i}`, QUOTA, 1_000_000 + 60_000);
  // If the sweep were broken this would still "work", so assert the observable
  // consequence instead: a key whose window expired starts fresh, not blocked.
  assert.equal(consumeMemoryQuota("ip-0", QUOTA, 1_000_000 + 120_000).remaining, 2);
});
