import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FEEDBACK_ANON_QUOTA,
  FEEDBACK_USER_QUOTA,
  feedbackQuotaFor,
  feedbackRateBucket,
} from "./feedback.ts";

/**
 * The rate limit is the only brake on an endpoint that deliberately accepts
 * anonymous writes. It did not exist while two docstrings said it did, so these
 * pin the parts that decide *who* gets limited, rather than asserting that some
 * number happens to be positive.
 */

test("a signed-in reader is limited per account, not per address", () => {
  // Otherwise one shared NAT — a campus, an office, a carrier behind CGNAT — has a
  // single reader's reports exhaust everyone else's, and a legitimate correction
  // gets rejected for a reason that has nothing to do with it.
  assert.equal(feedbackRateBucket("u1", "1.2.3.4"), "feedback:user:u1");
  assert.equal(feedbackRateBucket("u1", "9.9.9.9"), "feedback:user:u1", "identity wins over address");
});

test("an anonymous submission falls back to the address", () => {
  assert.equal(feedbackRateBucket(null, "1.2.3.4"), "feedback:ip:1.2.3.4");
  assert.equal(feedbackRateBucket(undefined, "1.2.3.4"), "feedback:ip:1.2.3.4");
});

test("an anonymous submission with no readable address still gets a bucket", () => {
  // Returning "" here would collapse every address-less client onto one shared
  // counter, which is a denial of service on the correction channel by anyone who
  // can suppress the header. One shared bucket for the genuinely unknown case is
  // the safe direction to fail.
  assert.equal(feedbackRateBucket(null, null), "feedback:ip:unknown");
  assert.equal(feedbackRateBucket(null, "   "), "feedback:ip:unknown");
  assert.equal(feedbackRateBucket(null, undefined), "feedback:ip:unknown");
});

test("buckets are namespaced away from the Agent API counters", () => {
  // Both live in `agent_rate_limits`. A shared bucket would let a spammer burn the
  // API quota, or let an API sweep reset the feedback limit.
  assert.ok(feedbackRateBucket("u1", "1.1.1.1").startsWith("feedback:"));
  assert.notEqual(feedbackRateBucket("u1", "1.1.1.1"), "u1");
});

test("a signed-in reader gets the larger quota", () => {
  assert.equal(feedbackQuotaFor("u1"), FEEDBACK_USER_QUOTA);
  assert.equal(feedbackQuotaFor(null), FEEDBACK_ANON_QUOTA);
  assert.ok(FEEDBACK_USER_QUOTA.limit > FEEDBACK_ANON_QUOTA.limit);
});

test("the anonymous quota still leaves room for a real report", () => {
  // The number that matters is not "is it small" but "is it big enough". A reader
  // who spots three wrong dates and reports all three must not hit the wall.
  assert.ok(FEEDBACK_ANON_QUOTA.limit >= 3, "anon limit " + FEEDBACK_ANON_QUOTA.limit);
  // And the window must be long enough to finish writing one.
  assert.ok(FEEDBACK_ANON_QUOTA.windowSec >= 300, "window " + FEEDBACK_ANON_QUOTA.windowSec);
});
