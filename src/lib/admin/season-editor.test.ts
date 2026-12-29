import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isIsoDate,
  isSafeHref,
  isValidEventId,
  LinkRowError,
  linkToRows,
  rowsToLinks,
  rowsToSeason,
  seasonToRows,
  SeasonRowError,
  type LinkRow,
  type SeasonRow,
} from "./season-editor.ts";

const phase = (over: Partial<SeasonRow> = {}): SeasonRow => ({
  year: "2026",
  phase: "contest",
  start: "2026-10-04",
  end: "2026-10-05",
  startTime: "",
  endTime: "",
  noteZh: "",
  noteEn: "",
  ...over,
});

test("isIsoDate accepts real dates and rejects rollover bait", () => {
  assert.equal(isIsoDate("2026-10-04"), true);
  assert.equal(isIsoDate("2024-02-29"), true, "leap year");
  // `new Date("2026-02-30")` silently becomes March 2, so the shape alone is
  // not enough — these have to fail.
  assert.equal(isIsoDate("2026-02-30"), false);
  assert.equal(isIsoDate("2025-02-29"), false, "not a leap year");
  assert.equal(isIsoDate("2026-13-01"), false);
  assert.equal(isIsoDate("2026-00-10"), false);
  assert.equal(isIsoDate("2026-10-00"), false);
  assert.equal(isIsoDate("2026-1-4"), false, "unpadded");
  assert.equal(isIsoDate("26-10-04"), false);
  assert.equal(isIsoDate("2026/10/04"), false);
  assert.equal(isIsoDate(""), false);
  assert.equal(isIsoDate("2026-10-04T00:00:00Z"), false, "a timestamp is not a date field");
});

test("a valid season round-trips through the form rows", () => {
  const stored = [
    { year: 2026, phase: "prelim" as const, start: "2026-03-01", end: "2026-03-02", note_zh: "省选", note_en: "Provincial" },
    { year: 2026, phase: "final" as const, start: "2026-07-20", end: "2026-07-22", note_zh: "", note_en: "" },
  ];
  const back = rowsToSeason(seasonToRows(stored));
  assert.deepEqual(back, stored);
});

test("stored phases are shown in calendar order", () => {
  const stored = [
    { year: 2026, phase: "final" as const, start: "2026-07-20", end: "2026-07-22", note_zh: "", note_en: "" },
    { year: 2026, phase: "prelim" as const, start: "2026-03-01", end: "2026-03-02", note_zh: "", note_en: "" },
  ];
  assert.deepEqual(
    seasonToRows(stored).map((r) => r.start),
    ["2026-03-01", "2026-07-20"],
  );
});

test("saved phases are stored in calendar order", () => {
  // Same rule on the way out, so the JSON in the database is stable no matter
  // what order the operator dragged the rows into.
  const rows = [phase({ start: "2026-07-20", end: "2026-07-22" }), phase({ start: "2026-03-01", end: "2026-03-02" })];
  assert.deepEqual(
    rowsToSeason(rows).map((p) => p.start),
    ["2026-03-01", "2026-07-20"],
  );
  // A tie on start is broken by year, so two phases on one day stay in order.
  assert.deepEqual(
    rowsToSeason([phase({ start: "2026-05-01", year: "2026" }), phase({ start: "2026-05-01", year: "2025" })])
      .map((p) => p.year),
    [2025, 2026],
  );
});

test("a blank row is skipped rather than failing the save", () => {
  const rows = [
    phase(),
    { year: "", phase: "", start: "", end: "", startTime: "", endTime: "", noteZh: "", noteEn: "" },
  ];
  assert.equal(rowsToSeason(rows).length, 1);
  assert.deepEqual(rowsToSeason([]), []);
  assert.deepEqual(seasonToRows(undefined), []);
  assert.deepEqual(linkToRows(undefined), []);
});

test("every invalid field names its row, so the error is actionable", () => {
  const cases: Array<[SeasonRow, string]> = [
    [phase({ year: "20x6" }), "年份"],
    [phase({ year: "1800" }), "年份"],
    [phase({ year: "3000" }), "年份"],
    [phase({ year: "" }), "年份"],
    [phase({ phase: "nope" }), "阶段"],
    [phase({ start: "2026-10-4" }), "开始日期"],
    [phase({ start: "2026-02-30" }), "开始日期"],
    [phase({ end: "not-a-date" }), "结束日期"],
    // End before start is the mistake that renders an invisible phase on the
    // public calendar, so it gets its own message rather than a generic one.
    [phase({ start: "2026-10-05", end: "2026-10-04" }), "结束日期"],
  ];
  for (const [row, field] of cases) {
    assert.throws(
      () => rowsToSeason([row]),
      (err: unknown) => {
        assert.ok(err instanceof SeasonRowError, String(err));
        assert.equal(err.field, field, `${field} for ${JSON.stringify(row)}`);
        assert.equal(err.index, 0);
        // The message is shown to a person, so it must say which row.
        assert.ok(err.message.includes("第 1 行"), err.message);
        return true;
      },
      JSON.stringify(row),
    );
  }
});

test("the reported row index points at the offending phase, not the first", () => {
  assert.throws(
    () => rowsToSeason([phase(), phase(), phase({ end: "2026-01-01" })]),
    (err: unknown) => {
      assert.ok(err instanceof SeasonRowError);
      assert.equal(err.index, 2);
      assert.ok(err.message.includes("第 3 行"), err.message);
      return true;
    },
  );
});

test("notes are trimmed and clipped", () => {
  const [out] = rowsToSeason([phase({ noteZh: `  ${"x".repeat(2500)}  `, noteEn: "  hi  " })]);
  assert.equal(out.note_zh.length, 2000);
  assert.equal(out.note_zh.trim(), "x".repeat(2000));
  assert.equal(out.note_en, "hi");
});

test("clock times round-trip and an empty box does not become midnight", () => {
  const [out] = rowsToSeason([phase({ startTime: "08:30", endTime: "13:00" })]);
  assert.equal(out.start_time, "08:30");
  assert.equal(out.end_time, "13:00");
  const [plain] = rowsToSeason([phase({ noteZh: "截止 14:00，误写 2026-12-01" })]);
  assert.equal(plain.start_time, undefined);
  assert.equal(plain.end_time, undefined);
  assert.equal(plain.start, "2026-10-04");
  assert.equal(plain.end, "2026-10-05");
  assert.throws(() => rowsToSeason([phase({ startTime: "24:00" })]), /开始时刻/);
});

test("isSafeHref admits http(s) and refuses everything else", () => {
  assert.equal(isSafeHref("https://example.com/apply"), true);
  assert.equal(isSafeHref("http://example.com"), true);
  // A contest detail page renders these as anchors, so a `javascript:` href
  // editable from the console is stored XSS.
  assert.equal(isSafeHref("javascript:alert(1)"), false);
  assert.equal(isSafeHref("JaVaScRiPt:alert(1)"), false);
  assert.equal(isSafeHref("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isSafeHref("vbscript:msgbox(1)"), false);
  assert.equal(isSafeHref("//example.com"), false, "protocol-relative has no scheme to trust");
  assert.equal(isSafeHref("/relative"), false);
  assert.equal(isSafeHref("example.com"), false);
  assert.equal(isSafeHref("https://"), false, "not a parseable URL");
  assert.equal(isSafeHref(""), false);
  assert.equal(isSafeHref("   "), false);
});

test("links round-trip and a bad scheme is rejected with its row", () => {
  const stored = [
    { label_zh: "报名", label_en: "Apply", href: "https://example.com/apply" },
    { label_zh: "", label_en: "Rules", href: "http://example.com/rules" },
  ];
  assert.deepEqual(rowsToLinks(linkToRows(stored)), stored);

  assert.throws(
    () => rowsToLinks([{ labelZh: "x", labelEn: "x", href: "javascript:alert(1)" }]),
    (err: unknown) => {
      assert.ok(err instanceof LinkRowError, String(err));
      assert.equal(err.index, 0);
      assert.equal(err.field, "链接");
      assert.ok(err.message.includes("http://"), err.message);
      return true;
    },
  );
});

test("a partially filled link row is rejected, not silently dropped", () => {
  // The operator typed a label and forgot the URL. Skipping it would lose the
  // intent without telling them; failing names the row.
  const partial: LinkRow[] = [{ labelZh: "报名", labelEn: "", href: "" }];
  assert.throws(() => rowsToLinks(partial), /第 1 行/);
  // …while a row with nothing in it is just an abandoned draft.
  assert.deepEqual(rowsToLinks([{ labelZh: "", labelEn: "", href: "" }]), []);
});

test("link labels and hrefs are clipped to their column limits", () => {
  const [out] = rowsToLinks([
    { labelZh: "x".repeat(300), labelEn: "y".repeat(300), href: `https://e.com/${"z".repeat(900)}` },
  ]);
  assert.equal(out.label_zh.length, 120);
  assert.equal(out.label_en.length, 120);
  assert.equal(out.href.length, 500);
  assert.ok(out.href.startsWith("https://e.com/"));
});

test("eventId is preserved through the editor and validated", () => {
  const stored = [
    {
      year: 2027,
      phase: "contest" as const,
      start: "2027-01-09",
      end: "2027-01-09",
      start_time: "14:00",
      end_time: "18:00",
      event_id: "ahc077",
      note_zh: "",
      note_en: "",
    },
  ];
  const rows = seasonToRows(stored);
  assert.equal(rows[0]?.eventId, "ahc077");
  assert.deepEqual(rowsToSeason(rows), stored);
  assert.throws(() => rowsToSeason([phase({ eventId: "bad\nid" })]), /来源编号/);
  assert.throws(() => rowsToSeason([phase({ eventId: "x".repeat(201) })]), /来源编号/);
  assert.throws(() => rowsToSeason([phase({ eventId: "bad\ud800id" })]), /来源编号/);
  assert.throws(() => rowsToSeason([phase({ eventId: "bad\u0085id" })]), /来源编号/);
  assert.equal(isValidEventId("athlete-😀"), true);
  assert.equal(isValidEventId("bad\udc00id"), false);
  // A row with only an event id is not silently discarded as a blank draft.
  assert.throws(() => rowsToSeason([{ year: "", phase: "", start: "", end: "", startTime: "", endTime: "", eventId: "id", noteZh: "", noteEn: "" }]), /年份/);
});
