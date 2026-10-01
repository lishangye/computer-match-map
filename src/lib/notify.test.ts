import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Contest, SeasonPhase } from "../data/types.ts";
import { buildContestChangeMail, buildReminderDigestMail } from "./notify.ts";
import type { FieldChange } from "./admin/contest-diff.ts";
import { upcomingReminders } from "./reminders.ts";

const SITE = "https://atlas.example/";
const TODAY = "2026-10-01";

function phase(p: Partial<SeasonPhase> & Pick<SeasonPhase, "phase" | "start" | "end">): SeasonPhase {
  return { year: Number(p.start.slice(0, 4)), note_zh: "", note_en: "", ...p };
}

const contest: Contest = {
  id: "noip",
  slug: "noip",
  name_zh: "全国青少年信息学奥林匹克联赛",
  name_en: "NOI Prelim",
  short_zh: "NOIP",
  short_en: "NOIP",
  category: "oi",
  audience: "middle",
  format: { team: "individual", venue: "onsite" },
  organizer_zh: "",
  organizer_en: "",
  summary_zh: "",
  summary_en: "",
  rules_zh: "",
  rules_en: "",
  focus_zh: "",
  focus_en: "",
  awards_zh: "",
  awards_en: "",
  weight_zh: "",
  weight_en: "",
  official_url: "https://example.org",
  extra_links: [],
  sites_zh: [],
  sites_en: [],
  season: [phase({ phase: "registration", start: "2026-09-01", end: "2026-10-05" })],
  periodic: false,
  featured: false,
  popularity: 90,
  tags: [],
};

describe("buildReminderDigestMail", () => {
  const reminders = upcomingReminders([contest], { today: TODAY });

  it("produces no mail when there is nothing to say", () => {
    // A "no deadlines" email is how a sender teaches readers to filter it out.
    assert.equal(buildReminderDigestMail("a@b.co", [], "zh", SITE), null);
  });

  it("names the contest and the deadline", () => {
    const draft = buildReminderDigestMail("a@b.co", reminders, "zh", SITE);
    assert.ok(draft);
    assert.equal(draft.to, "a@b.co");
    assert.match(draft.subject, /未来 1 个/);
    assert.match(draft.text, /全国青少年信息学奥林匹克联赛/);
    assert.match(draft.text, /报名截止 2026-10-05/);
  });

  it("normalizes a trailing slash on the site URL", () => {
    const draft = buildReminderDigestMail("a@b.co", reminders, "zh", "https://atlas.example/");
    assert.match(draft!.text, /https:\/\/atlas\.example$/m);
    assert.doesNotMatch(draft!.text, /atlas\.example\/\s*$/m);
  });

  it("uses the English subject when asked", () => {
    const draft = buildReminderDigestMail("a@b.co", reminders, "en", SITE);
    assert.match(draft!.subject, /Contest Atlas/);
    assert.match(draft!.subject, /1 upcoming sign-up and starts/);
  });
});

const before = [phase({ phase: "registration", start: "2026-09-01", end: "2026-10-15" })];

describe("buildContestChangeMail", () => {
  const change = (over: Partial<FieldChange> = {}): FieldChange => ({
    field: "season",
    label: "赛段",
    before: before,
    after: [phase({ phase: "registration", start: "2026-09-01", end: "2026-10-20" })],
    ...over,
  });

  it("produces no mail when nothing changed", () => {
    assert.equal(
      buildContestChangeMail({ to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip", changes: [], lang: "zh", siteUrl: SITE }),
      null,
    );
  });

  it("reports a moved date as a move, not as an add plus a remove", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip", changes: [change()], lang: "zh", siteUrl: SITE,
    });
    assert.ok(draft);
    assert.match(draft.text, /报名：2026-09-01 ~ 2026-10-15 → 2026-09-01 ~ 2026-10-20/);
    assert.doesNotMatch(draft.text, /新增 报名/);
    assert.doesNotMatch(draft.text, /移除 报名/);
  });

  it("prints the range that actually moved, not the one that stayed", () => {
    // The old bug printed `old.start → new.start`, which for a registration
    // window that only lost a day is the one field that did not change at all.
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip", changes: [change()], lang: "zh", siteUrl: SITE,
    });
    assert.doesNotMatch(draft!.text, /2026-09-01 → 2026-09-01/);
  });

  it("reports a genuinely new phase as an addition", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip",
      changes: [change({ after: [...before, phase({ phase: "final", start: "2026-11-01", end: "2026-11-02" })] })],
      lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /新增 决赛：2026-11-01 ~ 2026-11-02/);
  });

  it("reports a dropped phase as a removal", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip", changes: [change({ after: [] })], lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /移除 报名：2026-09-01 ~ 2026-10-15/);
  });

  it("renders a scalar change as label: old → new", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip",
      changes: [{ field: "popularity", label: "热度", before: 90, after: 10 }],
      lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /热度：90 → 10/);
  });

  it("renders a boolean with a readable word, not true/false", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip",
      changes: [{ field: "hidden", label: "隐藏", before: false, after: true }],
      lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /隐藏：否 \/ no → 是 \/ yes/);
    assert.doesNotMatch(draft!.text, /true/);
    assert.doesNotMatch(draft!.text, /false/);
  });

  it("collapses a single-day phase to one date instead of a repeated range", () => {
    const oneDay = (p: string, d: string) => phase({ phase: "final" as const, start: d, end: d });
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip",
      changes: [change({ after: [...before, oneDay("final", "2026-11-01")] })],
      lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /新增 决赛：2026-11-01\n/);
    assert.doesNotMatch(draft!.text, /2026-11-01 ~ 2026-11-01/);
  });

  it("truncates a long free-text value rather than republishing the record", () => {
    // A change notice gets forwarded; the whole record does not belong in it.
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip",
      changes: [{ field: "summary_zh", label: "简介（中文）", before: "x".repeat(400), after: "y" }],
      lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /…/);
    assert.ok(draft!.text.length < 600, `body was ${draft!.text.length} chars`);
  });

  it("links to the contest page", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "NOIP", nameEn: "NOIP", slug: "noip", changes: [change()], lang: "zh", siteUrl: SITE,
    });
    assert.match(draft!.text, /https:\/\/atlas\.example\/contest\/noip/);
  });

  it("uses the English name in an English mail", () => {
    const draft = buildContestChangeMail({
      to: "a@b.co", nameZh: "全国青少年信息学奥林匹克联赛", nameEn: "NOI Prelim", slug: "noip",
      changes: [change()], lang: "en", siteUrl: SITE,
    });
    assert.match(draft!.subject, /NOI Prelim/);
    assert.match(draft!.text, /sign-up: 2026-09-01 ~ 2026-10-15 → 2026-09-01 ~ 2026-10-20/);
  });
});
