// Relative imports only: exercised by `node --test` via `reset-redirect.test.ts`.
import type { Lang } from "../../data/types.ts";

/**
 * Where Better Auth should send the user after they click the reset link.
 *
 * Chinese is carried explicitly because `reset-password` defaults to English
 * when `lang` is absent; English is the default, so it stays out of the URL.
 * Better Auth appends `token` / `error` with `URL.searchParams.set`, which
 * preserves an existing `lang=zh`.
 */
export function buildResetPasswordRedirectUrl(origin: string, lang: Lang): string {
  const base = `${origin}/reset-password`;
  return lang === "zh" ? `${base}?lang=zh` : base;
}
