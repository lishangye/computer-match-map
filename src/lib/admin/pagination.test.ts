import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clampPage,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  pageCount,
  pageSummary,
  paginate,
} from "./pagination.ts";

test("a missing request gets the defaults, not zero", () => {
  assert.deepEqual(clampPage(), { limit: DEFAULT_PAGE_SIZE, offset: 0 });
  assert.deepEqual(clampPage(null), { limit: DEFAULT_PAGE_SIZE, offset: 0 });
  assert.deepEqual(clampPage({}), { limit: DEFAULT_PAGE_SIZE, offset: 0 });
  // An explicit `limit: 0` clamps up to the smallest usable page rather than
  // falling back to the default: the caller did ask for a page, just an
  // impossible one, and silently showing 50 rows to someone who asked for none
  // is the more surprising answer.
  assert.equal(clampPage({ limit: 0 }).limit, 1);
});

test("limit is clamped at both ends", () => {
  assert.equal(clampPage({ limit: 10 }).limit, 10);
  assert.equal(clampPage({ limit: MAX_PAGE_SIZE }).limit, MAX_PAGE_SIZE);
  assert.equal(clampPage({ limit: MAX_PAGE_SIZE + 1 }).limit, MAX_PAGE_SIZE);
  assert.equal(clampPage({ limit: 1_000_000 }).limit, MAX_PAGE_SIZE);
  assert.equal(clampPage({ limit: -5 }).limit, 1);
});

test("offset never goes negative", () => {
  assert.equal(clampPage({ offset: 0 }).offset, 0);
  assert.equal(clampPage({ offset: 120 }).offset, 120);
  assert.equal(clampPage({ offset: -1 }).offset, 0);
  assert.equal(clampPage({ offset: -99999 }).offset, 0);
});

test("a query-string limit is honoured, not rejected", () => {
  // `?limit=20` is a real request for 20 rows. Treating the string as malformed
  // and silently substituting the default is the kind of quiet substitution
  // that makes a page look like it ignored the operator.
  assert.equal(clampPage({ limit: "20" }).limit, 20);
  assert.equal(clampPage({ limit: " 35 " }).limit, 35);
  assert.equal(clampPage({ offset: "40" }).offset, 40);
});

test("garbage falls back to the default instead of throwing", () => {
  // These arrive from pagination buttons; a bad value must not be able to 500
  // the console page.
  assert.equal(clampPage({ limit: "abc" }).limit, DEFAULT_PAGE_SIZE);
  assert.equal(clampPage({ limit: "" }).limit, DEFAULT_PAGE_SIZE);
  assert.equal(clampPage({ limit: null }).limit, DEFAULT_PAGE_SIZE);
  assert.equal(clampPage({ limit: Number.NaN }).limit, DEFAULT_PAGE_SIZE);
  assert.equal(clampPage({ limit: Infinity }).limit, DEFAULT_PAGE_SIZE);
  assert.equal(clampPage({ limit: {} }).limit, DEFAULT_PAGE_SIZE);
  assert.equal(clampPage({ offset: "nope" }).offset, 0);
});

test("fractional input is truncated, not rounded into a valid-looking page", () => {
  assert.equal(clampPage({ limit: 20.9 }).limit, 20);
  assert.equal(clampPage({ offset: 5.7 }).offset, 5);
});

test("paginate slices the window and reports the unfiltered total", () => {
  const all = Array.from({ length: 137 }, (_, i) => i + 1);
  const page = paginate(all, { limit: 20, offset: 40 });
  assert.equal(page.rows.length, 20);
  assert.equal(page.rows[0], 41);
  assert.equal(page.rows[19], 60);
  // The total is the whole set, not the page — that is what lets the UI say
  // "there are more" instead of leaving the operator to infer it.
  assert.equal(page.total, 137);
  assert.equal(page.limit, 20);
  assert.equal(page.offset, 40);
});

test("an offset past the end yields no rows but keeps the total", () => {
  const all = [1, 2, 3];
  const page = paginate(all, { limit: 20, offset: 100 });
  assert.deepEqual(page.rows, []);
  assert.equal(page.total, 3);
});

test("pageSummary says what is on the table after this page", () => {
  // Page 1 of 7. The "remaining" figure is the one the UI shows, so it must be
  // the tail, not rows-before plus tail.
  assert.deepEqual(pageSummary({ shown: 20, total: 137, offset: 0 }), {
    shown: 20,
    from: 1,
    to: 20,
    total: 137,
    remaining: 117,
  });
  assert.deepEqual(pageSummary({ shown: 20, total: 137, offset: 100 }), {
    shown: 20,
    from: 101,
    to: 120,
    total: 137,
    remaining: 17,
  });
  assert.deepEqual(pageSummary({ shown: 17, total: 137, offset: 120 }), {
    shown: 17,
    from: 121,
    to: 137,
    total: 137,
    remaining: 0,
  });
});

test("pageSummary reports nothing remaining for an empty list", () => {
  // `from` must read 0, not 1, when there is nothing to point at.
  assert.deepEqual(pageSummary({ shown: 0, total: 0, offset: 0 }), {
    shown: 0,
    from: 0,
    to: 0,
    total: 0,
    remaining: 0,
  });
});

test("pageSummary agrees with what paginate actually sliced", () => {
  // Ties the two together: `shown` is the real row count and `to` is the last
  // row on screen, so a "第 121–137 条 / 共 137 条" line can never overstate.
  const all = Array.from({ length: 45 }, (_, i) => i);
  for (const [limit, offset] of [
    [20, 0],
    [20, 20],
    [20, 40],
    [50, 0],
  ]) {
    const paged = paginate(all, { limit, offset });
    const summary = pageSummary({
      shown: paged.rows.length,
      total: paged.total,
      offset: paged.offset,
    });
    assert.equal(summary.to, offset + paged.rows.length);
    assert.equal(summary.remaining, Math.max(all.length - offset - paged.rows.length, 0));
    assert.ok(summary.to <= all.length, `${summary.to} <= ${all.length}`);
  }
});

test("pageCount rounds up and never reports zero pages", () => {
  assert.equal(pageCount(0, 20), 1);
  assert.equal(pageCount(1, 20), 1);
  assert.equal(pageCount(20, 20), 1);
  assert.equal(pageCount(21, 20), 2);
  assert.equal(pageCount(137, 20), 7);
  // A zero limit would otherwise divide by zero; the clamp makes it
  // unreachable, and this pins the guard rather than trusting that.
  assert.equal(pageCount(10, 0), 1);
});
