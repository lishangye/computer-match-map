import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contest, SeasonPhase } from "@/data/types";
import { contests } from "../data/contests.ts";
import { daysInMonth, eventsOnDay, isoOf, monthEvents, monthMatrix, uniqueContests } from "./month-grid.ts";

function phase(start: string, end: string): SeasonPhase {
  return {
    year: Number(start.slice(0, 4)),
    phase: "contest",
    start,
    end,
    note_zh: "",
    note_en: "",
  };
}

function contest(id: string, phases: SeasonPhase[], extra: Partial<Contest> = {}): Contest {
  return {
    id,
    slug: id,
    name_zh: id,
    name_en: id,
    short_zh: id,
    short_en: id,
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
    official_url: "",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: phases,
    periodic: false,
    featured: false,
    popularity: 50,
    tags: [],
    ...extra,
  };
}

test("daysInMonth handles leap years", () => {
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2026, 1), 31);
  assert.equal(daysInMonth(2026, 4), 30);
});

test("monthMatrix is Monday-first and starts on the right weekday", () => {
  // 2026-10-01 is a Thursday -> three padding days (Mon 28, Tue 29, Wed 30 Sep).
  const weeks = monthMatrix(2026, 10);
  const first = weeks[0]!;
  assert.equal(first.length, 7);
  assert.deepEqual(
    first.slice(0, 4).map((c) => c.iso),
    ["2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01"],
  );
  assert.equal(first[0]!.inMonth, false);
  assert.equal(first[3]!.inMonth, true);
  // Weekdays must be consecutive Mondays within a row.
  for (const week of weeks) {
    for (let i = 1; i < 7; i += 1) {
      const prev = new Date(`${week[i - 1]!.iso}T00:00:00Z`).getTime();
      const cur = new Date(`${week[i]!.iso}T00:00:00Z`).getTime();
      assert.equal(cur - prev, 86_400_000);
    }
  }
});

test("monthMatrix covers every in-month day exactly once and pads to whole weeks", () => {
  for (const [year, month] of [
    [2026, 1],
    [2026, 2],
    [2028, 2],
    [2026, 9],
    [2026, 10],
    [2026, 12],
  ] as const) {
    const weeks = monthMatrix(year, month);
    const cells = weeks.flat();
    assert.equal(cells.length % 7, 0, `${year}-${month} not a whole number of weeks`);
    for (const week of weeks) assert.equal(week.length, 7);

    const inMonth = cells.filter((c) => c.inMonth);
    assert.equal(inMonth.length, daysInMonth(year, month), `${year}-${month} day count`);
    assert.equal(new Set(inMonth.map((c) => c.iso)).size, inMonth.length, `${year}-${month} dupes`);
    assert.equal(inMonth[0]!.iso, isoOf(year, month, 1));
    assert.equal(inMonth[inMonth.length - 1]!.iso, isoOf(year, month, daysInMonth(year, month)));
  }
});

test("a month starting on Monday needs only five weeks", () => {
  // 2026-06-01 is a Monday, June has 30 days -> exactly 5 weeks.
  assert.equal(monthMatrix(2026, 6).length, 5);
});

test("eventsOnDay classifies start, end and span, and treats a single day as a start", () => {
  const c = contest("a", [phase("2026-10-05", "2026-10-20"), phase("2026-10-12", "2026-10-12")]);

  assert.deepEqual(
    eventsOnDay([c], "2026-10-05").map((e) => [e.phase.start, e.kind]),
    [["2026-10-05", "start"]],
  );
  assert.deepEqual(
    eventsOnDay([c], "2026-10-12").map((e) => [e.phase.start, e.kind]),
    [
      ["2026-10-05", "span"],
      ["2026-10-12", "start"],
    ],
  );
  assert.deepEqual(
    eventsOnDay([c], "2026-10-20").map((e) => [e.phase.start, e.kind]),
    [["2026-10-05", "end"]],
  );
  assert.deepEqual(eventsOnDay([c], "2026-10-21"), []);
  assert.deepEqual(eventsOnDay([c], "2026-10-04"), []);
});

test("eventsOnDay orders by phase start, then by popularity", () => {
  const list = [
    contest("late", [phase("2026-10-20", "2026-10-22")], { popularity: 99 }),
    contest("early", [phase("2026-10-05", "2026-10-25")], { popularity: 10 }),
    contest("tie-popular", [phase("2026-10-05", "2026-10-25")], { popularity: 90 }),
  ];
  // "late" is the most popular contest but its phase starts last, so phase
  // start wins; the two 10-05 phases then break the tie on popularity.
  assert.deepEqual(
    eventsOnDay(list, "2026-10-21").map((e) => e.contest.id),
    ["tie-popular", "early", "late"],
  );
});

test("monthEvents fills only days of that month and leaves quiet days absent", () => {
  const list = [contest("a", [phase("2026-09-28", "2026-10-03"), phase("2026-11-01", "2026-11-02")])];
  const map = monthEvents(list, 2026, 10);

  assert.deepEqual([...map.keys()].sort(), ["2026-10-01", "2026-10-02", "2026-10-03"]);
  // The September and November phases must not bleed into October.
  assert.equal(map.has("2026-09-28"), false);
  assert.equal(map.has("2026-11-01"), false);
});

test("uniqueContests keeps one entry per contest, earliest phase first", () => {
  const c = contest("dual", [
    phase("2026-10-01", "2026-10-31"), // registration still open
    phase("2026-10-10", "2026-10-12"), // the actual contest week
  ]);
  const events = eventsOnDay([c], "2026-10-10");
  // Both phases cover the day, but the cell should name the contest once.
  assert.equal(events.length, 2);
  const named = uniqueContests(events);
  assert.equal(named.length, 1);
  assert.equal(named[0]!.contest.id, "dual");
  // eventsOnDay sorts by phase start, so the earliest phase is the one kept.
  assert.equal(named[0]!.phase.start, "2026-10-01");
});

test("uniqueContests preserves the display order and passes through empty input", () => {
  assert.deepEqual(uniqueContests([]), []);
  const list = [contest("a", [phase("2026-10-05", "2026-10-09")]), contest("b", [phase("2026-10-06", "2026-10-07")])];
  assert.deepEqual(
    uniqueContests(eventsOnDay(list, "2026-10-07")).map((e) => e.contest.id),
    ["a", "b"],
  );
});

test("eventsOnDay ignores a periodic platform even when a season was attached", () => {
  const standing = contest("codeforces", [phase("2026-11-08", "2026-11-08")], { periodic: true });
  const annual = contest("noip", [phase("2026-11-08", "2026-11-08")]);
  assert.deepEqual(
    eventsOnDay([standing, annual], "2026-11-08").map((event) => event.contest.id),
    ["noip"],
  );
});

test("every real contest season phase lands on a day in the built grid", () => {
  // Guards the day math against the actual catalog: no phase may fall outside
  // the month that claims it.
  for (const c of contests as Contest[]) {
    for (const p of c.season) {
      const [y, m] = p.start.split("-").map(Number);
      const map = monthEvents([c], y!, m!);
      assert.ok(map.has(p.start), `${c.slug} ${p.start} missing from its own start month`);
      if (p.end.startsWith(p.start.slice(0, 7))) {
        assert.ok(map.has(p.end), `${c.slug} ${p.end} missing from its own end month`);
      }
    }
  }
});
