import { test } from "node:test";
import assert from "node:assert/strict";
import { filenameFromDisposition } from "./calendar-download.ts";

test("filenameFromDisposition reads a quoted calendar filename", () => {
  assert.equal(
    filenameFromDisposition('inline; filename="atlas-zh.ics"', "fallback.ics"),
    "atlas-zh.ics",
  );
});

test("filenameFromDisposition reads an unquoted filename and strips paths", () => {
  assert.equal(filenameFromDisposition("attachment; filename=../atlas-en.ics", "fallback.ics"), "atlas-en.ics");
  assert.equal(filenameFromDisposition("attachment; filename=atlas-en.ics", "fallback.ics"), "atlas-en.ics");
});

test("filenameFromDisposition falls back when the header is absent or unsafe", () => {
  assert.equal(filenameFromDisposition(null, "fallback.ics"), "fallback.ics");
  assert.equal(filenameFromDisposition('inline; filename=""', "fallback.ics"), "fallback.ics");
  assert.equal(filenameFromDisposition('inline; filename=".."', "fallback.ics"), "fallback.ics");
});
