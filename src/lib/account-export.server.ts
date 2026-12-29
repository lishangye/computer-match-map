import { getSql } from "@/lib/db";
import { getBySlug } from "@/lib/contests-store.server";
import { buildSavedExport, type SavedExport } from "@/lib/export";

/**
 * Saved-contest section of a signed-in reader's personal export.
 *
 * Selection is scoped to this account's `favorites` rows and resolved with
 * `getBySlug`'s non-hidden lookup. Unlike the public catalog, ended contests
 * stay eligible: they are the reader's own saved history, not a public listing.
 * Hidden rows and slugs whose contest was deleted resolve to null and drop out.
 */
export async function buildPersonalSavedExport(userId: string): Promise<SavedExport> {
  const sql = await getSql();
  const rows = await sql<{ contest_slug: string }>`
    select contest_slug from favorites where user_id = ${userId}
  `;
  const contests = (await Promise.all(rows.map((row) => getBySlug(row.contest_slug))))
    .filter((contest): contest is NonNullable<typeof contest> => contest !== null)
    // Match the catalog's order so the saved list stays deterministic.
    .sort((a, b) => b.popularity - a.popularity || a.slug.localeCompare(b.slug));
  return buildSavedExport(
    contests.map((contest) => contest.slug),
    contests,
    "en",
  );
}
