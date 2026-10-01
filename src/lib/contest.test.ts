import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { freshnessOf } from "./contest.ts";

describe("freshnessOf", () => {
  it("reads the pg `timestamptz::text` shape and keeps the offset", () => {
    // 04:34 UTC is 12:34 the same day in Asia/Shanghai.
    const f = freshnessOf({ updatedAt: "2026-10-01 04:34:56.789012+00" }, "2026-10-01");
    assert.equal(f?.iso, "2026-10-01");
    assert.equal(f?.staleDays, 0);
  });

  it("reads the PGLite JS-Date shape identically", () => {
    const f = freshnessOf(
      { updatedAt: "Thu Oct 01 2026 04:34:56 GMT+0000 (Coordinated Universal Time)" },
      "2026-10-01",
    );
    assert.equal(f?.iso, "2026-10-01");
  });

  it("reads an ISO stamp", () => {
    assert.equal(freshnessOf({ updatedAt: "2026-10-01T04:34:56.789Z" }, "2026-10-01")?.iso, "2026-10-01");
  });

  it("shifts to the Asia/Shanghai day near UTC midnight instead of the UTC one", () => {
    // 23:30 UTC on Sep 30 is already Oct 1 in Asia/Shanghai. A parser that
    // dropped the offset and read it as local time could report Sep 30.
    assert.equal(freshnessOf({ updatedAt: "2026-09-30 23:30:00+00" }, "2026-10-01")?.iso, "2026-10-01");
    // And the mirror case: 00:30 UTC is still Sep 30 in Asia/Shanghai.
    assert.equal(freshnessOf({ updatedAt: "2026-09-30 00:30:00+00" }, "2026-09-30")?.iso, "2026-09-30");
  });

  it("handles a non-UTC offset", () => {
    assert.equal(freshnessOf({ updatedAt: "2026-10-01 10:00:00+08:00" }, "2026-10-01")?.iso, "2026-10-01");
  });

  it("counts stale days from today", () => {
    assert.equal(freshnessOf({ updatedAt: "2026-09-24 00:00:00+00" }, "2026-10-01")?.staleDays, 7);
  });

  it("returns null rather than inventing a date", () => {
    assert.equal(freshnessOf({}, "2026-10-01"), null);
    assert.equal(freshnessOf({ updatedAt: undefined }, "2026-10-01"), null);
    assert.equal(freshnessOf({ updatedAt: "" }, "2026-10-01"), null);
    assert.equal(freshnessOf({ updatedAt: "not a date" }, "2026-10-01"), null);
  });

  it("formats the date per language", () => {
    const f = freshnessOf({ updatedAt: "2026-10-01 04:00:00+00" }, "2026-10-01");
    assert.equal(f?.date, "2026年10月1日");
  });
});
