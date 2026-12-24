import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import type { Lang } from "@/data/types";
import { MIN_PASSWORD_LENGTH } from "@/lib/account-input";
import { authClient } from "@/lib/auth/client";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang; token?: string; error?: string } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
    // Better Auth redirects here with the single-use token; an `error` there
    // means the link was already used or has expired.
    token: typeof search.token === "string" ? search.token : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) => seoHead({ page: "resetPassword", lang: langOf(match.search), path: "/reset-password", origin: loaderData?.origin }),
  component: ResetPassword,
});

/** Step 2: trade the emailed token for a new password. */
function ResetPassword() {
  const { lang, t } = useI18n();
  const { token, error: linkError } = Route.useSearch();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t.passwordHint);
      return;
    }
    if (password !== confirm) {
      setError(t.resetMismatch);
      return;
    }
    setBusy(true);
    try {
      const { error: err } = await authClient.resetPassword({ newPassword: password, token: token ?? "" });
      if (err) setError(err.message ?? t.authError);
      else setDone(true);
    } catch {
      setError(t.authError);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-card border border-fg/10 bg-surface p-6">
        <h1 className="text-2xl font-semibold">{t.resetDone}</h1>
        <p className="text-sm text-muted">{t.resetDoneBody}</p>
        <Link to="/login" search={{ lang }} className="inline-flex h-11 items-center text-sm font-medium text-accent">
          {t.signIn}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.resetTitle}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t.resetLead}</p>
      </div>

      {linkError || !token ? (
        <div className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
          <p className="text-sm leading-relaxed text-accent">{t.resetBadLink}</p>
          <Link to="/forgot-password" search={{ lang }} className="inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.forgotSubmit}
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
          <label className="block text-xs text-muted">
            {t.newPassword}
            <input
              required
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
            />
          </label>
          <label className="block text-xs text-muted">
            {t.confirmPassword}
            <input
              required
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
            />
          </label>
          {error ? <p className="text-sm text-accent">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60"
          >
            {busy ? t.working : t.resetSubmit}
          </button>
        </form>
      )}
    </div>
  );
}
