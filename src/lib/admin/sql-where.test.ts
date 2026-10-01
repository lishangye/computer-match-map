import assert from "node:assert/strict";
import { test } from "node:test";
import { whereBody, whereClause } from "./sql-where.ts";

/**
 * These exist because the shared `Sql` surface is a minimal tagged template —
 * it concatenates strings and binds values, with no postgres.js-style nested
 * fragments. A dynamic filter therefore cannot be composed by interpolating a
 * fragment; it has to be built as text plus params. The numbering is the part
 * that fails silently, so it is pinned here.
 */

test("no parts produce no clause at all", () => {
  assert.deepEqual(whereClause([]), { text: "", params: [] });
  assert.deepEqual(whereClause([null, undefined]), { text: "", params: [] });
  // An empty-string part must not leave a stray separator behind.
  assert.deepEqual(whereClause([{ text: "", params: ["x"] }]), { text: "", params: [] });
  assert.deepEqual(whereBody([null]), { text: "", params: [] });
});

test("a single part keeps its own numbering", () => {
  const out = whereClause([{ text: "a = $1", params: [1] }]);
  assert.equal(out.text, " a = $1");
  assert.deepEqual(out.params, [1]);
});

test("parts are renumbered so every placeholder is distinct", () => {
  const out = whereClause([
    { text: "a = $1", params: ["A"] },
    { text: "b = $1", params: ["B"] },
    { text: "c = $1", params: ["C"] },
  ]);
  // The naive composition would be "a = $1 b = $1 c = $1" with three params —
  // Postgres would then read every column as the first parameter's value.
  assert.equal(out.text, " a = $1 and b = $2 and c = $3");
  assert.deepEqual(out.params, ["A", "B", "C"]);
});

test("a part using several placeholders is shifted as a block", () => {
  const out = whereClause([
    { text: "a = $1", params: ["first"] },
    { text: "(b = $1 or c = $2)", params: ["B", "C"] },
  ]);
  assert.equal(out.text, " a = $1 and (b = $2 or c = $3)");
  assert.deepEqual(out.params, ["first", "B", "C"]);
});

test("a two-digit placeholder is not shredded by the renumbering", () => {
  // `$1` followed by a literal `0` would be rewritten as `$<shifted>` plus a
  // stray `0`. A part that genuinely uses `$10` is the case that proves the
  // renumbering matches the whole number rather than the first digit.
  const ten = {
    text: Array.from({ length: 10 }, (_, i) => `c${i} = $${i + 1}`).join(" and "),
    params: Array.from({ length: 10 }, (_, i) => i),
  };
  const out = whereClause([ten, { text: "z = $1", params: ["z"] }]);
  assert.ok(out.text.endsWith(" z = $11"), out.text);
  assert.deepEqual(out.params, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, "z"]);
  // Every placeholder is distinct and sequential — a duplicate index is the
  // failure this helper exists to prevent.
  const seen = [...out.text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(seen, Array.from({ length: 11 }, (_, i) => i + 1));
});

test("a part may declare more placeholders than the tail shift implies", () => {
  // `$10` after nine single-parameter parts becomes `$19`, not `$10`: the
  // renumbering is positional, not a re-indexing. A part must therefore supply
  // as many params as its highest placeholder, which is what `whereBody`'s
  // `$${params.length + 1}` idiom relies on for limit/offset.
  const nine = Array.from({ length: 9 }, (_, i) => ({ text: `c${i} = $1`, params: [i] }));
  const out = whereClause(nine);
  assert.deepEqual(out.params.length, 9);
  const next = `limit $${out.params.length + 1}`;
  assert.equal(next, "limit $10");
});

test("null parts are dropped without disturbing the remaining numbering", () => {
  const out = whereClause([
    { text: "a = $1", params: ["A"] },
    null,
    { text: "b = $1", params: ["B"] },
    undefined,
    { text: "c = $1", params: ["C"] },
  ]);
  assert.equal(out.text, " a = $1 and b = $2 and c = $3");
  assert.deepEqual(out.params, ["A", "B", "C"]);
});

test("whereBody adds the keyword and is empty-safe", () => {
  assert.equal(whereBody([{ text: "a = $1", params: [1] }]).text, " where a = $1");
  assert.deepEqual(whereBody([]), { text: "", params: [] });
  // Concatenating onto `from t` must produce valid SQL either way.
  assert.equal(`select * from t${whereBody([]).text}`, "select * from t");
  assert.equal(`select * from t${whereBody([{ text: "a = $1", params: [1] }]).text}`, "select * from t where a = $1");
});

test("a caller can append its own limit after a compiled body", () => {
  // This is the shape every paged list uses: the WHERE body owns `$1..$n`, and
  // limit/offset are numbered from there.
  const where = whereBody([
    { text: "a = $1", params: ["A"] },
    { text: "b = $1", params: ["B"] },
  ]);
  const text = `select * from t${where.text} order by id limit $${where.params.length + 1} offset $${where.params.length + 2}`;
  assert.equal(text, "select * from t where a = $1 and b = $2 order by id limit $3 offset $4");
  assert.deepEqual([...where.params, 20, 40], ["A", "B", 20, 40]);
});

test("parts are conjoined, not merely spaced", () => {
  // Parts used to be joined with a bare space, so any caller supplying more
  // than one filter produced `where a = $1 b = $2` — not a valid statement.
  // It reached production because every fixture passed exactly one part and
  // because the tests above asserted the broken output verbatim: a test that
  // pins a defect is worse than no test, because it reads as a guarantee.
  // Three call sites ship a multi-part filter (the public notice list, the
  // audit log, the feedback queue), so all three were one filter combination
  // away from a 500.
  const out = whereBody([
    { text: "active = true", params: [] },
    { text: "(expires_at is null or expires_at > now())", params: [] },
  ]);
  assert.equal(out.text, " where active = true and (expires_at is null or expires_at > now())");
  // A dropped part must not leave a doubled conjunction behind either.
  assert.equal(
    whereBody([{ text: "a = $1", params: ["A"] }, null, { text: "b = $1", params: ["B"] }]).text,
    " where a = $1 and b = $2",
  );
});
