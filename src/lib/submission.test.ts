import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FEEDBACK_KINDS, FEEDBACK_KIND_LABELS } from "./feedback.ts";
import {
  SubmissionError,
  buildContestFromSubmission,
  buildSubmissionSeason,
  parseSubmissionInput,
  parseSubmissionPayload,
  slugifyContestName,
  uniqueContestSlug,
} from "./submission.ts";

const valid = {
  name_zh: "全国大学生 AI 挑战赛",
  name_en: "National Student AI Challenge",
  official_url: "https://ai.example.edu/contest",
  category: "ai",
  audience: "college",
  registration_start: "2026-03-01",
  registration_end: "2026-03-31",
  contest_start: "2026-04-10",
  contest_end: "2026-04-12",
  summary_zh: "面向大学生的 AI 数据科学竞赛。",
  summary_en: "An AI and data science contest for university students.",
  source_url: "https://ai.example.edu/contest/notice",
  contact: "微信 demo",
};

describe("submission validation", () => {
  it("accepts the full form including the ai category and builds a queue body", () => {
    const parsed = parseSubmissionInput(valid);
    assert.equal(parsed.payload.category, "ai");
    assert.equal(parsed.payload.audience, "college");
    assert.equal(parsed.payload.registration_start, "2026-03-01");
    assert.equal(parsed.payload.contest_end, "2026-04-12");
    assert.equal(parsed.contact, "微信 demo");
    assert.match(parsed.body, /National Student AI Challenge/);
    assert.match(parsed.body, /https:\/\/ai\.example\.edu\/contest/);
  });

  it("normalizes a one-sided date range to the same day", () => {
    const parsed = parseSubmissionInput({ ...valid, registration_end: "", contest_start: "", contest_end: "2026-04-12" });
    assert.equal(parsed.payload.registration_start, "2026-03-01");
    assert.equal(parsed.payload.registration_end, "2026-03-01");
    assert.equal(parsed.payload.contest_start, "2026-04-12");
    assert.equal(parsed.payload.contest_end, "2026-04-12");
  });

  it("rejects missing names and names that are too long", () => {
    assert.throws(
      () => parseSubmissionPayload({ ...valid, name_zh: "  " }),
      (err: unknown) => err instanceof SubmissionError && err.field === "name_zh",
    );
    assert.throws(
      () => parseSubmissionPayload({ ...valid, name_en: "x".repeat(201) }),
      (err: unknown) => err instanceof SubmissionError && err.field === "name_en",
    );
  });

  it("rejects non-http URLs and invalid URLs", () => {
    assert.throws(
      () => parseSubmissionPayload({ ...valid, official_url: "javascript:alert(1)" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "official_url",
    );
    assert.throws(
      () => parseSubmissionPayload({ ...valid, source_url: "not a url" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "source_url",
    );
  });

  it("rejects unknown categories and audiences", () => {
    assert.throws(
      () => parseSubmissionPayload({ ...valid, category: "robotics" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "category",
    );
    assert.throws(
      () => parseSubmissionPayload({ ...valid, audience: "everyone" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "audience",
    );
  });

  it("rejects fake calendar dates and reversed ranges", () => {
    assert.throws(
      () => parseSubmissionPayload({ ...valid, contest_start: "2026-02-30" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "contest_start",
    );
    assert.throws(
      () => parseSubmissionPayload({ ...valid, contest_start: "2026-04-12", contest_end: "2026-04-10" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "contest_end",
    );
  });

  it("requires at least one summary and caps contact", () => {
    assert.throws(
      () => parseSubmissionPayload({ ...valid, summary_zh: "", summary_en: "" }),
      (err: unknown) => err instanceof SubmissionError && err.field === "summary_zh",
    );
    assert.throws(
      () => parseSubmissionInput({ ...valid, contact: "x".repeat(201) }),
      (err: unknown) => err instanceof SubmissionError && err.field === "contact",
    );
  });

  it("declares submission as a feedback kind with a label", () => {
    assert.ok(FEEDBACK_KINDS.includes("submission"));
    assert.ok(FEEDBACK_KIND_LABELS.submission.zh.length > 0);
    assert.ok(FEEDBACK_KIND_LABELS.submission.en.length > 0);
  });
});

describe("submission promotion", () => {
  it("derives registration and contest phases from submitted dates", () => {
    const payload = parseSubmissionPayload(valid);
    const phases = buildSubmissionSeason(payload);
    assert.deepEqual(
      phases.map((phase) => [phase.phase, phase.start, phase.end]),
      [
        ["registration", "2026-03-01", "2026-03-31"],
        ["contest", "2026-04-10", "2026-04-12"],
      ],
    );
  });

  it("slugifies names safely and appends a suffix on collision", () => {
    assert.equal(slugifyContestName("National Student AI Challenge"), "national-student-ai-challenge");
    assert.equal(slugifyContestName("!!!"), "contest");
    assert.equal(uniqueContestSlug("demo-cup", []), "demo-cup");
    assert.equal(uniqueContestSlug("demo-cup", ["demo-cup"]), "demo-cup-2");
    assert.equal(uniqueContestSlug("demo-cup", ["demo-cup", "demo-cup-2"]), "demo-cup-3");
  });

  it("builds a valid contest input with a unique slug, source link and no hidden flag", () => {
    const built = buildContestFromSubmission(parseSubmissionPayload(valid), [
      "national-student-ai-challenge",
    ]);
    assert.equal(built.slug, "national-student-ai-challenge-2");
    assert.equal(built.id, built.slug);
    assert.equal(built.category, "ai");
    assert.equal(built.audience, "college");
    assert.equal(built.official_url, valid.official_url);
    assert.equal(built.periodic, false);
    assert.equal(built.featured, false);
    assert.equal(built.hidden, false);
    assert.equal(built.popularity, 50);
    assert.equal(built.season.length, 2);
    assert.deepEqual(built.extra_links, [
      { label_zh: "来源链接", label_en: "Source link", href: valid.source_url },
    ]);
    assert.deepEqual(built.tags, ["社区投稿"]);
  });

  it("does not duplicate the source link when it equals the official URL", () => {
    const built = buildContestFromSubmission(
      parseSubmissionPayload({ ...valid, source_url: valid.official_url }),
      [],
    );
    assert.deepEqual(built.extra_links, []);
  });

  it("refuses to promote a payload that no longer validates", () => {
    assert.throws(
      () => buildContestFromSubmission({ ...valid, category: "robotics" }, []),
      (err: unknown) => err instanceof SubmissionError && err.field === "category",
    );
  });
});
