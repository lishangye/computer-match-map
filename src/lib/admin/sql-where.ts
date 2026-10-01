/**
 * Parameterized WHERE-clause composition.
 *
 * The shared `Sql` surface in `src/lib/db.ts` is deliberately minimal: the
 * tagged template concatenates its string parts and passes every interpolated
 * value as a `$N` bound parameter. It does **not** support postgres.js style
 * nested fragments, so the natural-looking
 *
 *   const where = q ? sql`and name ilike ${q}` : sql``;
 *   const rows = await sql`select … where true ${where}`;
 *
 * does not compose a condition — it binds the whole fragment object as a single
 * parameter and the statement fails at the database. This module exists so
 * dynamic filters are built as text plus params and handed to `sql.query`.
 *
 * Placeholders are renumbered locally: each part is written with `$1, $2…`
 * relative to itself, and `whereClause` shifts them into place. Callers
 * therefore never track a global parameter counter, which is the part that
 * goes wrong quietly when a filter is added later.
 */

export type WherePart = {
  /** Uses `$1…$n` numbering local to this part. */
  text: string;
  params: unknown[];
};

export type Compiled = {
  /** Starts with a leading space, or is empty. Ready to append after `where`. */
  text: string;
  /** Flat parameter list matching `$1…$n` in `text`. */
  params: unknown[];
};

export function whereClause(parts: Array<WherePart | null | undefined>): Compiled {
  const kept = parts.filter((part): part is WherePart => Boolean(part && part.text.trim()));
  if (kept.length === 0) return { text: "", params: [] };

  let text = "";
  const params: unknown[] = [];
  for (const part of kept) {
    const shift = params.length;
    // `$1` -> `$1+shift`, `$10` -> `$10+shift`. Match the longest run first so
    // `$10` is not rewritten as `$1` followed by a stray `0`.
    const shifted = part.text.replace(/\$(\d+)/g, (match, digits: string) => `$${Number(digits) + shift}`);
    // Conjunctions are this helper's job, not the caller's. Parts were
    // joined with a bare space, which produced `where a = $1 b = $2` — not a
    // statement Postgres will accept, so every caller passing more than one
    // filter was one request away from a 500.
    text += text ? ` and ${shifted}` : ` ${shifted}`;
    params.push(...part.params);
  }
  return { text, params: [...params] };
}

/** `whereClause` plus the `where` keyword, for `… from t ${where}`. */
export function whereBody(parts: Array<WherePart | null | undefined>): Compiled {
  const compiled = whereClause(parts);
  return compiled.text ? { text: ` where${compiled.text}`, params: compiled.params } : { text: "", params: [] };
}
