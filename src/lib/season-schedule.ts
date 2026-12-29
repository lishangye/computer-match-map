/**
 * Structured season writes.
 *
 * The public timeline and the year calendar both read `season` — an array of
 * phases with real calendar days. They do not read:
 *
 * - contest-level `note_zh` / `note_en` (operator notes, admin-only)
 * - per-user `contest_notes`
 * - the free-text `note_zh` / `note_en` on a phase
 * - source-link labels
 *
 * A sentence that happens to contain "2026-12-01" is not a date. Clock times
 * belong in `start_time` / `end_time`, or in an ISO datetime on `start` / `end`,
 * which is reduced to the Asia/Shanghai calendar day so a 16:00Z instant on the
 * last evening of a month does not fall into the wrong month.
 *
 * `timeline` is accepted as an alias of `season` on write, for clients that
 * named the field after the page section. It is not a second stored schedule.
 */
import type { PhaseKey, SeasonPhase } from "../data/types.ts";
import { isIsoDate, isPhaseKey, isValidEventId } from "./admin/season-editor.ts";

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** `HH:mm` on a 00:00–23:59 clock. `24:00` is rejected; the note can say it. */
export function isClock(value: string): boolean {
  return CLOCK.test(value);
}

export class SeasonInputError extends Error {
  readonly index: number;
  constructor(index: number, message: string) {
    super(`Invalid season: row ${index + 1}: ${message}`);
    this.name = "SeasonInputError";
    this.index = index;
  }
}

type Split = { date: string; time?: string };

/**
 * A structured day or instant. Offset-less datetimes are Asia/Shanghai wall
 * time, never the host zone. Free text returns null.
 */
export function splitInstant(value: string): Split | null {
  const trimmed = value.trim();
  if (isIsoDate(trimmed)) return { date: trimmed };
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(
      trimmed,
    );
  if (!match) return null;
  const [, day, hm, seconds, offset] = match;
  if (!day || !hm || !isIsoDate(day) || !isClock(hm)) return null;
  const iso = toIso(day, hm, seconds, offset);
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(parsed);
  if (!isIsoDate(date) || !isClock(time)) return null;
  return { date, time };
}

function toIso(day: string, hm: string, seconds: string | undefined, offset: string | undefined): string {
  const sec = seconds ?? "00";
  if (!offset) return `${day}T${hm}:${sec}+08:00`;
  if (offset === "Z") return `${day}T${hm}:${sec}Z`;
  const match = /^([+-]\d{2})(?::?(\d{2}))?$/.exec(offset);
  if (!match) return `${day}T${hm}:${sec}+08:00`;
  return `${day}T${hm}:${sec}${match[1]}:${match[2] ?? "00"}`;
}

function firstString(raw: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function readNote(raw: Record<string, unknown>, keys: string[], strict: boolean): string {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== "string") continue;
    return strict ? clip(value, 2000) : value;
  }
  return "";
}

function readYear(value: unknown, start: string, index: number, strict: boolean): number {
  if (value == null || value === "") {
    const derived = Number(start.slice(0, 4));
    return Number.isInteger(derived) ? derived : 0;
  }
  const year = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(year) || year < 1970 || year > 2999) {
    if (strict) throw new SeasonInputError(index, "year must be an integer from 1970 to 2999");
    const derived = Number(start.slice(0, 4));
    return Number.isInteger(derived) ? derived : 0;
  }
  return year;
}

function readClock(raw: Record<string, unknown>, keys: string[], index: number, strict: boolean): string | undefined {
  const value = firstString(raw, keys);
  if (!value) return undefined;
  if (isClock(value)) return value;
  if (strict) throw new SeasonInputError(index, `${keys[0]} must be HH:mm in Asia/Shanghai`);
  return undefined;
}

function readEventId(raw: Record<string, unknown>, index: number, strict: boolean): string | undefined {
  const value = firstString(raw, ["event_id", "eventId"]);
  if (!value) return undefined;
  if (isValidEventId(value)) return value;
  if (strict) throw new SeasonInputError(index, "event_id must be 1–200 printable characters");
  return undefined;
}

function phaseFrom(raw: Record<string, unknown>, index: number, strict: boolean): SeasonPhase | null {
  const startRaw = firstString(raw, ["start", "start_date", "from", "date"]);
  const endRaw = firstString(raw, ["end", "end_date", "to", "deadline"]) ?? startRaw;
  if (!startRaw || !endRaw) {
    if (strict) throw new SeasonInputError(index, "start and end are required");
    return null;
  }
  const startSplit = splitInstant(startRaw);
  const endSplit = splitInstant(endRaw);
  if (strict && (!startSplit || !endSplit)) {
    throw new SeasonInputError(index, "start and end must be YYYY-MM-DD or an ISO datetime");
  }
  const start = startSplit?.date ?? startRaw;
  const end = endSplit?.date ?? endRaw;
  if (strict && end < start) throw new SeasonInputError(index, `end ${end} is before start ${start}`);

  const phaseRaw = typeof raw.phase === "string" ? raw.phase.trim() : "";
  if (strict && !isPhaseKey(phaseRaw)) {
    throw new SeasonInputError(index, "phase is not a known phase");
  }
  const phase = (isPhaseKey(phaseRaw) ? phaseRaw : phaseRaw || "contest") as PhaseKey;

  const startTime = readClock(raw, ["start_time", "startTime"], index, strict) ?? startSplit?.time;
  const endTime = readClock(raw, ["end_time", "endTime"], index, strict) ?? endSplit?.time;
  // Reads keep the stored sentence, including a date that is not a phase.
  // Writes trim and bound it. Neither path parses the sentence into a day.
  const noteZh = readNote(raw, ["note_zh", "noteZh"], strict);
  const noteEn = readNote(raw, ["note_en", "noteEn"], strict);

  const phaseOut: SeasonPhase = {
    year: readYear(raw.year, start, index, strict),
    phase,
    start,
    end,
    note_zh: noteZh,
    note_en: noteEn,
  };
  if (startTime) phaseOut.start_time = startTime;
  if (endTime) phaseOut.end_time = endTime;
  const eventId = readEventId(raw, index, strict);
  if (eventId) phaseOut.event_id = eventId;
  return phaseOut;
}

/**
 * Best-effort read. A phase with no structured day is dropped — its note is
 * not mined for a date — but an unparseable day string is kept so a dubious
 * value stays visible instead of disappearing.
 */
export function normalizeSeason(value: unknown): SeasonPhase[] {
  if (!Array.isArray(value)) return [];
  const out: SeasonPhase[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const phase = phaseFrom(item as Record<string, unknown>, out.length, false);
    if (phase) out.push(phase);
  }
  return out;
}

/** Strict write. Throws on the first bad phase and returns nothing partial. */
export function parseSeasonInput(value: unknown): SeasonPhase[] {
  if (!Array.isArray(value)) throw new SeasonInputError(0, "season must be an array");
  const out: SeasonPhase[] = [];
  value.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new SeasonInputError(index, "phase must be an object");
    }
    const phase = phaseFrom(item as Record<string, unknown>, index, true);
    if (!phase) throw new SeasonInputError(index, "start and end are required");
    out.push(phase);
  });
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.year - b.year || a.phase.localeCompare(b.phase));
}

/**
 * Which payload field carries the schedule.
 *
 * `season` wins. An explicit `season: null` means "leave the stored season
 * alone" on a partial update, and does not fall through to `timeline`.
 * A full create with neither field stores an empty season.
 */
export function seasonFieldFromInput(
  raw: Record<string, unknown>,
  partial: boolean,
): { present: boolean; value?: unknown } {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(raw, key);
  if (has("season")) {
    if (raw.season == null) return { present: false };
    return { present: true, value: raw.season };
  }
  if (has("timeline") && raw.timeline != null) return { present: true, value: raw.timeline };
  if (!partial) return { present: true, value: [] };
  return { present: false };
}
