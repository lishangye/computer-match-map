/**
 * CSV building for the admin exports (audit log, contest catalog).
 *
 * Two things this has to get right, and both are security-relevant rather than
 * cosmetic:
 *
 * 1. **Formula injection.** A cell beginning with `=`, `+`, `-`, `@`, TAB or
 *    CR is executed as a formula when the file is opened in Excel or Google
 *    Sheets. Several exported fields are attacker-influenceable — `user_agent`
 *    is whatever the client's HTTP stack sent, and `detail` echoes request
 *    payloads — so a value like `=HYPERLINK("http://evil","click")` in a
 *    user agent would fire for whoever opens the export. Prefixing `'` keeps it
 *    text. See `escapeCell`.
 *
 * 2. **No silent truncation.** The audit export exists so an incident can be
 *    reconstructed later, so it must be a hard cap that the caller reports, not
 *    a cap that quietly drops the oldest rows. See `toCsv`'s `truncated` return.
 *
 * Pure, so all of the above is unit-testable without a browser or a database.
 */

export type CsvColumn<T> = {
  /** Column header, written verbatim. */
  header: string;
  /** Cell value. Converted to text and escaped afterwards. */
  value: (row: T) => string | number | boolean | null | undefined;
};

export type CsvResult = {
  csv: string;
  /** Rows that were written. */
  written: number;
  /** Rows that existed but did not fit, or 0. Surfaced to the operator. */
  truncated: number;
};

/**
 * Characters that make a spreadsheet treat a cell as a formula.
 *
 * A leading `-` is included because negative numbers are legitimate, but the
 * prefix is only applied when the cell is not a plain number — see
 * `escapeCell` — so `-12` stays `-12` and `-cmd|...` becomes text.
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** `-1`, `1.5`, `1e3` — values that are genuinely numeric and safe as-is. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

export function escapeCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  if (raw === "") return "";
  // Keep real numbers readable. A negative number is not an attack; a string
  // that merely starts with `-` is.
  if (PLAIN_NUMBER.test(raw.trim())) return raw;
  const guarded = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  // Quote when the cell contains a delimiter, a quote, or a newline, doubling
  // embedded quotes per RFC 4180.
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

/**
 * Render rows as CSV with a header line.
 *
 * `maxRows` is a reporting cap, not a sampling one: the newest `maxRows` win
 * and `truncated` says how many were left out, so the operator is told rather
 * than left believing the file is complete.
 */
export function toCsv<T>(
  rows: T[],
  columns: CsvColumn<T>[],
  options?: { maxRows?: number },
): CsvResult {
  const cap = options?.maxRows;
  const kept = cap !== undefined && cap > 0 && rows.length > cap ? rows.slice(0, cap) : rows;
  const truncated = rows.length - kept.length;
  const lines = [columns.map((column) => escapeCell(column.header)).join(",")];
  for (const row of kept) {
    lines.push(columns.map((column) => escapeCell(column.value(row))).join(","));
  }
  // CRLF: RFC 4180 line breaks, and what Excel expects.
  return { csv: `${lines.join("\r\n")}\r\n`, written: kept.length, truncated };
}

/** UTF-8 BOM so Excel on Windows reads Chinese text instead of mojibake. */
export const CSV_BOM = "\uFEFF";
