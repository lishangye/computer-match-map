import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Contest, SeasonPhase } from "../data/types.ts";
import {
  buildIcs,
  catalogIcsEvents,
  contestIcsEvents,
  contestIcsUids,
  contestPhaseIcsEvent,
  icsTimingFor,
  type IcsEvent,
} from "./contest.ts";
import { selectIcsContests, selectIcsEvents } from "./ics-filter.ts";
import { personalIcsFeedResponse } from "./personal-ics-response.ts";
import { buildSavedExport, savedIcsEvents } from "./export.ts";
import { buildContestGoogleEventUrl } from "./calendar-links.ts";

function phase(start: string, end: string, extra: Partial<SeasonPhase> = {}): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)) || 2026,
    phase: "contest",
    start,
    end,
    note_zh: "",
    note_en: "",
    ...extra,
  };
}

function contest(slug: string, season: SeasonPhase[], extra: Partial<Contest> = {}): Contest {
  return {
    id: slug,
    slug,
    name_zh: `赛事 ${slug}`,
    name_en: `Contest ${slug}`,
    short_zh: slug,
    short_en: slug,
    category: "algorithm",
    audience: "college",
    format: { team: "individual", venue: "online" },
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
    official_url: "https://example.com/contest",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season,
    periodic: false,
    featured: true,
    popularity: 50,
    tags: [],
    ...extra,
  };
}

function unfold(ics: string): string[] {
  assert.ok(ics.endsWith("\r\n"), "calendar must end with CRLF");
  const lines: string[] = [];
  for (const line of ics.split("\r\n")) {
    if (line.startsWith(" ")) lines[lines.length - 1] += line.slice(1);
    else if (line) lines.push(line);
  }
  return lines;
}

function parseEvents(ics: string): Array<{ uid: string; start: string; end: string; title: string; description: string; url: string }> {
  const events: Array<{ uid: string; start: string; end: string; title: string; description: string; url: string }> = [];
  let current: Record<string, string> | null = null;
  for (const line of unfold(ics)) {
    if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT") {
      assert.ok(current);
      events.push({
        uid: current.UID ?? "",
        start: current.DTSTART ?? "",
        end: current.DTEND ?? "",
        title: current.SUMMARY ?? "",
        description: current.DESCRIPTION ?? "",
        url: current.URL ?? "",
      });
      current = null;
    } else if (current) {
      const colon = line.indexOf(":");
      const key = line.slice(0, colon).split(";")[0]!;
      current[key] = line.slice(colon + 1);
    }
  }
  return events;
}

const atcoder = contest("atcoder", [
  phase("2026-12-26", "2026-12-26", {
    start_time: "14:00",
    end_time: "18:00",
    note_zh: "AHC076（来源：AtCoder）",
    note_en: "AHC076 (Source: AtCoder)",
  }),
  phase("2026-12-26", "2026-12-26", {
    start_time: "20:00",
    end_time: "21:40",
    note_zh: "ABC490（来源：AtCoder）",
    note_en: "ABC490 (Source: AtCoder)",
  }),
  phase("2027-01-09", "2027-01-09", {
    start_time: "14:00",
    end_time: "18:00",
    note_zh: "AHC077（来源：AtCoder）",
    note_en: "AHC077 (Source: AtCoder)",
  }),
  phase("2027-01-09", "2027-01-09", {
    start_time: "20:00",
    end_time: "21:40",
    note_zh: "ABC492（来源：AtCoder）",
    note_en: "ABC492 (Source: AtCoder)",
  }),
]);

const ctf = contest("ctf-calendar", [
  phase("2026-12-28", "2026-12-30", {
    start_time: "04:00",
    end_time: "04:00",
    note_zh: "pothloe CTF 2026",
    note_en: "pothloe CTF 2026",
  }),
  phase("2026-12-28", "2026-12-29", {
    start_time: "17:00",
    end_time: "17:00",
    note_zh: "AutoReply CTF 2026",
    note_en: "AutoReply CTF 2026",
  }),
  phase("2027-01-09", "2027-01-11", {
    start_time: "08:00",
    end_time: "08:00",
    note_zh: "UofTCTF 2027",
    note_en: "UofTCTF 2027",
  }),
  phase("2027-01-09", "2027-01-10", {
    start_time: "20:00",
    end_time: "20:00",
    note_zh: "Another CTF 2027",
    note_en: "Another CTF 2027",
  }),
], { category: "ctf" });

const label = (key: string) => key;

describe("calendar identity regressions", () => {
  it("gives the AtCoder 2026-12-26 and 2027-01-09 pairs four distinct stable UIDs", () => {
    const events = catalogIcsEvents([atcoder], "zh", label);
    const uids = events.map((event) => event.uid);
    assert.equal(new Set(uids).size, 4);
    // Each legacy collision group keeps one old UID so existing subscribers
    // retain a matching event, while the sibling gets a namespaced fallback.
    assert.equal(events.filter((event) => event.uid === "atcoder-2026-12-26-contest@contest-atlas").length, 1);
    assert.equal(events.filter((event) => event.uid === "atcoder-2027-01-09-contest@contest-atlas").length, 1);
    assert.equal(uids.filter((uid) => uid.startsWith("phase:atcoder:")).length, 2);
    assert.equal(events.filter((event) => event.start === "2027-01-09").length, 2);
    assert.equal(events.filter((event) => event.start === "2026-12-26").length, 2);
    // The two events on the same day keep their own times in UTC (CST = UTC+8).
    assert.match(buildIcs(events), /DTSTART:20270109T060000Z/);
    assert.match(buildIcs(events), /DTEND:20270109T100000Z/);
    assert.match(buildIcs(events), /DTSTART:20270109T120000Z/);
    assert.match(buildIcs(events), /DTEND:20270109T134000Z/);
  });

  it("gives the CTF 12/28 and 1/9 same-day groups four distinct UIDs and keeps cross-day clocks", () => {
    const events = catalogIcsEvents([ctf], "zh", label);
    assert.equal(new Set(events.map((event) => event.uid)).size, 4);
    assert.equal(events.filter((event) => event.uid === "ctf-calendar-2026-12-28-contest@contest-atlas").length, 1);
    assert.equal(events.filter((event) => event.uid === "ctf-calendar-2027-01-09-contest@contest-atlas").length, 1);
    assert.equal(events.filter((event) => event.start === "2026-12-28").length, 2);
    assert.equal(events.filter((event) => event.start === "2027-01-09").length, 2);
    const ics = buildIcs(events);
    // 2026-12-28 04:00 -> 2026-12-27T20:00Z (UTC date rollover); end 12-30 04:00.
    assert.match(ics, /DTSTART:20261227T200000Z/);
    assert.match(ics, /DTEND:20261229T200000Z/);
    // Same clock on both ends still makes a timed event when dates differ.
    assert.match(ics, /DTSTART:20270109T000000Z/);
    assert.match(ics, /DTEND:20270110T120000Z/);
  });

  it("preserves existing non-conflicting legacy UIDs", () => {
    const c = contest("lanqiao", [
      phase("2027-03-01", "2027-03-02", { phase: "registration" }),
      phase("2027-04-10", "2027-04-10", { phase: "final" }),
    ]);
    assert.deepEqual(contestIcsUids(c), [
      "lanqiao-2027-03-01-registration@contest-atlas",
      "lanqiao-2027-04-10-final@contest-atlas",
    ]);
  });

  it("reordering duplicate no-id phases keeps each phase's UID", () => {
    const reversed = contest("atcoder", [...atcoder.season].reverse());
    const before = new Map(
      contestIcsEvents(atcoder, "zh", label).map((event) => [event.description, event.uid]),
    );
    const after = new Map(
      contestIcsEvents(reversed, "zh", label).map((event) => [event.description, event.uid]),
    );
    assert.deepEqual([...after.entries()].sort(), [...before.entries()].sort());
    assert.equal(new Set(after.values()).size, 4);
  });

  it("does not use array position or the date as the only conflict discriminator", () => {
    const e = atcoder.season[2]!;
    const withId = contest("atcoder", atcoder.season.map((p) => (p === e ? { ...p, event_id: "ahc077" } : p)));
    const moved = contest("atcoder", withId.season.map((p) =>
      p.event_id === "ahc077" ? { ...p, start: "2027-02-01", end: "2027-02-01" } : p,
    ));
    const uidOf = (c: Contest) =>
      contestIcsEvents(c, "en", label).find((event) => event.description.includes("AHC077"))?.uid;
    assert.equal(uidOf(withId), "event:atcoder:ahc077@contest-atlas");
    assert.equal(uidOf(moved), uidOf(withId), "event_id survives rescheduling");
    // Another phase on the same date loses its event_id and still keeps a
    // content-derived UID distinct from its neighbour.
    const uids = contestIcsUids(contest("atcoder", [...withId.season].reverse()));
    assert.equal(new Set(uids).size, 4);
  });

  it("keeps identical UIDs across zh/en, filters, personal feed, saved list and single downloads", async () => {
    const catalog = [atcoder, ctf, contest("other", [phase("2027-01-09", "2027-01-09")])];
    const allZh = catalogIcsEvents(catalog, "zh", label);
    const allEn = catalogIcsEvents(catalog, "en", label);
    assert.deepEqual(allZh.map((e) => e.uid), allEn.map((e) => e.uid));

    const filtered = catalogIcsEvents(
      selectIcsContests(catalog, { category: "algorithm", year: "2027", month: "1" }, "2026-12-29"),
      "zh",
      label,
    );
    const allMap = new Map(allZh.map((e) => [e.uid, e]));
    assert.ok(filtered.length > 0);
    for (const event of filtered) assert.ok(allMap.has(event.uid), `${event.uid} must match the full feed`);

    const single = contestIcsEvents(atcoder, "zh", label);
    assert.deepEqual(
      single.map((e) => e.uid),
      allZh
        .filter((e) => e.uid.startsWith("atcoder-") || e.uid.startsWith("phase:atcoder:"))
        .map((e) => e.uid),
    );
    for (const phaseEntry of atcoder.season) {
      const one = contestPhaseIcsEvent(atcoder, phaseEntry, "en", label);
      assert.equal(allMap.has(one.uid), true);
    }

    const personal = await personalIcsFeedResponse({
      token: "atlas_ics_token",
      lang: "en",
      catalog,
      phaseLabel: label,
      lookup: async () => ({ userId: "u", favoriteSlugs: ["atcoder"] }),
    });
    const personalUids = parseEvents(personal.body).map((e) => e.uid);
    assert.deepEqual(personalUids, single.map((e) => e.uid));

    const saved = savedIcsEvents(["ctf-calendar"], catalog, "zh", label);
    assert.deepEqual(saved.map((e) => e.uid), ctf.season.length ? contestIcsEvents(ctf, "zh", label).map((e) => e.uid) : []);
    const exported = buildSavedExport(["ctf-calendar"], catalog, "zh");
    assert.equal(exported.contests[0]?.season[0]?.event_id, undefined);
  });

  it("filters multi-stage contests to the requested month without changing UIDs or timing", () => {
    const catalog = [atcoder, ctf];
    const all = catalogIcsEvents(catalog, "zh", label);
    const january = selectIcsEvents(catalog, { year: "2027", month: "1" }, "zh", label, "2026-12-29");
    const januaryFull = all.filter((event) => event.start.startsWith("2027-01-"));
    assert.equal(january.length, 4);
    assert.deepEqual(january, januaryFull);
    assert.equal(january.every((event) => event.start === "2027-01-09"), true);
    assert.ok(january.some((event) => event.uid === "atcoder-2027-01-09-contest@contest-atlas"));
    assert.ok(january.some((event) => event.uid === "ctf-calendar-2027-01-09-contest@contest-atlas"));
    assert.ok(january.some((event) => event.uid.startsWith("phase:atcoder:")));
    assert.ok(january.some((event) => event.uid.startsWith("phase:ctf-calendar:")));
    const januaryIcs = buildIcs(january);
    assert.match(januaryIcs, /DTSTART:20270109T000000Z/);
    assert.match(januaryIcs, /DTSTART:20270109T120000Z/);
    assert.match(januaryIcs, /DTEND:20270111T000000Z/);

    const december = selectIcsEvents(catalog, { year: "2026", month: "12" }, "zh", label, "2026-12-29");
    assert.deepEqual(
      december,
      all.filter((event) => event.start.startsWith("2026-12-")),
    );
    assert.equal(december.length, 4);
    const decemberIcs = buildIcs(december);
    assert.equal(decemberIcs.includes("DTSTART:20270109"), false);
  });

  it("passes event_id through saved JSON export", () => {
    const withEvent = contest("atcoder", [phase("2027-01-09", "2027-01-09", { event_id: "abc492" })]);
    const exported = buildSavedExport(["atcoder"], [withEvent], "zh");
    assert.equal(exported.contests[0]?.season[0]?.event_id, "abc492");
  });

  it("keeps duplicate ids unique even when ids already look suffixed", () => {
    const sample = phase("2027-01-09", "2027-01-09");
    const bad = contest(
      "atcoder",
      ["id", "id", "id-2", "id-3", "id-2"].map((id, index) => ({
        ...sample,
        event_id: id,
        note_zh: `测试${index}`,
        note_en: `test${index}`,
      })),
    );
    const ids = contestIcsUids(bad);
    assert.equal(ids.length, 5);
    assert.equal(new Set(ids).size, 5);
    assert.deepEqual([...ids].sort(), [
      "event:atcoder:id#2@contest-atlas",
      "event:atcoder:id-2#2@contest-atlas",
      "event:atcoder:id-2@contest-atlas",
      "event:atcoder:id-3@contest-atlas",
      "event:atcoder:id@contest-atlas",
    ]);
    // Order of the season must not change the assigned set.
    assert.deepEqual([...contestIcsUids({ ...bad, season: [...bad.season].reverse() })].sort(), [...ids].sort());
  });

  it("namespaces contest and event ids so cross-contest concatenation cannot collide", () => {
    const left = contest("left", [
      phase("2027-01-09", "2027-01-09", { event_id: "c", note_en: "left" }),
    ], { id: "a-b" });
    const right = contest("right", [
      phase("2027-01-09", "2027-01-09", { event_id: "b-c", note_en: "right" }),
    ], { id: "a" });
    const ids = [...contestIcsUids(left), ...contestIcsUids(right)];
    assert.deepEqual(ids, ["event:a-b:c@contest-atlas", "event:a:b-c@contest-atlas"]);
    // Colon inside a component is escaped, keeping the field boundary unique.
    const colonLeft = contest("left", [
      phase("2027-01-09", "2027-01-09", { event_id: "c:d" }),
    ], { id: "a:b" });
    assert.equal(contestIcsUids(colonLeft)[0], "event:a%3Ab:c%3Ad@contest-atlas");
  });

  it("sorts conflict winners by fixed UTF-16 code units, independent of host locale", () => {
    // `localeCompare` in zh-CN and en-US orders Chinese vs Latin differently;
    // the fixed UTF-16 order must always put ASCII "ABC" before "中方".
    const cjk = phase("2027-01-09", "2027-01-09", { note_zh: "中方", note_en: "中文" });
    const ascii = phase("2027-01-09", "2027-01-09", { note_zh: "ABC", note_en: "abc" });
    for (const season of [[cjk, ascii], [ascii, cjk]]) {
      const events = contestIcsEvents(contest("mix", season), "zh", label);
      const byNote = new Map(events.map((event) => [event.description, event.uid]));
      assert.equal(byNote.get("ABC"), "mix-2027-01-09-contest@contest-atlas");
      assert.match(byNote.get("中方") ?? "", /^phase:mix:contest:/);
    }
    // Canonically equivalent Unicode must not compare equal and fall back to
    // array position: U+0065 U+0301 sorts before U+00E9 by UTF-16 code units.
    const decomposed = phase("2027-01-09", "2027-01-09", { note_zh: "e\u0301", note_en: "decomposed" });
    const composed = phase("2027-01-09", "2027-01-09", { note_zh: "\u00e9", note_en: "composed" });
    for (const season of [[decomposed, composed], [composed, decomposed]]) {
      const events = contestIcsEvents(contest("uni", season), "zh", label);
      const byNote = new Map(events.map((event) => [event.description, event.uid]));
      assert.equal(byNote.get("e\u0301"), "uni-2027-01-09-contest@contest-atlas");
      assert.match(byNote.get("\u00e9") ?? "", /^phase:uni:contest:/);
    }
  });

  it("keeps a single legacy UID per conflict group across reordering", () => {
    for (const c of [atcoder, ctf]) {
      const base = contestIcsUids(c);
      const reversed = contestIcsUids({ ...c, season: [...c.season].reverse() });
      assert.deepEqual([...reversed].sort(), [...base].sort());
      const legacy = base.filter((id) => id.includes("-202") && id.endsWith("@contest-atlas") && !id.startsWith("phase:") && !id.startsWith("event:"));
      assert.equal(new Set(legacy).size, 2);
      assert.equal(base.filter((id) => id.startsWith("phase:")).length, 2);
    }
  });
});

describe("timezone and event timing", () => {
  it("exports valid same-day and cross-day phases as UTC date-times", () => {
    assert.deepEqual(icsTimingFor(phase("2027-01-09", "2027-01-09", { start_time: "20:00", end_time: "21:40" })), {
      kind: "timed",
      start: "20270109T120000Z",
      end: "20270109T134000Z",
    });
    assert.deepEqual(icsTimingFor(phase("2026-12-31", "2027-01-01", { start_time: "23:00", end_time: "01:00" })), {
      kind: "timed",
      start: "20261231T150000Z",
      end: "20261231T170000Z",
    });
  });

  it("keeps date-only phases all-day with an inclusive end and exclusive DTEND", () => {
    const timing = icsTimingFor(phase("2026-12-28", "2026-12-30"));
    assert.deepEqual(timing, { kind: "all-day", start: "2026-12-28", endExclusive: "2026-12-31" });
    const ics = buildIcs([{ uid: "u", start: "2026-12-28", end: "2026-12-30", title: "t", description: "", url: "" }]);
    assert.match(ics, /DTSTART;VALUE=DATE:20261228\r\n/);
    assert.match(ics, /DTEND;VALUE=DATE:20261231\r\n/);
  });

  it("exports one-sided times as zero-duration UTC instants and labels deadline vs start", () => {
    const deadline = phase("2026-12-30", "2026-12-30", {
      end_time: "12:59",
      note_zh: "报名截止 12:59",
      note_en: "Registration closes 12:59",
    });
    assert.deepEqual(icsTimingFor(deadline), {
      kind: "instant",
      start: "20261230T045900Z",
      side: "end",
    });
    const c = contest("deadline", [deadline]);
    for (const lang of ["zh", "en"] as const) {
      const built = buildIcs(contestIcsEvents(c, lang, label));
      const parsed = parseEvents(built);
      assert.equal(parsed.length, 1);
      assert.equal(parsed[0]!.start, "20261230T045900Z");
      assert.equal(built.includes("DTEND"), false);
      assert.equal(parsed[0]!.description, lang === "zh" ? deadline.note_zh : deadline.note_en);
      assert.match(parsed[0]!.title, lang === "zh" ? /截止/ : /Deadline/);
    }

    const starts = phase("2026-12-31", "2027-01-02", {
      start_time: "20:00",
      note_zh: "开始",
      note_en: "Starts",
    });
    assert.deepEqual(icsTimingFor(starts), {
      kind: "instant",
      start: "20261231T120000Z",
      side: "start",
    });
    const startIcs = buildIcs(contestIcsEvents(contest("starts", [starts]), "zh", label));
    assert.equal(startIcs.includes("DTEND"), false);
    assert.match(startIcs, /DTSTART:20261231T120000Z/);
    assert.match(startIcs, /开始/);

    // Multi-day end-only deadline uses the end date, not the start date.
    const multiDeadline = phase("2027-01-01", "2027-01-10", { end_time: "23:59" });
    assert.deepEqual(icsTimingFor(multiDeadline), {
      kind: "instant",
      start: "20270110T155900Z",
      side: "end",
    });
  });

  it("does not guess invalid or reversed times and still emits a valid inclusive all-day DTEND", () => {
    const cases: SeasonPhase[] = [
      phase("2027-01-09", "2027-01-09", { start_time: "25:00", end_time: "26:00" }),
      phase("2027-01-09", "2027-01-09", { start_time: "18:00", end_time: "09:00" }),
      phase("2027-01-09", "2027-01-09", { start_time: "9:00", end_time: "10:00" }),
      phase("2027-01-09", "2027-01-09", { start_time: "09:00", end_time: "bad" }),
    ];
    for (const p of cases) {
      const timing = icsTimingFor(p);
      assert.equal(timing?.kind, "all-day", JSON.stringify(p));
      assert.deepEqual(timing, { kind: "all-day", start: "2027-01-09", endExclusive: "2027-01-10" });
      const event: IcsEvent = {
        uid: "u",
        start: p.start,
        end: p.end,
        ...(p.start_time ? { startTime: p.start_time } : {}),
        ...(p.end_time ? { endTime: p.end_time } : {}),
        title: "t",
        description: "",
        url: "",
      };
      const lines = unfold(buildIcs([event]));
      const start = lines.find((line) => line.startsWith("DTSTART"))!;
      const end = lines.find((line) => line.startsWith("DTEND"))!;
      assert.equal(start, "DTSTART;VALUE=DATE:20270109");
      assert.equal(end, "DTEND;VALUE=DATE:20270110");
    }
  });

  it("emits a zero-duration instant for equal start/end times without an illegal DTEND", () => {
    const p = phase("2027-01-09", "2027-01-09", { start_time: "10:00", end_time: "10:00" });
    assert.deepEqual(icsTimingFor(p), {
      kind: "instant",
      start: "20270109T020000Z",
      side: "equal",
    });
    const built = buildIcs(contestIcsEvents(contest("equal", [p]), "en", label));
    assert.match(built, /DTSTART:20270109T020000Z/);
    assert.equal(built.includes("DTEND"), false);
  });

  it("clamps a reversed date range so DTEND is never before DTSTART", () => {
    const timing = icsTimingFor(phase("2027-01-10", "2027-01-09"));
    assert.deepEqual(timing, { kind: "all-day", start: "2027-01-10", endExclusive: "2027-01-11" });
    assert.equal(icsTimingFor(phase("not-a-date", "2027-01-09")), null);
    const ics = buildIcs([{ uid: "u", start: "not-a-date", end: "2027-01-09", title: "t", description: "", url: "" }]);
    assert.equal(ics.includes("BEGIN:VEVENT"), false);
  });

  it("matches the Google TEMPLATE link timing: all-day exclusive vs timed UTC", () => {
    const allDay = contest("g", [phase("2027-02-01", "2027-02-01")]);
    const allDayUrl = new URL(buildContestGoogleEventUrl({ contest: allDay, lang: "en", phaseLabel: label, today: "2027-01-01" })!);
    assert.equal(allDayUrl.searchParams.get("dates"), "20270201/20270202");
    const timed = contest("g", [phase("2027-01-09", "2027-01-09", { start_time: "20:00", end_time: "21:40" })]);
    const timedUrl = new URL(buildContestGoogleEventUrl({ contest: timed, lang: "en", phaseLabel: label, today: "2027-01-01" })!);
    assert.equal(timedUrl.searchParams.get("dates"), "20270109T120000Z/20270109T134000Z");
    const deadline = contest("g", [phase("2027-01-09", "2027-01-09", { end_time: "12:59" })]);
    const deadlineEn = new URL(buildContestGoogleEventUrl({ contest: deadline, lang: "en", phaseLabel: label, today: "2027-01-01" })!);
    assert.equal(deadlineEn.searchParams.get("text"), "g · contest · Deadline");
    assert.equal(deadlineEn.searchParams.get("dates"), "20270109T045900Z/20270109T045900Z");
    const deadlineZh = new URL(buildContestGoogleEventUrl({ contest: deadline, lang: "zh", phaseLabel: label, today: "2027-01-01" })!);
    assert.equal(deadlineZh.searchParams.get("text"), "g · contest · 截止");
    const starts = contest("g", [phase("2027-01-09", "2027-01-09", { start_time: "08:00" })]);
    const startsEn = new URL(buildContestGoogleEventUrl({ contest: starts, lang: "en", phaseLabel: label, today: "2027-01-01" })!);
    assert.equal(startsEn.searchParams.get("text"), "g · contest · Starts");
    assert.equal(startsEn.searchParams.get("dates"), "20270109T000000Z/20270109T000000Z");
  });
});

describe("RFC 5545 output", () => {
  it("escapes text values and folds long UTF-8 lines at 75 octets with CRLF", () => {
    const event: IcsEvent = {
      uid: "uid@contest-atlas",
      start: "2027-01-09",
      end: "2027-01-09",
      title: "算法, 赛; A\\B",
      description: "第一行\n第二行 " + "长文本".repeat(40),
      url: "https://example.com/a,b;c",
    };
    const ics = buildIcs([event]);
    assert.equal(ics.replaceAll("\r\n", "").includes("\n"), false);
    const lines = ics.split("\r\n");
    assert.equal(lines.every((line) => Buffer.byteLength(line, "utf8") <= 75), true);
    const parsed = parseEvents(ics)[0]!;
    assert.equal(parsed.title, "算法\\, 赛\\; A\\\\B");
    assert.match(parsed.description, /第一行\\n第二行/);
    assert.equal(parsed.url, "https://example.com/a\\,b\\;c");
  });

  it("escapes commas/semicolons/newlines in UID and never emits raw CR/LF inside a property", () => {
    const ics = buildIcs([{
      uid: "bad\r\nUID:injected@x",
      start: "2027-01-09",
      end: "2027-01-09",
      title: "t",
      description: "d",
      url: "u",
    }]);
    assert.equal(ics.includes("\r\nUID:injected"), false);
    const parsed = parseEvents(ics);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]!.uid.includes("\r"), false);
    assert.equal(parsed[0]!.uid.includes("\n"), false);
  });
});
