/**
 * Server-only persistence for personal ICS tokens.
 *
 * The account UI calls the server functions in `reminders.functions.ts`, which
 * dynamically import this module. The raw token is returned only from
 * `rotatePersonalIcsToken`; every other read exposes the stored prefix/time.
 */
import { getSql } from "@/lib/db";
import {
  hashPersonalIcsToken,
  mintPersonalIcsToken,
  personalIcsTokenPrefix,
} from "@/lib/personal-ics";

export type PersonalIcsInfo = {
  prefix: string;
  createdAt: string;
} | null;

export type RotatedPersonalIcsToken = {
  token: string;
  prefix: string;
  createdAt: string;
};

export async function getPersonalIcsInfo(userId: string): Promise<PersonalIcsInfo> {
  const sql = await getSql();
  const rows = await sql<{ ics_token_prefix: string | null; ics_token_created_at: string | null }>`
    select ics_token_prefix, ics_token_created_at::text as ics_token_created_at
    from reminder_preferences
    where user_id = ${userId} and ics_token_hash is not null
    limit 1
  `;
  const row = rows[0];
  if (!row?.ics_token_prefix || !row.ics_token_created_at) return null;
  return { prefix: row.ics_token_prefix, createdAt: String(row.ics_token_created_at) };
}

export async function rotatePersonalIcsToken(userId: string): Promise<RotatedPersonalIcsToken> {
  const sql = await getSql();
  const token = mintPersonalIcsToken();
  const hash = hashPersonalIcsToken(token);
  const prefix = personalIcsTokenPrefix(token);
  const rows = await sql<{ created_at: string }>`
    insert into reminder_preferences (
      user_id, ics_token_hash, ics_token_prefix, ics_token_created_at, updated_at
    )
    values (${userId}, ${hash}, ${prefix}, now(), now())
    on conflict (user_id) do update set
      ics_token_hash = excluded.ics_token_hash,
      ics_token_prefix = excluded.ics_token_prefix,
      ics_token_created_at = excluded.ics_token_created_at,
      updated_at = now()
    returning ics_token_created_at::text as created_at
  `;
  return {
    token,
    prefix,
    createdAt: String(rows[0]?.created_at ?? new Date().toISOString()),
  };
}

export async function revokePersonalIcsToken(userId: string): Promise<void> {
  const sql = await getSql();
  await sql`
    update reminder_preferences
    set ics_token_hash = null,
        ics_token_prefix = null,
        ics_token_created_at = null,
        updated_at = now()
    where user_id = ${userId}
  `;
}

export async function lookupPersonalIcsToken(
  token: string,
): Promise<{ userId: string; favoriteSlugs: string[] } | null> {
  if (!token || token.length > 512) return null;
  // The hash lookup is the auth check. Any non-empty token is hashed so a
  // token minted by another deployment or inserted in a test still resolves;
  // there is no value in a prefix-only auth rule that the DB cannot enforce.
  const sql = await getSql();
  const rows = await sql<{ user_id: string }>`
    select user_id
    from reminder_preferences
    where ics_token_hash = ${hashPersonalIcsToken(token)}
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  const favorites = await sql<{ contest_slug: string }>`
    select contest_slug from favorites
    where user_id = ${row.user_id}
    order by created_at desc
  `;
  return {
    userId: row.user_id,
    favoriteSlugs: favorites.map((favorite) => favorite.contest_slug),
  };
}
