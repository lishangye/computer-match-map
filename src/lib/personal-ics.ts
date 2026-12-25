/**
 * Personal calendar subscription tokens (pure helpers).
 *
 * A reader's favorite contests can be subscribed to as `/api/ics?token=...`.
 * Only a hash and a short display prefix are persisted; the raw token exists
 * client-side and once in the response of generation/rotation.
 *
 * Relative imports only: exercised by `node --test` through `personal-ics.test.ts`.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Contest, Lang } from "../data/types.ts";
import { pickContests } from "./export.ts";

export const PERSONAL_ICS_TOKEN_PREFIX = "atlas_ics_";

/** Cryptographically random, URL-safe personal feed token. */
export function mintPersonalIcsToken(): string {
  return `${PERSONAL_ICS_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
}

/** Stored digest of the token; a database leak does not reveal a usable feed. */
export function hashPersonalIcsToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Prefix safe to show in the account UI after the first reveal. */
export function personalIcsTokenPrefix(token: string): string {
  return token.slice(0, PERSONAL_ICS_TOKEN_PREFIX.length + 8);
}

/** Shape check for tokens our own UI minted (never used as auth by itself). */
export function isPersonalIcsToken(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && value.startsWith(PERSONAL_ICS_TOKEN_PREFIX);
}

/** Relative subscription path; callers resolve it against the public origin. */
export function personalIcsSubscribePath(token: string, lang: Lang): string {
  const params = new URLSearchParams({ token, lang });
  return `/api/ics?${params.toString()}`;
}

/**
 * Only the favorites, resolved against the already-public catalog.
 *
 * Unknown/ended slugs drop out naturally because they are absent from the
 * public catalog, and catalog order is preserved for deterministic feeds.
 */
export function personalIcsContests(
  publicCatalog: readonly Contest[],
  favoriteSlugs: readonly string[],
): Contest[] {
  return pickContests(favoriteSlugs, publicCatalog);
}
