import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Contest, SeasonPhase } from "../data/types.ts";
import {
  clampLeadDays,
  daysUntil,
  deadlineLabel,
  digestText,
  reminderSlugs,
  remindersForContest,
  upcomingReminders,
  DEFAULT_LEAD_DAYS,
  MAX_LEAD_DAYS,
  MIN_LEAD_DAYS,
} from "./reminders.ts";

const TODAY = "2026-10-01";

function phase(p: Partial<SeasonPhase> & Pick<SeasonPhase, "phase" | "start" | "end">): SeasonPhase {
  return { year: Number(p.start.slice(0, 4)), note_zh: "", note_en: "", ...p };
}

function contest(over: Partial<Contest> = {}): Contest {
  return {
    id: "x",
    slug: "x",
    name_zh: "测试赛事",
    name_en: "Test Contest",
    short_zh: "测试",
    short_en: "Test",
    category: "algorithm",
    audience: "college",
    format: { team: "team", venue: "online" },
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
    official_url: "https://example.com",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [],
    periodic: false,
    featured: false,
    popularity: 50,
    tags: [],
    ...over,
  };
}

describe("clampLeadDays", () => {
  it("clamps to the offered range and falls back on garbage", () => {
    assert.equal(clampLeadDays(7), 7);
    assert.equal(clampLeadDays(0), MIN_LEAD_DAYS);
    assert.equal(clampLeadDays(-3), MIN_LEAD_DAYS);
    assert.equal(clampLeadDays(9999), MAX_LEAD_DAYS);
    assert.equal(clampLeadDays("14"), 14);
    assert.equal(clampLeadDays("abc"), DEFAULT_LEAD_DAYS);
    assert.equal(clampLeadDays(Number.NaN), DEFAULT_LEAD_DAYS);
    assert.equal(clampLeadDays(undefined), DEFAULT_LEAD_DAYS);
  });
});

describe("daysUntil", () => {
  it("counts whole days and goes negative in the past", () => {
    assert.equal(daysUntil("2026-10-01", "2026-10-01"), 0);
    assert.equal(daysUntil("2026-10-01", "2026-10-02"), 1);
    assert.equal(daysUntil("2026-10-01", "2026-09-30"), -1);
  });
});

describe("remindersForContest", () => {
  it("uses the registration END as the deadline", () => {
    const c = contest({
      season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-05" })],
    });
    const rows = remindersForContest(c, TODAY, 14, false);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.kind, "registration");
    assert.equal(rows[0]?.date, "2026-10-05");
    assert.equal(rows[0]?.daysLeft, 4);
  });

  it("uses the START for a live phase, never its end", () => {
    const c = contest({ season: [phase({ phase: "final", start: "2026-10-03", end: "2026-10-09" })] });
    const rows = remindersForContest(c, TODAY, 14, false);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.kind, "start");
    assert.equal(rows[0]?.date, "2026-10-03");
  });

  it("ignores a live phase that has already started", () => {
    // Its START is past; only the END is future, and an end is not an action
    // point. A naive "any future date in the season" rule would nag forever.
    const c = contest({ season: [phase({ phase: "final", start: "2026-09-20", end: "2026-10-09" })] });
    assert.deepEqual(remindersForContest(c, TODAY, 14, false), []);
  });

  it("excludes a deadline that closed yesterday", () => {
    const c = contest({ season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-09-30" })] });
    assert.deepEqual(remindersForContest(c, TODAY, 14, false), []);
  });

  it("includes a deadline that closes exactly on the horizon day", () => {
    // The window is inclusive: "tell me 14 days ahead" should include day 14.
    const c = contest({ season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-15" })] });
    assert.equal(remindersForContest(c, TODAY, 14, false).length, 1);
  });

  it("excludes a deadline one day past the horizon", () => {
    const c = contest({ season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-16" })] });
    assert.deepEqual(remindersForContest(c, TODAY, 14, false), []);
  });

  it("contributes nothing for a periodic contest", () => {
    // Codeforces/AtCoder/洛谷 run weekly: "a date is coming" is true forever and
    // would pin the digest at its cap with rows that never change.
    const c = contest({
      periodic: true,
      season: [phase({ phase: "contest", start: "2026-10-03", end: "2026-10-03" })],
    });
    assert.deepEqual(remindersForContest(c, TODAY, 14, false), []);
  });

  it("marks saved contests", () => {
    const c = contest({ season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-05" })] });
    assert.equal(remindersForContest(c, TODAY, 14, true)[0]?.saved, true);
    assert.equal(remindersForContest(c, TODAY, 14, false)[0]?.saved, false);
  });
});

describe("upcomingReminders", () => {
  const soon = contest({ slug: "b", season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-03" })] });
  const later = contest({ slug: "a", season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-10" })] });

  it("sorts soonest first regardless of catalog order", () => {
    const rows = upcomingReminders([later, soon], { today: TODAY });
    assert.deepEqual(rows.map((r) => r.slug), ["b", "a"]);
  });

  it("ties on daysLeft break by slug so the order is stable across reloads", () => {
    const x = contest({ slug: "zzz", season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-05" })] });
    const y = contest({ slug: "aaa", season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-05" })] });
    const rows = upcomingReminders([x, y], { today: TODAY });
    assert.deepEqual(rows.map((r) => r.slug), ["aaa", "zzz"]);
    assert.equal(rows[0]?.daysLeft, rows[1]?.daysLeft);
  });

  it("filters to saved contests when asked, before applying the limit", () => {
    // The failure this guards: filtering AFTER the cap lets 200 saved-but-not-
    // urgent contests push every urgent unsaved one off the end — the exact
    // inversion "favorites only" is meant to avoid.
    const unsavedUrgent = contest({
      slug: "urgent-unsaved",
      season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-02" })],
    });
    const savedBoring = Array.from({ length: 30 }, (_, i) =>
      contest({
        slug: `saved-${String(i).padStart(2, "0")}`,
        season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-14" })],
      }),
    );
    const rows = upcomingReminders([...savedBoring, unsavedUrgent], {
      today: TODAY,
      favoritesOnly: true,
      favoriteSlugs: savedBoring.map((c) => c.slug),
      limit: 5,
    });
    assert.equal(rows.length, 5);
    assert.equal(rows.some((r) => r.slug === "urgent-unsaved"), false);
  });

  it("keeps unsaved contests when favoritesOnly is off", () => {
    const rows = upcomingReminders([soon, later], { today: TODAY, favoritesOnly: false });
    assert.equal(rows.length, 2);
  });

  it("skips hidden contests", () => {
    const hidden = contest({
      slug: "hidden-one",
      season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-02" })],
    }) as Contest & { hidden: boolean };
    hidden.hidden = true;
    const rows = upcomingReminders([hidden, soon], { today: TODAY });
    assert.deepEqual(rows.map((r) => r.slug), ["b"]);
  });

  it("applies the limit", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      contest({
        slug: `c${String(i).padStart(2, "0")}`,
        season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-14" })],
      }),
    );
    assert.equal(upcomingReminders(many, { today: TODAY, limit: 3 }).length, 3);
    assert.equal(upcomingReminders(many, { today: TODAY, limit: 0 }).length, 0);
  });
});

describe("reminderSlugs", () => {
  it("de-duplicates while keeping first-seen order", () => {
    const c = contest({ slug: "a", season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-02" })] });
    const rows = remindersForContest(c, TODAY, 14, false);
    assert.deepEqual(reminderSlugs([...rows, ...rows]), ["a"]);
  });
});

describe("deadlineLabel", () => {
  const base = upcomingReminders(
    [contest({ season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-01" })] })],
    { today: TODAY },
  )[0]!;

  it("says today when the day is here, and counts down otherwise", () => {
    assert.equal(deadlineLabel(base, "zh"), "今天截止");
    assert.equal(deadlineLabel(base, "en"), "today");
    const tomorrow = { ...base, daysLeft: 1 };
    assert.equal(deadlineLabel(tomorrow, "zh"), "还剩 1 天");
    assert.equal(deadlineLabel(tomorrow, "en"), "1 day left");
    const later = { ...base, daysLeft: 5 };
    assert.equal(deadlineLabel(later, "zh"), "还剩 5 天");
    assert.equal(deadlineLabel(later, "en"), "5 days left");
  });
});

describe("digestText", () => {
  it("returns empty for nothing to say, so the caller sends no mail", () => {
    // Mailing "no deadlines" teaches people to ignore the sender — the same
    // failure as mailing weekly regardless.
    assert.equal(digestText([], "zh", "https://x"), "");
  });

  it("names the contest, the kind and the date", () => {
    const rows = upcomingReminders(
      [
        contest({
          name_zh: "蓝桥杯",
          season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-03" })],
        }),
      ],
      { today: TODAY },
    );
    const text = digestText(rows, "zh", "https://atlas.example");
    assert.match(text, /蓝桥杯/);
    assert.match(text, /报名截止/);
    assert.match(text, /2026-10-03/);
    assert.match(text, /还剩 2 天/);
    assert.match(text, /https:\/\/atlas\.example/);
  });

  it("uses the English labels when asked", () => {
    const rows = upcomingReminders(
      [contest({ season: [phase({ phase: "registration", start: "2026-09-20", end: "2026-10-03" })] })],
      { today: TODAY },
    );
    assert.match(digestText(rows, "en", "https://x"), /sign-up closes/);
  });
});
