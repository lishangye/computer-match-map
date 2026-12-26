import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatPrizeUsd, normalizePrizeUsd, totalPrizePoolUsd } from "./prize.ts";

describe("normalizePrizeUsd", () => {
  it("keeps positive finite numbers and rounds them to whole dollars", () => {
    assert.equal(normalizePrizeUsd(50000), 50000);
    assert.equal(normalizePrizeUsd(1234.6), 1235);
    assert.equal(normalizePrizeUsd(1234.4), 1234);
  });

  it("rejects zero, negative, non-finite and non-numeric values", () => {
    for (const value of [0, -1, -50000, Number.NaN, Infinity, -Infinity, "50000", null, undefined, true, {}]) {
      assert.equal(normalizePrizeUsd(value), undefined, `expected undefined for ${String(value)}`);
    }
    assert.equal(normalizePrizeUsd(0.4), undefined);
  });
});

describe("formatPrizeUsd", () => {
  it("formats full USD amounts", () => {
    assert.equal(formatPrizeUsd(50000, "en"), "$50,000");
    assert.equal(formatPrizeUsd(50000, "zh"), "$50,000");
    assert.equal(formatPrizeUsd(1200000, "en"), "$1,200,000");
  });

  it("formats compact USD amounts", () => {
    assert.equal(formatPrizeUsd(50000, "en", { compact: true }), "$50K");
    assert.equal(formatPrizeUsd(1500, "en", { compact: true }), "$1.5K");
    assert.equal(formatPrizeUsd(1000, "en", { compact: true }), "$1K");
    assert.equal(formatPrizeUsd(1200000, "en", { compact: true }), "$1.2M");
    assert.equal(formatPrizeUsd(15000000, "en", { compact: true }), "$15M");
    assert.equal(formatPrizeUsd(500, "en", { compact: true }), "$500");
  });

  it("never leaks CJK characters into English output", () => {
    for (const opts of [{}, { compact: true }]) {
      assert.doesNotMatch(formatPrizeUsd(50000, "en", opts), /[\u4e00-\u9fff]/);
    }
  });
});

describe("totalPrizePoolUsd", () => {
  it("sums structured prizes and ignores unpriced rows", () => {
    assert.equal(
      totalPrizePoolUsd([
        { prize_usd: 50000 },
        { prize_usd: undefined },
        { prize_usd: 10000 },
        {},
      ]),
      60000,
    );
  });

  it("is zero for an empty catalog and ignores malformed values", () => {
    assert.equal(totalPrizePoolUsd([]), 0);
    assert.equal(totalPrizePoolUsd([{ prize_usd: -5 }, { prize_usd: Number.NaN }]), 0);
  });
});
