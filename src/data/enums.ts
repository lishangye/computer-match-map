/**
 * Runtime values for the closed value sets in `types.ts`.
 *
 * The union types alone are erased at runtime, so a test could only assert
 * against a list it typed out itself — which drifts the moment someone adds a
 * category, and drifts silently, because the duplicate still compiles. Deriving
 * the unions from these arrays keeps one source of truth: adding a category
 * here makes the type wider *and* gives tests something real to check the seed
 * data against.
 *
 * `types.ts` re-exports the derived unions, so every existing `import type {
 * Category } from "@/data/types"` keeps working unchanged.
 */

export const LANGS = ["zh", "en"] as const;

export const CATEGORIES = ["oi", "algorithm", "ctf", "systems", "dev", "online", "ai"] as const;

export const AUDIENCES = ["middle", "college", "open"] as const;

export const TEAM_FORMATS = ["individual", "team", "both"] as const;

export const VENUE_FORMATS = ["online", "onsite", "hybrid"] as const;

export const PHASE_KEYS = [
  "registration",
  "prelim",
  "regional",
  "final",
  "contest",
  "workshop",
] as const;

export const CONTEST_STATUSES = [
  "upcoming",
  "open",
  "ongoing",
  "ended",
  "periodic",
] as const;

/** Dictionary key holding the label for a category, e.g. `algorithm` -> `catAlgorithm`. */
export const CATEGORY_LABEL_KEYS = {
  oi: "catOi",
  algorithm: "catAlgorithm",
  ctf: "catCtf",
  systems: "catSystems",
  dev: "catDev",
  online: "catOnline",
  ai: "catAi",
} as const satisfies Record<(typeof CATEGORIES)[number], string>;
