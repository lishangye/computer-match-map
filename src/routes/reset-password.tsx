import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import type { Lang } from "@/data/types";
import { authClient } from "@/lib/auth/client";
import {
  authErrorMessageKey,
  evaluatePasswordPolicy,
  passwordPolicyMessageKey,
} from "@/lib/auth/security";
import { PasswordChecklist, PasswordInput } from "@/components/password-field";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang; token?: string; error?: string } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
    // Better Auth redirects here with the single-use token; an `error` there
    // means the link was already used or has expired.
    token: typeof search.token === "string" ? search.token : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) =>
    seoHead({
      page: "resetPassword",
      lang: langOf(match.search),
      path: "/reset-password",
      origin: loaderData?.origin,
      robots: "noindex, nofollow",
    }),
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

  const mismatch = confirm.length > 0 && confirm !== password;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const policy = evaluatePasswordPolicy(password);
    if (!policy.ok) {
      setError(t[passwordPolicyMessageKey(policy.code)]);
      return;
    }
    if (password !== confirm) {
      setError(t.resetMismatch);
      return;
    }
    setBusy(true);
    try {
      const { error: err } = await authClient.resetPassword({ newPassword: password, token: token ?? "" });
      if (err) {
        const errorLike = err as { status?: number; code?: string; message?: string; retryAfter?: number };
        const key = authErrorMessageKey(errorLike.status, errorLike.code, errorLike.message);
        if (key === "authTooManyAttempts") {
          const retry =
            typeof errorLike.retryAfter === "number" && errorLike.retryAfter > 0
              ? Math.ceil(errorLike.retryAfter)
              : 60;
          setError(t.authTooManyAttempts.replace("{n}", String(retry)));
        } else {
          setError(t[key]);
        }
      } else {
        setDone(true);
      }
    } catch {
      setError(t.authError);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-card border border-fg/10 bg-surface p-6 sm:p-8">
        <span className="grid size-11 place-items-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-2xl font-semibold">{t.resetDone}</h1>
        <p className="text-sm text-muted">{t.resetDoneBody}</p>
        <Link to="/login" search={langSearch(lang)} className="inline-flex h-11 items-center text-sm font-medium text-accent">
          {t.signIn}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t.resetTitle}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t.resetLead}</p>
        </div>
      </div>

      {linkError || !token ? (
        <div className="space-y-3 rounded-card border border-fg/10 bg-surface p-5 sm:p-6">
          <p className="text-sm leading-relaxed text-accent">{t.resetBadLink}</p>
          <Link to="/forgot-password" search={langSearch(lang)} className="inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.forgotSubmit}
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4 rounded-card border border-fg/10 bg-surface p-5 sm:p-6" noValidate>
          <PasswordInput
            label={t.newPassword}
            name="newPassword"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            inputTestId="reset-password"
          />
          <PasswordChecklist password={password} />
          <div className="space-y-1">
            <PasswordInput
              label={t.confirmPassword}
              name="confirmPassword"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              inputTestId="reset-confirm"
            />
            {mismatch ? (
              <p data-testid="confirm-mismatch" className="text-xs text-rose-300">
                {t.resetMismatch}
              </p>
            ) : null}
          </div>
          {error ? (
            <p
              role="alert"
              data-testid="auth-error"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200"
            >
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-lg bg-accent text-sm font-semibold text-bg disabled:opacity-60"
          >
            {busy ? t.working : t.resetSubmit}
          </button>
        </form>
      )}
    </div>
  );
}
