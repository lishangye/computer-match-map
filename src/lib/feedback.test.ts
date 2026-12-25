import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertTransition,
  canTransition,
  FeedbackError,
  FEEDBACK_KIND_LABELS,
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  feedbackKindLabel,
  feedbackOnContestSuffix,
  MAX_BODY_LENGTH,
  MIN_BODY_LENGTH,
  parseFeedbackInput,
  resolvedAtFor,
} from "./feedback.ts";

const ok = "NOIP 报名截止日期应该是 10 月 20 日，不是 10 月 15 日。";

describe("parseFeedbackInput", () => {
  it("accepts a plain correction", () => {
    const out = parseFeedbackInput({ kind: "correction", body: ok });
    assert.equal(out.kind, "correction");
    assert.equal(out.contestSlug, null);
    assert.equal(out.body, ok);
    assert.equal(out.contact, "");
  });

  it("defaults an unknown kind to correction rather than rejecting the report", () => {
    // The report is the scarce thing. Losing it to an enum mismatch is a far
    // worse outcome than filing it under the default bucket.
    assert.equal(parseFeedbackInput({ kind: "nonsense", body: ok }).kind, "correction");
    assert.equal(parseFeedbackInput({ body: ok }).kind, "correction");
  });

  it("keeps newlines but caps runs of blank ones", () => {
    const out = parseFeedbackInput({ body: "第一行说明日期不对\n\n\n\n第二行补充官网链接" });
    assert.equal(out.body, "第一行说明日期不对\n\n第二行补充官网链接");
  });

  it("rejects a body that is too short, and names the field", () => {
    assert.throws(
      () => parseFeedbackInput({ body: "短" }),
      (err: unknown) => err instanceof FeedbackError && err.field === "body",
    );
  });

  it("rejects a body past the cap instead of truncating it silently", () => {
    // A silently truncated report is a report the operator cannot act on.
    assert.throws(
      () => parseFeedbackInput({ body: "x".repeat(MAX_BODY_LENGTH + 1) }),
      (err: unknown) => err instanceof FeedbackError && err.field === "body",
    );
  });

  it("accepts a body exactly at the lower bound", () => {
    // Derived from the failing case by removing exactly one character of slack,
    // so an off-by-one in the bound would show up here.
    const exact = "x".repeat(MIN_BODY_LENGTH);
    assert.equal(parseFeedbackInput({ body: exact }).body, exact);
    assert.throws(() => parseFeedbackInput({ body: "x".repeat(MIN_BODY_LENGTH - 1) }));
  });

  it("validates the contest slug against the same rule the rest of the app uses", () => {
    assert.equal(parseFeedbackInput({ body: ok, contestSlug: "noip-2026" }).contestSlug, "noip-2026");
    // The slug reaches an admin list and later a link, so it is held to SLUG_RE
    // rather than a length check.
    assert.throws(
      () => parseFeedbackInput({ body: ok, contestSlug: "../etc/passwd" }),
      (err: unknown) => err instanceof FeedbackError && err.field === "contestSlug",
    );
    assert.throws(
      () => parseFeedbackInput({ body: ok, contestSlug: "has space" }),
      (err: unknown) => err instanceof FeedbackError && err.field === "contestSlug",
    );
  });

  it("treats a blank slug as no contest, not as an invalid one", () => {
    assert.equal(parseFeedbackInput({ body: ok, contestSlug: "  " }).contestSlug, null);
  });

  it("does not validate contact as an email, because it is free text", () => {
    // The field is an optional reply address. Over-validating it would drop
    // reports from readers who write "微信同号" or a handle.
    assert.equal(parseFeedbackInput({ body: ok, contact: "微信 abc123" }).contact, "微信 abc123");
  });

  it("rejects an over-long contact", () => {
    assert.throws(
      () => parseFeedbackInput({ body: ok, contact: "x".repeat(201) }),
      (err: unknown) => err instanceof FeedbackError && err.field === "contact",
    );
  });

  it("rejects a non-object", () => {
    assert.throws(() => parseFeedbackInput(null));
    assert.throws(() => parseFeedbackInput("hello"));
  });
});

describe("feedback lifecycle", () => {
  it("allows the normal queue progression", () => {
    assert.equal(canTransition("new", "ack"), true);
    assert.equal(canTransition("ack", "resolved"), true);
  });

  it("allows resolving straight from new for an obvious fix", () => {
    assert.equal(canTransition("new", "resolved"), true);
  });

  it("allows rejecting from any open state, because not every report is a real problem", () => {
    // Requiring a journey through `ack` to close a spurious report turns the
    // queue into a chore, and a queue nobody triages reports nothing.
    for (const from of ["new", "ack"] as const) {
      assert.equal(canTransition(from, "rejected"), true, `from ${from}`);
    }
  });

  it("treats resolved and rejected as terminal", () => {
    // Reopening from a terminal state is how a closed item silently becomes
    // un-actionable in the queue. Note this includes a terminal → terminal move
    // to the OTHER terminal state: a resolved report is not "rejected", it was
    // acted on, and relabelling it would rewrite the history.
    for (const from of ["resolved", "rejected"] as const) {
      for (const to of ["new", "ack", "resolved", "rejected"] as const) {
        const allowed = from === to;
        assert.equal(canTransition(from, to), allowed, `${from} → ${to}`);
      }
    }
  });

  it("treats a no-op transition as allowed", () => {
    for (const s of FEEDBACK_STATUSES) {
      assert.equal(canTransition(s, s), true);
    }
  });

  it("stamps a resolution time only for terminal states", () => {
    assert.equal(resolvedAtFor("resolved"), true);
    assert.equal(resolvedAtFor("rejected"), true);
    assert.equal(resolvedAtFor("ack"), false);
    assert.equal(resolvedAtFor("new"), false);
  });

  it("throws on an illegal move, naming both sides", () => {
    assert.throws(() => assertTransition("resolved", "new"), /resolved → new/);
  });

  it("covers every status in both transition tables", () => {
    // A new status added to FEEDBACK_STATUSES without a transition entry would
    // otherwise be silently unreachable (and unreachable-from).
    assert.deepEqual(Object.keys({ new: 1, ack: 1, resolved: 1, rejected: 1 }).sort(), [...FEEDBACK_STATUSES].sort());
    for (const from of FEEDBACK_STATUSES) {
      for (const to of FEEDBACK_STATUSES) {
        assert.doesNotThrow(() => canTransition(from, to), `${from} → ${to}`);
      }
    }
  });
});

describe("kind coverage", () => {
  it("accepts every declared kind", () => {
    for (const kind of FEEDBACK_KINDS) {
      assert.equal(parseFeedbackInput({ kind, body: ok }).kind, kind);
    }
  });
});

describe("localized feedback labels", () => {
  it("has non-empty bilingual labels for every kind", () => {
    for (const kind of FEEDBACK_KINDS) {
      assert.ok(FEEDBACK_KIND_LABELS[kind].zh.trim().length > 0, `${kind}.zh`);
      assert.ok(FEEDBACK_KIND_LABELS[kind].en.trim().length > 0, `${kind}.en`);
    }
  });

  it("returns English labels with no Chinese or full-width punctuation", () => {
    const cjkOrFullWidth = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
    for (const kind of FEEDBACK_KINDS) {
      const label = feedbackKindLabel(kind, "en");
      assert.equal(label, FEEDBACK_KIND_LABELS[kind].en);
      assert.doesNotMatch(label, cjkOrFullWidth, `${kind}: ${label}`);
    }
    assert.equal(feedbackKindLabel("correction", "zh"), "日期有误");
  });

  it("uses ASCII parentheses in English and full-width in Chinese", () => {
    assert.equal(feedbackOnContestSuffix("en", "About this contest"), " (About this contest)");
    assert.equal(feedbackOnContestSuffix("zh", "针对这场比赛"), "（针对这场比赛）");
    assert.doesNotMatch(feedbackOnContestSuffix("en", "About this contest"), /[（）]/);
  });

  it("the feedback form selects labels by the active language", () => {
    const source = readFileSync(new URL("../components/feedback-form.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(source, /FEEDBACK_KIND_LABELS\[value\]\.zh/);
    assert.match(source, /feedbackKindLabel\(value,\s*lang\)/);
    assert.match(source, /feedbackOnContestSuffix\(lang,\s*t\.feedbackOnContest\)/);
    assert.doesNotMatch(source, /（\s*\{t\.feedbackOnContest\}/);
  });
});
