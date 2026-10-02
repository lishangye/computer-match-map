import assert from "node:assert/strict";
import { test } from "node:test";
import { createDeadline } from "./deadline.ts";

/** A clock the test drives, so nothing here depends on real time passing. */
function fakeClock(start = 1_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

test("a fresh budget is not expired", () => {
  const clock = fakeClock();
  const budget = createDeadline(1000, clock.now);
  assert.equal(budget.expired(), false);
  assert.equal(budget.remainingMs(), 1000);
  assert.equal(budget.totalMs, 1000);
});

test("the boundary is inclusive: spent exactly at the limit counts as spent", () => {
  // Checked *before* each unit of work, so `>=` is the safe direction. With `>`
  // the loop would start one more 5-second webhook call after the budget was gone,
  // which is exactly the overrun this type exists to prevent.
  const clock = fakeClock();
  const budget = createDeadline(1000, clock.now);
  clock.advance(999);
  assert.equal(budget.expired(), false, "one millisecond left is still usable");
  clock.advance(1);
  assert.equal(budget.expired(), true, "exactly at the limit must be expired");
});

test("remaining time never goes negative", () => {
  const clock = fakeClock();
  const budget = createDeadline(1000, clock.now);
  clock.advance(5000);
  assert.equal(budget.expired(), true);
  assert.equal(budget.remainingMs(), 0);
});

test("a budget already spent before the first iteration is expired", () => {
  // Zero milliseconds is the degenerate configuration, and the loops must treat it
  // as "do nothing" rather than "unbounded" — otherwise a misconfigured budget
  // silently disables the very bound it was added to provide.
  const clock = fakeClock();
  const budget = createDeadline(0, clock.now);
  assert.equal(budget.expired(), true);
  assert.equal(budget.remainingMs(), 0);
});

test("time is measured from creation, not from the first check", () => {
  // A loop that is entered long after the budget was made (a slow write, a queued
  // request) must not get a fresh window by virtue of not having looked yet.
  const clock = fakeClock();
  const budget = createDeadline(1000, clock.now);
  clock.advance(2000);
  assert.equal(budget.expired(), true);
});
