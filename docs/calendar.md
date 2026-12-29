# Calendar feeds and stable event identity / 日历订阅与稳定事件身份

## Entry points / 入口

Every calendar surface uses the same `contestIcsEvents` → `buildIcs` pipeline:

- Public `/api/ics` (all contests, category/year/month/contest filters)
- Personal `/api/ics?token=...` subscriptions
- Single-contest `.ics` links and the single-phase download on `/contest/:slug`
- Saved-list `.ics` export on `/saved` (local or signed in)
- Single-contest Google Calendar "add event" links use the same timing rules

中英标题不同，但 UID 不包含语言、标题或筛选条件，因此同一赛段在中文/英文、全站/分类/月份/单场/个人订阅与本地收藏导出中的 UID 完全一致。

## Persistent id: `season[].event_id`

A phase may carry an optional persistent upstream contest/phase id:

```json
{
  "year": 2027,
  "phase": "contest",
  "start": "2027-01-09",
  "end": "2027-01-09",
  "start_time": "14:00",
  "end_time": "18:00",
  "event_id": "ahc077",
  "note_zh": "AHC077",
  "note_en": "AHC077"
}
```

`event_id` is trimmed and must be 1–200 single-line printable characters (no control characters). It is accepted as `event_id` (preferred) or `eventId` on write, and always stored/emitted as `event_id`. It passes through:

- Admin season editor (`SeasonRow.eventId`) and strict/lenient season validation
- Agent API / database payload (`season` is stored as JSON, no schema change)
- `scripts/sync-contests.mjs` validation and canonical export
- Saved-list JSON export (optional fields `start_time`, `end_time`, `event_id`)

New collection candidates are expected to provide `event_id`. It is the upstream event/contest identifier (for example `ahc077` or `abc492`) and should not be changed when the date moves.

## UID policy / UID 规则

1. **With `event_id`**: `<contest.id>-<encodeURIComponent(event_id)>@contest-atlas`.
   This survives rescheduling, phase reordering, note edits and UI language changes.
2. **Without `event_id`, unique legacy shape**: `<slug>-<start>-<phase>@contest-atlas`.
   This is byte-identical to the old UID, so existing non-conflicting subscribers keep their events.
3. **Same-day, same-phase collisions without `event_id`** (for example two AtCoder contests on one day in the same periodic contest): UID is derived from stable descriptive content (`phase`, `note_zh`, `note_en`), not the array index and not the mutable date, giving
   `<slug>-<phase>-<stableHash>@contest-atlas` (with a deterministic ordinal only for truly identical records).
   Reordering the season keeps each record's UID, and a group that moves together keeps its UIDs.
4. **Duplicate `event_id` or hash collision** (bad data): deterministically suffixed `-2`, `-3`, … so a feed never emits duplicate UIDs.

### Historical compatibility & limits / 历史兼容与限制

- Existing non-colliding events keep the exact old `slug-date-phase@contest-atlas` UID.
- Events that used to collide (the old feed collapsed 132 events into 128 UIDs) necessarily change to new disambiguated UIDs once; subscribers may see the previously merged event replaced by two distinct events.
- If an old record later gains an `event_id`, its UID changes once from the legacy/content-derived id to the `event_id` id. This is a one-time replacement, after which it is stable across reschedules.
- Without any persistent id, a legacy event's UID still follows its date (compatibility requirement); for collision groups the fallback content fingerprint is independent of date, but editing the descriptive notes changes that fallback id. Truly identical duplicate rows have no distinguishable identity and fall back to a deterministic ordinal.
- Truly invalid calendar dates (unparseable `start`) are omitted from `.ics` instead of emitting invalid lines.

## Time and export policy / 时间与导出策略

- All wall-clock times are `HH:mm` in **Asia/Shanghai (UTC+8)**; dates are Asia/Shanghai calendar days.
- A phase with **both** valid `start_time` and `end_time` whose full end instant is strictly after its full start instant is exported as a timed event in **UTC** (`DTSTART:YYYYMMDDTHHMMSSZ`, `DTEND:...Z`). Cross-day phases with equal clock times (e.g. 04:00 to 04:00 on later dates) work, and UTC conversion may land on the previous/next UTC day.
- Otherwise the event stays **all-day**: `DTSTART;VALUE=DATE:YYYYMMDD`, `DTEND;VALUE=DATE:<end+1>`. `end` is inclusive, so the exclusive `DTEND` preserves the last day.
- Single-sided times (only `start_time` or only `end_time`), malformed times, equal instants on the same date and reversed same-day times are **never guessed** (no invented 00:00/23:59) and fall back to the all-day range.
- A reversed date range is clamped to the start day so `DTEND` is always later than `DTSTART`.
- Text values escape `\\`, `,`, `;` and newlines per RFC 5545; output uses CRLF and folds lines at 75 UTF-8 octets without splitting a code point.

## Verification / 验证

Run `npm run typecheck && npm test && npm run lint && npm run build` plus the Node-server build and E2E suite described in `docs/testing.md`. Unit regression coverage lives in `src/lib/calendar-ics.test.ts` (AtCoder 2026-12-26 / 2027-01-09, CTF 12/28 and 1/9, legacy compatibility, reorder/reschedule/language/filter/personal/saved/single entries, timing edge cases, RFC 5545 output).
