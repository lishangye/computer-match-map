/**
 * Dedicated bootstrap admin seed (NOT first-user-wins).
 *
 * TEMPORARY credentials (change immediately in any shared/deployed environment):
 *   email: admin@example.com
 *   password: admin
 *
 * Seeded into Better Auth `user` + `account` and `profiles` with role=admin.
 * Concurrent callers share one promise; system_meta `bootstrap_admin_user_id`
 * records the seeded id.
 */
import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { getSql } from "../db";
import { ensureSeeded } from "@/lib/contests-store.server";

export const BOOTSTRAP_ADMIN_EMAIL = "admin@example.com";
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
  const passwordHash = await hashPassword(BOOTSTRAP_ADMIN_PASSWORD);
  const now = new Date().toISOString();
  const accId = accountId();

  // Heal any legacy identifiers onto the canonical bootstrap email.
  await sql`
    update "user"
    set email = ${BOOTSTRAP_ADMIN_EMAIL}, name = ${BOOTSTRAP_ADMIN_NAME}, "emailVerified" = true, "updatedAt" = now()
    where id = ${BOOTSTRAP_ADMIN_USER_ID}
       or email = ${"admin"}
       or email = ${"admin@localhost"}
  `;

  // Ensure the bootstrap user row exists (id is stable).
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
    on conflict (id) do update set
      email = excluded.email,
      name = excluded.name,
      "emailVerified" = true,
      "updatedAt" = excluded."updatedAt"
  `;

  const byEmail = await sql<{ id: string }>`
    select id from "user" where email = ${BOOTSTRAP_ADMIN_EMAIL} limit 1
  `;
  const userId = byEmail[0]?.id ?? BOOTSTRAP_ADMIN_USER_ID;

  await sql`
    insert into "account" (
      id, "accountId", "providerId", "userId",
      "accessToken", "refreshToken", "idToken",
      "accessTokenExpiresAt", "refreshTokenExpiresAt",
      scope, password, "createdAt", "updatedAt"
    )
    values (
      ${accId},
      ${userId},
      ${"credential"},
      ${userId},
      ${null}, ${null}, ${null},
      ${null}, ${null},
      ${null},
      ${passwordHash},
      ${now}::timestamptz,
      ${now}::timestamptz
    )
    on conflict (id) do update set
      password = excluded.password,
      "userId" = excluded."userId",
      "accountId" = excluded."accountId",
      "updatedAt" = excluded."updatedAt"
  `;

  // If credential row exists under a different account id for this user, refresh password there too.
  await sql`
    update "account"
    set password = ${passwordHash}, "updatedAt" = ${now}::timestamptz
    where "userId" = ${userId} and "providerId" = ${"credential"}
  `;

  await sql`
    insert into profiles (user_id, role)
    values (${userId}, 'admin')
    on conflict (user_id) do update set role = 'admin'
  `;
  await sql`
    insert into system_meta (key, value)
    values (${META_KEY}, ${userId})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;

  // Seed contests catalog when empty (idempotent).
  await ensureSeeded();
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
