import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { needsTrustWarning, trustSignals, STALE_AFTER_DAYS } from "./trust.ts";

const TODAY = "2026-10-01";

describe("trustSignals", () => {
  it("reports unknown rather than inventing a date when nothing was ever written", () => {
    const s = trustSignals({}, "zh", TODAY);
    assert.equal(s.verdict, "unknown");
    assert.equal(s.updatedIso, null);
    assert.equal(s.updatedLabel, null);
    assert.equal(s.staleDays, null);
  });

  it("treats an unparseable stamp as unknown, not as today", () => {
    assert.equal(trustSignals({ updatedAt: "not a date" }, "zh", TODAY).verdict, "unknown");
    assert.equal(trustSignals({ updatedAt: "" }, "zh", TODAY).verdict, "unknown");
    assert.equal(trustSignals({ updatedAt: "   " }, "zh", TODAY).verdict, "unknown");
  });

  it("counts stale days from today", () => {
    const s = trustSignals({ updatedAt: "2026-09-24 00:00:00+00" }, "zh", TODAY);
    assert.equal(s.staleDays, 7);
    assert.equal(s.updatedIso, "2026-09-24");
  });

  it("reads the pg and PGLite timestamp shapes identically", () => {
    const pg = trustSignals({ updatedAt: "2026-10-01 04:34:56.789012+00" }, "zh", TODAY);
    const pglite = trustSignals(
      { updatedAt: "Thu Oct 01 2026 04:34:56 GMT+0000 (Coordinated Universal Time)" },
      "zh",
      TODAY,
    );
    assert.equal(pg.verdict, "fresh");
    assert.deepEqual(pg, pglite);
  });

  it("shifts to the Asia/Shanghai day near UTC midnight", () => {
    // 23:30 UTC Sep 30 is already Oct 1 in Shanghai. Dropping the offset and
    // reading as local time would report Sep 30 and shift the verdict's day.
    assert.equal(
      trustSignals({ updatedAt: "2026-09-30 23:30:00+00" }, "zh", TODAY).updatedIso,
      "2026-10-01",
    );
    // Mirror: 00:30 UTC is still Sep 30 in Shanghai.
    assert.equal(
      trustSignals({ updatedAt: "2026-09-30 00:30:00+00" }, "zh", TODAY).updatedIso,
      "2026-09-30",
    );
  });

  it("puts a record exactly one day past the threshold into stale", () => {
    // Negative fixture derived from the fresh one by removing exactly one item
    // of slack — a "clearly old" example would pass even with an off-by-N bug.
    const justFresh = trustSignals({ updatedAt: "2026-09-01" }, "zh", TODAY, 30);
    assert.equal(justFresh.verdict, "fresh");
    const justStale = trustSignals({ updatedAt: "2026-08-31" }, "zh", TODAY, 30);
    assert.equal(justStale.verdict, "stale");
    assert.equal(justStale.staleDays, 31);
  });

  it("does not call a record stale at exactly the threshold day", () => {
    // 30 days is the boundary. `>` not `>=` — the label must mean "older than a
    // month", not "a month old".
    const s = trustSignals({ updatedAt: "2026-09-01" }, "zh", TODAY, STALE_AFTER_DAYS);
    assert.equal(s.staleDays, 30);
    assert.equal(s.verdict, "fresh");
  });

  it("lets a verification win over age", () => {
    // Written 400 days ago, verified yesterday. Re-checking and finding nothing
    // changed leaves updated_at untouched, so an age-first rule would call this
    // stale and throw away the fact that a human confirmed it.
    const s = trustSignals(
      { updatedAt: "2025-08-27", verifiedAt: "2026-09-30" },
      "zh",
      TODAY,
    );
    assert.equal(s.verdict, "verified");
    assert.equal(s.staleDays, 400);
    assert.equal(s.verifiedIso, "2026-09-30");
    assert.equal(s.verifiedLabel, "2026年9月30日");
  });

  it("reports a verification even when the record was never written", () => {
    const s = trustSignals({ verifiedAt: "2026-09-30" }, "zh", TODAY);
    assert.equal(s.verdict, "verified");
    assert.equal(s.updatedIso, null);
  });

  it("falls back to unknown when only the verification stamp is unparseable", () => {
    assert.equal(trustSignals({ updatedAt: "banana", verifiedAt: "banana" }, "zh", TODAY).verdict, "unknown");
  });

  it("formats the update day per language and defaults to English", () => {
    const s = trustSignals({ updatedAt: "2026-10-01 04:00:00+00" }, "en", TODAY);
    assert.equal(s.updatedLabel, "Oct 1, 2026");
    assert.equal(trustSignals({ updatedAt: "2026-10-01 04:00:00+00" }, undefined, TODAY).updatedLabel, "Oct 1, 2026");
    assert.equal(trustSignals({ updatedAt: "2026-10-01 04:00:00+00" }, "zh", TODAY).updatedLabel, "2026年10月1日");
  });
});

describe("needsTrustWarning", () => {
  it("warns on stale and unknown, but not on fresh or verified", () => {
    const cases: [Parameters<typeof trustSignals>[0], boolean][] = [
      [{ updatedAt: "2026-08-01" }, true],
      [{}, true],
      [{ updatedAt: "2026-09-25" }, false],
      [{ updatedAt: "2026-08-01", verifiedAt: "2026-09-30" }, false],
    ];
    for (const [input, expected] of cases) {
      assert.equal(needsTrustWarning(trustSignals(input, "zh", TODAY)), expected, JSON.stringify(input));
    }
  });

  it("does not warn on a freshly written record", () => {
    // "Recently written" is not a claim about correctness. A badge that appears
    // on every recent record trains readers to ignore it.
    assert.equal(needsTrustWarning(trustSignals({ updatedAt: "2026-09-30" }, "zh", TODAY)), false);
  });
});
