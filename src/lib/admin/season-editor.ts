/**
 * Form <-> data conversion for the season-phase and extra-link editors.
 *
 * The admin console used to expose `season` and `extra_links` as raw JSON
 * textareas. That is a bad editor for the two fields an operator actually
 * edits: a typo in a hand-typed array surfaced as the single message "season
 * JSON 无效" with no indication of which phase or which character was wrong,
 * and a missing bracket could silently drop every phase.
 *
 * So the JSON textareas are replaced by row-based editors, and all of the
 * encode/decode/validate logic lives here as pure functions. That keeps the
 * component thin and, more importantly, makes the validation unit-testable
 * without rendering anything.
 */
// Relative imports: this module is exercised by `node --test`, which cannot
// resolve the `@/` alias.
import { PHASE_KEYS } from "../../data/enums.ts";
import type { ExtraLink, PhaseKey, SeasonPhase } from "../../data/types.ts";

export type SeasonRow = {
  year: string;
  phase: string;
  start: string;
  end: string;
  /** Optional `HH:mm` in Asia/Shanghai. Empty means the phase is date-only. */
  startTime: string;
  endTime: string;
  /** Optional persistent upstream contest/phase id used for stable calendar UIDs. */
  eventId?: string;
  noteZh: string;
  noteEn: string;
};

export type LinkRow = {
  labelZh: string;
  labelEn: string;
  href: string;
};

/** `YYYY-MM-DD`, and a real calendar date (so 2026-02-30 is rejected). */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  // `new Date("2026-02-30")` rolls over to March 2 instead of failing, so the
  // round-trip has to be compared rather than trusted.
  const [y, m, d] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d
  );
}

export function isPhaseKey(value: string): value is PhaseKey {
  return (PHASE_KEYS as readonly string[]).includes(value);
}

/** Upstream ids are opaque, but must be non-empty, bounded and free of control chars. */
export function isValidEventId(value: string): boolean {
  if (value.length === 0 || value.length > 200) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/**
 * Flatten stored phases into editable rows, earliest first.
 *
 * Sorting on the way in means the operator always sees them in the order the
 * front-end draws them, instead of in whatever order they were last saved.
 */
export function seasonToRows(season: SeasonPhase[] | null | undefined): SeasonRow[] {
  const rows = (season ?? []).map((phase) => ({
    year: String(phase.year ?? ""),
    phase: String(phase.phase ?? ""),
    start: String(phase.start ?? ""),
    end: String(phase.end ?? ""),
    startTime: phase.start_time ?? "",
    endTime: phase.end_time ?? "",
    eventId: phase.event_id ?? "",
    noteZh: phase.note_zh ?? "",
    noteEn: phase.note_en ?? "",
  }));
  return rows.sort((a, b) => a.start.localeCompare(b.start) || a.year.localeCompare(b.year));
}

export function linkToRows(links: ExtraLink[] | null | undefined): LinkRow[] {
  return (links ?? []).map((link) => ({
    labelZh: link.label_zh ?? "",
    labelEn: link.label_en ?? "",
    href: link.href ?? "",
  }));
}

/** Error carries the row index so the form can point at the offending phase. */
export class SeasonRowError extends Error {
  readonly index: number;
  readonly field: string;
  constructor(index: number, field: string, message: string) {
    super(`第 ${index + 1} 行 · ${field}：${message}`);
    this.name = "SeasonRowError";
    this.index = index;
    this.field = field;
  }
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

/** `HH:mm` on a 00–23 clock. Empty is "no clock time", not midnight. */
function isClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function rowsToSeason(rows: SeasonRow[]): SeasonPhase[] {
  const out: SeasonPhase[] = [];
  rows.forEach((row, index) => {
    // An all-blank row is a row the operator added and did not fill in yet.
    // Skipping it is friendlier than failing the whole save on an empty form.
    const startTime = row.startTime?.trim() ?? "";
    const endTime = row.endTime?.trim() ?? "";
    const eventId = row.eventId?.trim() ?? "";
    if (
      !row.year &&
      !row.phase &&
      !row.start &&
      !row.end &&
      !startTime &&
      !endTime &&
      !eventId &&
      !row.noteZh &&
      !row.noteEn
    ) {
      return;
    }

    const year = Number(row.year);
    if (!Number.isInteger(year) || year < 1970 || year > 2999) {
      throw new SeasonRowError(index, "年份", "必须是 1970–2999 之间的整数");
    }
    if (!isPhaseKey(row.phase)) {
      throw new SeasonRowError(index, "阶段", `必须是 ${PHASE_KEYS.join(" / ")} 之一`);
    }
    if (!isIsoDate(row.start)) {
      throw new SeasonRowError(index, "开始日期", "必须是 YYYY-MM-DD 格式的真实日期");
    }
    if (!isIsoDate(row.end)) {
      throw new SeasonRowError(index, "结束日期", "必须是 YYYY-MM-DD 格式的真实日期");
    }
    if (row.end < row.start) {
      throw new SeasonRowError(index, "结束日期", `早于开始日期 ${row.start}`);
    }
    if (startTime && !isClock(startTime)) {
      throw new SeasonRowError(index, "开始时刻", "必须是 HH:mm（北京时间），或留空");
    }
    if (endTime && !isClock(endTime)) {
      throw new SeasonRowError(index, "结束时刻", "必须是 HH:mm（北京时间），或留空");
    }
    if (eventId && !isValidEventId(eventId)) {
      throw new SeasonRowError(index, "来源编号", "必须是不超过 200 个字符的单行文本，或留空");
    }
    const phase: SeasonPhase = {
      year,
      phase: row.phase as PhaseKey,
      start: row.start,
      end: row.end,
      note_zh: clip(row.noteZh, 2000),
      note_en: clip(row.noteEn, 2000),
    };
    // Clock times are optional. An empty box must not become 00:00, and a
    // sentence in the note is not consulted.
    if (startTime) phase.start_time = startTime;
    if (endTime) phase.end_time = endTime;
    if (eventId) phase.event_id = eventId;
    out.push(phase);
  });
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.year - b.year);
}

export class LinkRowError extends Error {
  readonly index: number;
  readonly field: string;
  constructor(index: number, field: string, message: string) {
    super(`第 ${index + 1} 行 · ${field}：${message}`);
    this.name = "LinkRowError";
    this.index = index;
    this.field = field;
  }
}

/**
 * Only http(s) links are accepted.
 *
 * The contest page renders these as anchors, so a `javascript:` href would be
 * a stored-XSS vector editable from the console. Rejecting the scheme here
 * means the check cannot be forgotten by a caller.
 */
export function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function rowsToLinks(rows: LinkRow[]): ExtraLink[] {
  const out: ExtraLink[] = [];
  rows.forEach((row, index) => {
    if (!row.labelZh && !row.labelEn && !row.href) return;
    if (!isSafeHref(row.href)) {
      throw new LinkRowError(index, "链接", "必须是以 http:// 或 https:// 开头的完整网址");
    }
    out.push({
      label_zh: clip(row.labelZh, 120),
      label_en: clip(row.labelEn, 120),
      href: clip(row.href, 500),
    });
  });
  return out;
}

export const emptySeasonRow = (): SeasonRow => ({
  year: String(new Date().getUTCFullYear()),
  phase: "contest",
  start: "",
  end: "",
  startTime: "",
  endTime: "",
  eventId: "",
  noteZh: "",
  noteEn: "",
});

export const emptyLinkRow = (): LinkRow => ({ labelZh: "", labelEn: "", href: "" });
