import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeCell, toCsv, CSV_BOM } from "./csv.ts";

/** Undo RFC 4180 quoting so a cell can be checked for what it actually says. */
function unquote(cell: string): string {
  if (!cell.startsWith('"') || !cell.endsWith('"')) return cell;
  return cell.slice(1, -1).replace(/""/g, '"');
}

test("a formula-leading cell is neutralised", () => {
  // These are the payloads that fire when an operator opens the export in
  // Excel. `user_agent` is attacker-controlled, so this is reachable, not
  // theoretical.
  for (const payload of [
    '=HYPERLINK("http://evil.example","click me")',
    "@SUM(1+1)*cmd|' /C calc'!A0",
    "+1+1",
    "-1+1",
    "\t=1+1",
    "\r=1+1",
  ]) {
    const out = escapeCell(payload);
    // Check the cell's actual text, not the raw string: a value containing a
    // comma or a quote also gets RFC 4180 quoting, and asserting on the raw
    // output would be asserting on the quoting rather than on the guard.
    const text = unquote(out);
    assert.ok(text.startsWith("'"), `${JSON.stringify(payload)} -> ${JSON.stringify(text)}`);
    // The original content is preserved after the guard character; the cell
    // must stay readable, just not executable.
    assert.equal(text.slice(1), payload);
  }
});

test("a negative number stays a number", () => {
  // The `-` guard must not mangle a legitimate value. This is the boundary
  // case for the rule above: same first character, opposite intent, and it is
  // only distinguishable by whether the whole cell parses as a number.
  assert.equal(escapeCell(-12), "-12");
  assert.equal(escapeCell(0), "0");
  assert.equal(escapeCell(3.5), "3.5");
  // `String()` normalises exponent form, so these assert the actual output
  // rather than the literal I typed.
  assert.equal(escapeCell(1e3), "1000");
  assert.equal(escapeCell(-1.25e-3), "-0.00125");
  // …while a string that merely starts with `-` is still guarded.
  assert.equal(escapeCell("-cmd|'/C calc'!A0"), "'-cmd|'/C calc'!A0");
});

test("delimiters, quotes and newlines are quoted per RFC 4180", () => {
  assert.equal(escapeCell("a,b"), '"a,b"');
  assert.equal(escapeCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCell("line1\nline2"), '"line1\nline2"');
  assert.equal(escapeCell("line1\r\nline2"), '"line1\r\nline2"');
  // A guarded cell that also needs quoting keeps both treatments.
  assert.equal(escapeCell("=a,b"), '"\'=a,b"');
});

test("empty and missing cells stay empty", () => {
  assert.equal(escapeCell(""), "");
  assert.equal(escapeCell(null), "");
  assert.equal(escapeCell(undefined), "");
  assert.equal(escapeCell(0), "0");
  assert.equal(escapeCell(false), "false");
});

test("toCsv writes a header and one CRLF-terminated line per row", () => {
  const rows = [
    { id: 1, action: "admin.notice_create" },
    { id: 2, action: "admin.notice_delete" },
  ];
  const { csv, written, truncated } = toCsv(rows, [
    { header: "id", value: (row) => row.id },
    { header: "action", value: (row) => row.action },
  ]);
  assert.equal(
    csv,
    "id,action\r\n1,admin.notice_create\r\n2,admin.notice_delete\r\n",
  );
  assert.equal(written, 2);
  assert.equal(truncated, 0);
});

test("an empty set still produces a header", () => {
  // A file with zero data lines is a valid CSV whose meaning is "no matches";
  // an empty file would look like a failed export.
  const { csv, written, truncated } = toCsv([], [{ header: "id", value: () => 1 }]);
  assert.equal(csv, "id\r\n");
  assert.equal(written, 0);
  assert.equal(truncated, 0);
});

test("a capped export reports what it dropped", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: i + 1 }));
  const columns = [{ header: "id", value: (row: { id: number }) => row.id }];
  const full = toCsv(rows, columns, { maxRows: 100 });
  assert.equal(full.written, 10);
  assert.equal(full.truncated, 0);

  const capped = toCsv(rows, columns, { maxRows: 4 });
  assert.equal(capped.written, 4);
  // The newest rows win, and the caller is told the rest exist.
  assert.equal(capped.truncated, 6);
  assert.ok(capped.csv.includes("\r\n4\r\n"), capped.csv);
  assert.ok(!capped.csv.includes("\r\n5\r\n"), capped.csv);
});

test("a cap at or above the row count drops nothing", () => {
  const rows = Array.from({ length: 3 }, (_, i) => ({ id: i }));
  const columns = [{ header: "id", value: (row: { id: number }) => row.id }];
  assert.equal(toCsv(rows, columns, { maxRows: 3 }).truncated, 0);
  // A non-positive cap means "no cap" rather than "an empty file".
  assert.equal(toCsv(rows, columns, { maxRows: 0 }).truncated, 0);
  assert.equal(toCsv(rows, columns, { maxRows: -1 }).truncated, 0);
  assert.equal(toCsv(rows, columns).truncated, 0);
});

test("the BOM is a real U+FEFF, not a stray character", () => {
  // Excel on Windows needs it to read Chinese as UTF-8. A wrong character
  // here silently mojibakes every name in the export.
  assert.equal(CSV_BOM, "﻿");
  assert.equal(CSV_BOM.charCodeAt(0), 0xfeff);
  assert.equal((CSV_BOM + "a").charCodeAt(0), 0xfeff);
});
