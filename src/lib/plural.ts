// Relative import, not `@/`: exercised by `node --test` via `plural.test.ts`.
import type { Lang } from "../data/types.ts";

/**
 * Human-readable result count.
 *
 * Chinese measure words do not inflect ("1 场", "20 场"). English does, and a
 * plain `{n} {t.results}` rendered "1 contests" whenever a filter narrowed the
 * list to a single event. The helper keeps that grammar rule in one place
 * instead of repeating it at each count.
 */
export function resultsCount(count: number, lang: Lang, unit: string): string {
  if (lang === "en") return `${count} ${count === 1 ? "contest" : "contests"}`;
  return `${count} ${unit}`;
}
