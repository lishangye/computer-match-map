/**
 * Response builder for `/api/ics?token=...` (pure, dependency-injected lookup).
 *
 * Keeping status/headers/body construction here lets `node --test` pin the
 * three properties that matter for a private feed: invalid tokens are 401,
 * successful responses carry `Cache-Control: private, no-store` so a shared
 * CDN cannot cache one reader's favorites, and only that reader's favorites
 * appear in the calendar.
 */
import type { Contest, Lang, PhaseKey } from "../data/types.ts";
import { buildIcs, catalogIcsEvents } from "./contest.ts";
import { personalIcsContests } from "./personal-ics.ts";

export const PERSONAL_ICS_CACHE_CONTROL = "private, no-store";
export const PUBLIC_ICS_CACHE_CONTROL = "public, max-age=3600";

export type PersonalIcsLookupResult = {
  userId: string;
  favoriteSlugs: readonly string[];
};

export type PersonalIcsResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

export async function personalIcsFeedResponse(input: {
  token: string | null | undefined;
  lang: Lang;
  catalog: readonly Contest[];
  phaseLabel: (phase: PhaseKey) => string;
  lookup: (token: string) => Promise<PersonalIcsLookupResult | null>;
}): Promise<PersonalIcsResponse> {
  const privateHeaders = { "cache-control": PERSONAL_ICS_CACHE_CONTROL };
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!token) {
    return {
      status: 401,
      headers: { ...privateHeaders, "content-type": "text/plain; charset=utf-8" },
      body: "Invalid or missing token\n",
    };
  }

  let found: PersonalIcsLookupResult | null = null;
  try {
    found = await input.lookup(token);
  } catch {
    found = null;
  }
  if (!found) {
    return {
      status: 401,
      headers: { ...privateHeaders, "content-type": "text/plain; charset=utf-8" },
      body: "Invalid token\n",
    };
  }

  const contests = personalIcsContests(input.catalog, found.favoriteSlugs);
  const events = catalogIcsEvents(contests, input.lang, input.phaseLabel);
  const body = buildIcs(events, { name: `${input.lang.toUpperCase()}-PERSONAL`, refresh: "P1D" });
  return {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="atlas-personal-${input.lang}.ics"`,
      "cache-control": PERSONAL_ICS_CACHE_CONTROL,
      "x-content-type-options": "nosniff",
    },
    body,
  };
}
