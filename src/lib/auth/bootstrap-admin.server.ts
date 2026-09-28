/**
 * Dedicated bootstrap admin seed (NOT first-user-wins).
 *
 * TEMPORARY credentials (change immediately in any shared/deployed environment):
 *   email / username: admin
 *   password:         admin
 *
 * Seeded once into the Better Auth `user` + `account` tables and `profiles`
 * with role=admin. Concurrent callers share one promise; the system_meta row
 * `bootstrap_admin_user_id` records the seeded id so we never re-promote.
 */
import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { getSql } from "../db";

export const BOOTSTRAP_ADMIN_EMAIL = "admin";
export const BOOTSTRAP_ADMIN_PASSWORD = "admin";
export const BOOTSTRAP_ADMIN_NAME = "admin";
/** Stable id so restarts / HMR don't mint duplicates. */
export const BOOTSTRAP_ADMIN_USER_ID = "bootstrap-admin";

const META_KEY = "bootstrap_admin_user_id";

const globalRef = globalThis as typeof globalThis & {
  __atlasBootstrapAdminPromise__?: Promise<void>;
};

function accountId(): string {
  return createHash("sha256")
    .update(`credential:${BOOTSTRAP_ADMIN_USER_ID}`)
    .digest("hex")
    .slice(0, 32);
}

async function seedOnce(): Promise<void> {
  const sql = await getSql();

  const meta = await sql<{ value: string }>`
    select value from system_meta where key = ${META_KEY}
  `;
  if (meta[0]?.value) {
    await sql`
      insert into profiles (user_id, role)
      values (${meta[0].value}, 'admin')
      on conflict (user_id) do update set role = 'admin'
    `;
    return;
  }

  const existing = await sql<{ id: string }>`
    select id from "user"
    where email = ${BOOTSTRAP_ADMIN_EMAIL} or id = ${BOOTSTRAP_ADMIN_USER_ID}
    limit 1
  `;
  if (existing[0]) {
    await sql`
      insert into profiles (user_id, role)
      values (${existing[0].id}, 'admin')
      on conflict (user_id) do update set role = 'admin'
    `;
    await sql`
      insert into system_meta (key, value)
      values (${META_KEY}, ${existing[0].id})
      on conflict (key) do update set value = excluded.value, updated_at = now()
    `;
    return;
  }

  const passwordHash = await hashPassword(BOOTSTRAP_ADMIN_PASSWORD);
  const now = new Date().toISOString();
  const accId = accountId();

  // Idempotent upserts (ON CONFLICT) — safe under concurrent callers without an
  // explicit multi-connection transaction (Neon pool / PGLite share getSql).
  await sql`
    insert into "user" (id, name, email, "emailVerified", image, "createdAt", "updatedAt")
    values (
      ${BOOTSTRAP_ADMIN_USER_ID},
      ${BOOTSTRAP_ADMIN_NAME},
      ${BOOTSTRAP_ADMIN_EMAIL},
      ${true},
      ${null},
      ${now}::timestamptz,
      ${now}::timestamptz
    )
    on conflict (id) do nothing
  `;
  await sql`
    insert into "account" (
      id, "accountId", "providerId", "userId",
      "accessToken", "refreshToken", "idToken",
      "accessTokenExpiresAt", "refreshTokenExpiresAt",
      scope, password, "createdAt", "updatedAt"
    )
    values (
      ${accId},
      ${BOOTSTRAP_ADMIN_USER_ID},
      ${"credential"},
      ${BOOTSTRAP_ADMIN_USER_ID},
      ${null}, ${null}, ${null},
      ${null}, ${null},
      ${null},
      ${passwordHash},
      ${now}::timestamptz,
      ${now}::timestamptz
    )
    on conflict (id) do nothing
  `;
  await sql`
    insert into profiles (user_id, role)
    values (${BOOTSTRAP_ADMIN_USER_ID}, 'admin')
    on conflict (user_id) do update set role = 'admin'
  `;
  await sql`
    insert into system_meta (key, value)
    values (${META_KEY}, ${BOOTSTRAP_ADMIN_USER_ID})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
}

/**
 * Idempotent. Safe to call from DB bootstrap and from admin-console loaders.
 * Concurrent callers share one promise.
 */
export function ensureBootstrapAdmin(): Promise<void> {
  globalRef.__atlasBootstrapAdminPromise__ ??= seedOnce().catch((err) => {
    globalRef.__atlasBootstrapAdminPromise__ = undefined;
    console.error("[auth] bootstrap admin seed failed:", err);
    throw err;
  });
  return globalRef.__atlasBootstrapAdminPromise__;
}

/** Unused helper kept for potential future invitation tokens. */
export function mintInviteToken(): string {
  return randomBytes(16).toString("hex");
}
