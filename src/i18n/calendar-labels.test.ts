import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatDay } from "../lib/contest.ts";
import { dictionary } from "./dictionary.ts";

const calendarRoute = readFileSync(new URL("../routes/calendar.tsx", import.meta.url), "utf8");
const monthCalendar = readFileSync(new URL("../components/month-calendar.tsx", import.meta.url), "utf8");

test("year controls use localized accessible names instead of sign glyphs", () => {
  assert.match(calendarRoute, /aria-label=\{t\.calendarPrevYear\}/);
  assert.match(calendarRoute, /aria-label=\{t\.calendarNextYear\}/);
  assert.doesNotMatch(calendarRoute, /aria-label="-"/);
  assert.doesNotMatch(calendarRoute, /aria-label="\+"/);
  assert.equal(dictionary.en.calendarPrevYear, "Previous year");
  assert.equal(dictionary.en.calendarNextYear, "Next year");
  assert.equal(dictionary.zh.calendarPrevYear, "上一年");
  assert.equal(dictionary.zh.calendarNextYear, "下一年");
});

test("month buttons expose the active month with aria-pressed", () => {
  assert.match(calendarRoute, /aria-pressed=\{active\}/);
});

test("day buttons announce a locale-appropriate full date and event count", () => {
  assert.match(monthCalendar, /formatDay\(cell\.iso, lang\)/);
  assert.match(monthCalendar, /calendarDayEventsOne/);
  assert.match(monthCalendar, /calendarDayEventsMany/);
  assert.match(monthCalendar, /aria-label=\{`\$\{formatDay\(cell\.iso, lang\)\} · \$\{eventCountLabel\}`\}/);
  assert.doesNotMatch(monthCalendar, /`\$\{month\}\/\$\{cell\.day\} · \$\{named\.length\}`/);
  assert.equal(formatDay("2026-12-25", "en"), "Dec 25, 2026");
  assert.equal(formatDay("2026-12-25", "zh"), "2026年12月25日");
  assert.equal(dictionary.en.calendarDayEventsOne, "1 event");
  assert.equal(dictionary.en.calendarDayEventsMany, "{n} events");
  assert.equal(dictionary.zh.calendarDayEventsOne, "1 场赛事");
  assert.equal(dictionary.zh.calendarDayEventsMany, "{n} 场赛事");
});
