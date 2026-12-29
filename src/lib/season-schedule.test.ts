import assert from "node:assert/strict";
import { test } from "node:test";
import { overlapsMonth } from "./contest.ts";
import {
  normalizeSeason,
  parseSeasonInput,
  SeasonInputError,
  seasonFieldFromInput,
  splitInstant,
} from "./season-schedule.ts";

test("a date-only phase round-trips and does not grow a clock time", () => {
  const [phase] = parseSeasonInput([
    {
      year: 2026,
      phase: "registration",
      start: "2026-10-12",
      end: "2026-11-09",
      note_zh: "截止 14:00，误传 2026-12-01",
      note_en: "Deadline is in the sentence, not a field.",
    },
  ]);
  assert.equal(phase?.start, "2026-10-12");
  assert.equal(phase?.end, "2026-11-09");
  assert.equal(phase?.start_time, undefined);
  assert.equal(phase?.end_time, undefined);
  assert.match(phase?.note_zh ?? "", /2026-12-01/);
  assert.equal(overlapsMonth(phase!, 2026, 11), true);
  assert.equal(overlapsMonth(phase!, 2026, 12), false);
});

test("an Asia/Shanghai datetime keeps that calendar day and the clock", () => {
  const [phase] = parseSeasonInput([
    {
      year: 2026,
      phase: "registration",
      start: "2026-10-12",
      end: "2026-11-09T14:00:00+08:00",
      note_zh: "14:00 截止",
      note_en: "14:00 deadline",
    },
  ]);
  assert.equal(phase?.end, "2026-11-09");
  assert.equal(phase?.end_time, "14:00");
  assert.equal(phase?.start_time, undefined);
});

test("a UTC instant on the last evening of the month lands on the next Shanghai day", () => {
  // 16:00Z on Nov 30 is 00:00 Dec 1 in Asia/Shanghai. Treating the string as a
  // UTC calendar day would leave the phase in November and off the December grid.
  const [crossed] = parseSeasonInput([
    {
      phase: "contest",
      start: "2026-11-30T16:00:00Z",
      end: "2026-11-30T16:00:00Z",
      note_zh: "",
      note_en: "",
    },
  ]);
  assert.equal(crossed?.start, "2026-12-01");
  assert.equal(crossed?.end, "2026-12-01");
  assert.equal(crossed?.start_time, "00:00");
  assert.equal(crossed?.year, 2026);
  assert.equal(overlapsMonth(crossed!, 2026, 11), false);
  assert.equal(overlapsMonth(crossed!, 2026, 12), true);

  // One minute earlier is still Nov 30 in Shanghai.
  const [same] = parseSeasonInput([
    {
      phase: "contest",
      start: "2026-11-30T15:59:00Z",
      end: "2026-11-30T15:59:00Z",
      note_zh: "",
      note_en: "",
    },
  ]);
  assert.equal(same?.start, "2026-11-30");
  assert.equal(same?.start_time, "23:59");
  assert.equal(overlapsMonth(same!, 2026, 11), true);
  assert.equal(overlapsMonth(same!, 2026, 12), false);
});

test("an offset-less datetime is Shanghai wall time, not the host zone", () => {
  const split = splitInstant("2026-11-28T08:30:00");
  assert.deepEqual(split, { date: "2026-11-28", time: "08:30" });
  const [phase] = parseSeasonInput([
    {
      phase: "contest",
      start: "2026-11-28T08:30:00",
      end: "2026-11-28 13:00",
      note_zh: "4.5 小时",
      note_en: "4.5 hours",
    },
  ]);
  assert.equal(phase?.start_time, "08:30");
  assert.equal(phase?.end_time, "13:00");
  assert.equal(phase?.start, "2026-11-28");
});

test("a note that merely contains a date is not a phase", () => {
  assert.deepEqual(
    normalizeSeason([
      { note_zh: "申诉安排见 2026-11-08", note_en: "Appeal on 2026-11-08" },
    ]),
    [],
  );
  assert.throws(
    () => parseSeasonInput([{ note_zh: "2026-11-08", note_en: "2026-11-08", phase: "contest" }]),
    (err: unknown) => err instanceof SeasonInputError && err.index === 0,
  );
});

test("a bad phase rejects the whole write instead of keeping a prefix", () => {
  assert.throws(
    () =>
      parseSeasonInput([
        {
          phase: "contest",
          start: "2026-11-08",
          end: "2026-11-08",
          note_zh: "",
          note_en: "",
        },
        { phase: "contest", start: "not-a-date", end: "2026-11-09", note_zh: "", note_en: "" },
      ]),
    (err: unknown) => err instanceof SeasonInputError && err.index === 1,
  );
});

test("explicit clock fields win over a datetime, and old key names still parse", () => {
  const [phase] = parseSeasonInput([
    {
      phase: "registration",
      start_date: "2026-10-12T00:00:00+08:00",
      deadline: "2026-11-09T18:00:00+08:00",
      end_time: "14:00",
      noteZh: "以显式时刻为准",
      noteEn: "explicit clock wins",
    },
  ]);
  assert.equal(phase?.start, "2026-10-12");
  assert.equal(phase?.end, "2026-11-09");
  assert.equal(phase?.end_time, "14:00");
  assert.equal(phase?.note_zh, "以显式时刻为准");
});

test("timeline is an alias only when season is omitted", () => {
  const timeline = [{ phase: "contest", start: "2026-11-08", end: "2026-11-08" }];
  const season = [{ phase: "contest", start: "2026-11-28", end: "2026-11-28" }];
  assert.deepEqual(seasonFieldFromInput({ timeline }, true), { present: true, value: timeline });
  assert.deepEqual(seasonFieldFromInput({ season, timeline }, true), { present: true, value: season });
  assert.deepEqual(seasonFieldFromInput({ season: null, timeline }, true), { present: false });
  assert.deepEqual(seasonFieldFromInput({}, true), { present: false });
  assert.deepEqual(seasonFieldFromInput({}, false), { present: true, value: [] });
});

test("normalize keeps an unparseable day visible and drops a phase with no day", () => {
  const phases = normalizeSeason([
    { phase: "contest", start: "approx", end: "later", note_zh: "未定", note_en: "unfixed" },
    { phase: "contest", note_zh: "只有一句话 2026-12-01", note_en: "words only" },
  ]);
  assert.equal(phases.length, 1);
  assert.equal(phases[0]?.start, "approx");
  assert.equal(phases[0]?.note_zh, "未定");
});

test("event_id round-trips through strict and lenient season reads", () => {
  const [strict] = parseSeasonInput([
    {
      phase: "contest",
      start: "2027-01-09",
      end: "2027-01-09",
      start_time: "14:00",
      end_time: "18:00",
      event_id: "  ahc077  ",
      note_zh: "",
      note_en: "",
    },
  ]);
  assert.equal(strict?.event_id, "ahc077");
  const [alias] = parseSeasonInput([
    { phase: "contest", start: "2027-01-09", end: "2027-01-09", eventId: "abc492" },
  ]);
  assert.equal(alias?.event_id, "abc492");
  const [lenient] = normalizeSeason([
    { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "ctftime-123" },
  ]);
  assert.equal(lenient?.event_id, "ctftime-123");
  const [dropped] = normalizeSeason([
    { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "bad\nid" },
  ]);
  assert.equal(dropped?.event_id, undefined);
  assert.throws(
    () =>
      parseSeasonInput([
        { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "x".repeat(201) },
      ]),
    /event_id/,
  );
  assert.throws(
    () =>
      parseSeasonInput([
        { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "bad\rid" },
      ]),
    /event_id/,
  );
  // Lone surrogates are not valid Unicode and must be rejected, while a real
  // astral character (a surrogate pair) is a printable id.
  const [astral] = parseSeasonInput([
    { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "赛-😀" },
  ]);
  assert.equal(astral?.event_id, "赛-😀");
  assert.throws(
    () =>
      parseSeasonInput([
        { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "bad\ud800id" },
      ]),
    /event_id/,
  );
  assert.throws(
    () =>
      parseSeasonInput([
        { phase: "contest", start: "2027-01-09", end: "2027-01-09", event_id: "bad\u0085id" },
      ]),
    /event_id/,
  );
});
