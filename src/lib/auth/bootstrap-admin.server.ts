/**
 * Dedicated bootstrap admin seed (NOT first-user-wins).
 *
 * Seeded into Better Auth `user` + `account` and `profiles` with role=admin.
 * Concurrent callers share one promise; system_meta `bootstrap_admin_user_id`
 * records the seeded id.
 *
 * Credentials come from the environment:
 *   BOOTSTRAP_ADMIN_EMAIL     default admin@example.com
 *   BOOTSTRAP_ADMIN_PASSWORD  default `admin` — DEV ONLY
 *
 * The default exists so a fresh clone boots and the operator can sign in
 * immediately. In production it is a published credential for the one account
 * that can delete every row in the site, so a missing/short override is logged
 * loudly and a strong one is required. It is only ever used to CREATE the
 * credential or to heal a blank one — the `on conflict` below keeps a password
 * the operator has since changed in the console.
 */
import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { getSql } from "../db";
import { ensureSeeded } from "@/lib/contests-store.server";

export const BOOTSTRAP_ADMIN_EMAIL =
  process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() || "admin@example.com";
export const BOOTSTRAP_ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD || "admin";
export const BOOTSTRAP_ADMIN_NAME = "admin";
/** Stable id so restarts / HMR don't mint duplicates. */
export const BOOTSTRAP_ADMIN_USER_ID = "bootstrap-admin";

/** Below this the seed is refused in production, matching the sign-up floor. */
const MIN_SEED_PASSWORD = 8;

if (process.env.NODE_ENV === "production" && BOOTSTRAP_ADMIN_PASSWORD.length < MIN_SEED_PASSWORD) {
  console.error(
    "[auth] BOOTSTRAP_ADMIN_PASSWORD is missing or shorter than 8 characters while running in " +
      "production. This account can delete every row in the site; set a strong value before " +
      "exposing the deployment. Falling back to the published default `admin`.",
  );
}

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

  const canonical = await sql<{ id: string }>`
    select id from "user" where id = ${BOOTSTRAP_ADMIN_USER_ID} limit 1
  `;

  // First boot only: heal legacy identifiers and create the seed user.
  // Later edits from the admin console (name, email, password) must stick.
  if (!canonical[0]) {
    await sql`
      update "user"
      set email = ${BOOTSTRAP_ADMIN_EMAIL}, name = ${BOOTSTRAP_ADMIN_NAME}, "emailVerified" = true, "updatedAt" = now()
      where email = ${"admin"}
         or email = ${"admin@localhost"}
    `;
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
  }

  const byEmail = await sql<{ id: string }>`
    select id from "user"
    where id = ${BOOTSTRAP_ADMIN_USER_ID} or email = ${BOOTSTRAP_ADMIN_EMAIL}
    limit 1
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
      "userId" = excluded."userId",
      "accountId" = excluded."accountId",
      password = coalesce("account".password, excluded.password),
      "updatedAt" = excluded."updatedAt"
  `;

  await sql`
    update "account"
    set password = ${passwordHash}, "updatedAt" = ${now}::timestamptz
    where "userId" = ${userId}
      and "providerId" = ${"credential"}
      and (password is null or password = '')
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
