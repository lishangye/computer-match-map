import assert from "node:assert/strict";
import { test } from "node:test";
import { clampPopularity, MAX_BATCH_SIZE, planBulk } from "./bulk.ts";

test("an empty selection is refused", () => {
  // A batch that applies nothing reports success in most UIs. Refusing is the
  // only outcome that cannot be mistaken for a completed change.
  assert.throws(() => planBulk({ slugs: [], hidden: true }), /请先选择/);
  assert.throws(() => planBulk({ slugs: "noip", hidden: true }), /请先选择/);
  assert.throws(() => planBulk({ hidden: true }), /请先选择/);
  assert.throws(() => planBulk(null), /Bad input/);
  assert.throws(() => planBulk("noip"), /Bad input/);
});

test("a request that changes nothing is refused", () => {
  // Every field left blank means "do not modify". Sending that would touch
  // every selected row and write nothing, while reporting success.
  assert.throws(() => planBulk({ slugs: ["noip"] }), /没有勾选任何要修改的属性/);
  assert.throws(
    () => planBulk({ slugs: ["noip"], hidden: undefined, featured: undefined, popularity: "" }),
    /没有勾选任何要修改的属性/,
  );
  assert.throws(() => planBulk({ slugs: ["noip"], hidden: "false" }), /没有勾选任何要修改的属性/);
  // A real value is accepted.
  assert.deepEqual(planBulk({ slugs: ["noip"], hidden: false }).change, { hidden: false });
});

test("an unchecked checkbox stays 'leave alone', not 'set to false'", () => {
  // This is the distinction the whole feature rests on. `false` means "hide
  // it"; an absent field means "don't touch it". A form that collapses the two
  // would silently un-hide every contest in a batch that only meant to feature
  // them.
  const plan = planBulk({ slugs: ["noip"], featured: true });
  assert.deepEqual(plan.change, { featured: true });
  assert.equal("hidden" in plan.change, false);
  assert.equal("popularity" in plan.change, false);

  const both = planBulk({ slugs: ["noip"], hidden: false, featured: false });
  assert.deepEqual(both.change, { hidden: false, featured: false });
});

test("popularity is bounded and rejected out of range", () => {
  assert.equal(planBulk({ slugs: ["noip"], popularity: 80 }).change.popularity, 80);
  assert.equal(planBulk({ slugs: ["noip"], popularity: "80" }).change.popularity, 80);
  assert.equal(planBulk({ slugs: ["noip"], popularity: 0 }).change.popularity, 0);
  assert.equal(planBulk({ slugs: ["noip"], popularity: 100 }).change.popularity, 100);
  assert.throws(() => planBulk({ slugs: ["noip"], popularity: 101 }), /0–100/);
  assert.throws(() => planBulk({ slugs: ["noip"], popularity: -1 }), /0–100/);
  assert.throws(() => planBulk({ slugs: ["noip"], popularity: "abc" }), /热度/);
});

test("clampPopularity rounds and bounds, and treats junk as 0", () => {
  assert.equal(clampPopularity(50.4), 50);
  assert.equal(clampPopularity(50.6), 51);
  assert.equal(clampPopularity("72"), 72);
  assert.equal(clampPopularity(200), 100);
  assert.equal(clampPopularity(-20), 0);
  assert.equal(clampPopularity("nope"), 0);
  assert.equal(clampPopularity(undefined), 0);
  assert.equal(clampPopularity(Number.NaN), 0);
});

test("slugs are normalised and de-duplicated", () => {
  const plan = planBulk({ slugs: [" NOIP ", "noip", "Noip", "csp-s"], hidden: true });
  assert.deepEqual(plan.slugs, ["noip", "csp-s"]);
});

test("a malformed slug fails the whole batch", () => {
  // Partially applying a batch is worse than refusing it, so a bad slug in the
  // middle of the list must abort before anything is written.
  for (const bad of ["../etc", "a/b", "a b", "", "-x", "x-", "a_b", "a.b", "NOIP!", 42, null]) {
    assert.throws(() => planBulk({ slugs: ["noip", bad as string], hidden: true }), /Bad input|非法的赛事标识/);
  }
});

test("an oversized selection is refused with both numbers in the message", () => {
  const slugs = Array.from({ length: MAX_BATCH_SIZE + 1 }, (_, i) => `c${i}`);
  assert.throws(
    () => planBulk({ slugs, hidden: true }),
    (err: unknown) => {
      const message = (err as Error).message;
      // The operator needs both numbers to know how much to deselect.
      assert.ok(message.includes(String(MAX_BATCH_SIZE)), message);
      assert.ok(message.includes(String(MAX_BATCH_SIZE + 1)), message);
      return true;
    },
  );
  // Exactly at the cap is fine — the limit is inclusive.
  assert.equal(planBulk({ slugs: slugs.slice(0, MAX_BATCH_SIZE), hidden: true }).slugs.length, MAX_BATCH_SIZE);
});

test("a full plan carries exactly what the caller asked for", () => {
  const plan = planBulk({
    slugs: ["noip", "csp"],
    hidden: true,
    featured: false,
    popularity: 88,
  });
  assert.deepEqual(plan, { slugs: ["noip", "csp"], change: { hidden: true, featured: false, popularity: 88 } });
});

test("the plan is NOT a valid request — it must never be fed back in", () => {
  // This is a real defect, not a hypothetical: the console page validated the
  // request with `planBulk` and then handed the *result* to a server function
  // whose own validator is `planBulk` again. The output nests the changes under
  // `change`, so the second call saw no `hidden` / `featured` / `popularity` at
  // the top level and refused every batch with "没有勾选任何要修改的属性" —
  // while the operator had visibly picked one.
  //
  // The asymmetry is the point: the two shapes must stay different, so the
  // double-validation mistake fails loudly rather than silently.
  const plan = planBulk({ slugs: ["noip"], hidden: true });
  assert.deepEqual(Object.keys(plan).sort(), ["change", "slugs"]);
  assert.throws(
    () => planBulk(plan),
    /没有勾选任何要修改的属性/,
    "a plan must not be re-validatable as a request",
  );
});
