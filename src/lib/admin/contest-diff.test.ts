import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contestDiff, describeContestChange, hasContestChanges } from "./contest-diff.ts";

const base = {
  slug: "noip",
  name_zh: "全国青少年信息学奥林匹克联赛",
  category: "oi",
  format: { team: "individual", venue: "onsite" },
  season: [
    { phase: "registration", start: "2026-09-01", end: "2026-10-15", year: 2026 },
    { phase: "prelim", start: "2026-10-18", end: "2026-10-18", year: 2026 },
  ],
  tags: ["oi", "ccf"],
  popularity: 90,
  hidden: false,
  note_zh: "",
  official_url: "https://example.org",
};

describe("contestDiff", () => {
  it("reports no change for an identical snapshot", () => {
    const d = contestDiff(base, { ...base });
    assert.deepEqual(d.changed, []);
    assert.equal(d.summary, "");
    assert.equal(hasContestChanges(base, { ...base }), false);
  });

  it("names the field a single change touched", () => {
    const d = contestDiff(base, { ...base, popularity: 80 });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.field, "popularity");
    assert.equal(d.changed[0]?.before, 90);
    assert.equal(d.changed[0]?.after, 80);
    assert.equal(d.summary, "热度");
  });

  it("detects a date change inside the season array", () => {
    const d = contestDiff(base, {
      ...base,
      season: [
        { phase: "registration", start: "2026-09-01", end: "2026-10-20", year: 2026 },
        { phase: "prelim", start: "2026-10-18", end: "2026-10-18", year: 2026 },
      ],
    });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.field, "season");
  });

  it("ignores a season that was only reordered", () => {
    // The console's season editor emits rows in whatever order the operator
    // typed them. A positional compare would report a change on every save
    // where the operator merely scrolled the list, and a diff that is always
    // red is a diff nobody reads.
    const d = contestDiff(base, { ...base, season: [...base.season].reverse() });
    assert.deepEqual(d.changed, [], "reordering is not a change");
  });

  it("still detects a reorder that also moved a date", () => {
    const d = contestDiff(base, {
      ...base,
      season: [
        { phase: "prelim", start: "2026-10-19", end: "2026-10-19", year: 2026 },
        { phase: "registration", start: "2026-09-01", end: "2026-10-15", year: 2026 },
      ],
    });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.field, "season");
  });

  it("treats tag order as meaningful, because it drives the card's label order", () => {
    assert.equal(hasContestChanges(base, { ...base, tags: ["oi", "ccf"] }), false);
    const d = contestDiff(base, { ...base, tags: ["ccf", "oi"] });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.field, "tags");
  });

  it("descends into the nested format object", () => {
    const d = contestDiff(base, { ...base, format: { team: "individual", venue: "online" } });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.field, "format.venue");
    assert.equal(d.changed[0]?.label, "比赛形式");
  });

  it("reports both halves of a format change", () => {
    const d = contestDiff(base, { ...base, format: { team: "team", venue: "online" } });
    assert.deepEqual(d.changed.map((c) => c.field).sort(), ["format.team", "format.venue"]);
  });

  it("reports a boolean flip", () => {
    const d = contestDiff(base, { ...base, hidden: true });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.field, "hidden");
    assert.equal(d.changed[0]?.before, false);
    assert.equal(d.changed[0]?.after, true);
  });

  it("reports a cleared text field rather than treating empty as missing", () => {
    const d = contestDiff({ ...base, note_zh: "备注" }, { ...base, note_zh: "" });
    assert.equal(d.changed.length, 1);
    assert.equal(d.changed[0]?.after, "");
  });

  it("lists every touched field in one pass", () => {
    const d = contestDiff(base, { ...base, popularity: 10, hidden: true, name_zh: "新名字" });
    assert.deepEqual(d.changed.map((c) => c.field).sort(), ["hidden", "name_zh", "popularity"]);
    assert.equal(d.summary, "中文名、热度、隐藏");
  });

  it("survives a missing side instead of throwing", () => {
    // A partial PATCH leaves fields absent; the diff must still say what landed.
    const d = contestDiff(base, { slug: "noip", popularity: 12 });
    assert.equal(d.changed.some((c) => c.field === "popularity"), true);
    assert.equal(d.changed.some((c) => c.field === "name_zh"), true);
  });

  it("does not report the runtime-only updatedAt stamp as a content change", () => {
    // `updatedAt` is written on every save by definition, so including it would
    // make every diff non-empty and destroy the signal.
    const d = contestDiff({ ...base, updatedAt: "2026-10-01" }, { ...base, updatedAt: "2026-10-02" });
    assert.deepEqual(d.changed, []);
  });
});

describe("describeContestChange", () => {
  it("names the operator and the fields", () => {
    const d = contestDiff(base, { ...base, popularity: 1 });
    assert.equal(describeContestChange("admin", d), "admin 编辑了赛事：热度");
  });

  it("says so explicitly when a save changed nothing", () => {
    // Silently writing an empty summary is how "someone clicked save 40 times"
    // becomes indistinguishable from "someone edited it 40 times".
    assert.match(describeContestChange("admin", contestDiff(base, base)), /无字段变化/);
  });
});
