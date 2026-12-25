import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SIGN_OUT_TIMEOUT_MS,
  runSignOut,
  settleWithin,
} from "./sign-out-plan.mjs";

const TEST_TIMEOUT_MS = 20;

const hangs = () => new Promise(() => {});
const rejects = () => Promise.reject(new Error("network down"));
const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(overrides = {}) {
  /** @type {string[]} */
  const order = [];
  let requests = 0;
  const steps = {
    requestSignOut: () => {
      requests += 1;
      return Promise.resolve();
    },
    redirect: () => order.push("redirect"),
    timeoutMs: TEST_TIMEOUT_MS,
    ...overrides,
  };
  return {
    order,
    get requests() {
      return requests;
    },
    run: () => runSignOut(steps),
  };
}

test("a confirmed sign-out redirects after the server answers", async () => {
  const h = harness();
  await h.run();
  assert.equal(h.requests, 1);
  assert.deepEqual(h.order, ["redirect"]);
});

test("a sign-out that never settles throws and does NOT redirect", async () => {
  const h = harness({ requestSignOut: hangs });
  await assert.rejects(h.run(), /still signed in/);
  assert.deepEqual(h.order, [], "no redirect may claim a sign-out the server never made");
});

test("a rejected sign-out throws and does NOT redirect", async () => {
  const h = harness({ requestSignOut: rejects });
  await assert.rejects(h.run(), /still signed in/);
  assert.deepEqual(h.order, []);
});

test("a synchronous throw from requestSignOut fails without redirecting", async () => {
  const h = harness({
    requestSignOut: () => {
      throw new Error("no fetch");
    },
  });
  await assert.rejects(h.run(), /Sign-out failed/);
  assert.deepEqual(h.order, []);
});

test("timeout is distinguishable from a rejection", async () => {
  await assert.rejects(harness({ requestSignOut: hangs }).run(), /timed out/);
  await assert.rejects(harness({ requestSignOut: rejects }).run(), /Sign-out failed/);
});

test("settleWithin reports the outcome and never rejects", async () => {
  assert.equal(await settleWithin(() => Promise.resolve(), TEST_TIMEOUT_MS), "ok");
  assert.equal(await settleWithin(rejects, TEST_TIMEOUT_MS), "failed");
  assert.equal(await settleWithin(hangs, TEST_TIMEOUT_MS), "timeout");
});

test("settleWithin waits its full window, then gives up rather than hanging", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let outcome = null;
  const done = settleWithin(hangs, TEST_TIMEOUT_MS).then((o) => (outcome = o));

  t.mock.timers.tick(TEST_TIMEOUT_MS - 1);
  await flush();
  assert.equal(outcome, null, "the request still has time left");

  t.mock.timers.tick(1);
  await done;
  assert.equal(outcome, "timeout", "the caller is never left waiting on a wedged request");
});

test("default sign-out timeout is bounded", async (t) => {
  assert.ok(SIGN_OUT_TIMEOUT_MS > 0 && SIGN_OUT_TIMEOUT_MS <= 30_000);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness({ requestSignOut: hangs, timeoutMs: undefined });
  const done = h.run();
  t.mock.timers.tick(SIGN_OUT_TIMEOUT_MS);
  await assert.rejects(done, /timed out/);
});
