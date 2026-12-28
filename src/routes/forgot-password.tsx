import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import type { Lang } from "@/data/types";
import { authClient } from "@/lib/auth/client";
import { buildResetPasswordRedirectUrl } from "@/lib/auth/reset-redirect";
import { authErrorMessageKey } from "@/lib/auth/security";
import { forgotPasswordMailView, parseMailStatus, type MailConfigured } from "@/lib/mail-status";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/forgot-password")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) =>
    seoHead({
      page: "forgotPassword",
      lang: langOf(match.search),
      path: "/forgot-password",
      origin: loaderData?.origin,
      robots: "noindex, nofollow",
    }),
  component: ForgotPassword,
});

/**
 * Step 1 of password recovery: ask for the account email.
 *
 * The response is deliberately identical whether or not the address exists —
 * saying "no such account" turns this form into an account-enumeration oracle.
 * Whether the mail actually left the building is a separate question, answered
 * by the copy below rather than by the endpoint. The mail-status probe runs on
 * mount so a deployment with no mail provider can say so before the visitor
 * submits the form, not only after waiting for a message that will never come.
 */
function ForgotPassword() {
  const { lang, t } = useI18n();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  // null = not known yet. Unknown is not the same as "no mail service", so a
  // failed probe keeps the generic wording instead of asserting something we
  // could not check.
  const [mailOn, setMailOn] = useState<MailConfigured>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/mail-status")
      .then((res) => res.json())
      .then((body) => {
        if (!cancelled) setMailOn(parseMailStatus(body));
      })
      .catch(() => {
        if (!cancelled) setMailOn(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const mailView = forgotPasswordMailView(mailOn, sent);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const redirectTo = buildResetPasswordRedirectUrl(window.location.origin, lang);
      const { error: err } = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo,
      });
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
        setSent(true);
      }
    } catch {
      setError(t.authError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
          <KeyRound className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t.forgotTitle}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t.forgotLead}</p>
        </div>
      </div>

      {mailView.showPreSubmitNotice ? (
        <div
          role="alert"
          data-testid="forgot-mail-warning"
          className="rounded-card border border-amber-500/40 bg-amber-500/5 p-4 text-sm leading-relaxed"
        >
          {t.forgotNoMailNotice}
        </div>
      ) : null}

      {sent ? (
        <div className="space-y-3 rounded-card border border-fg/10 bg-surface p-5 sm:p-6">
          <p className="text-sm leading-relaxed">{t.forgotSent}</p>
          {/* Only claim "no mail service" when that was actually checked. On a
              deployment that has one, saying otherwise would be a lie. */}
          {mailView.showSentNoMail ? (
            <p className="text-xs leading-relaxed text-muted">{t.forgotNoMail}</p>
          ) : null}
          {mailView.showSentSpam ? (
            <p className="text-xs leading-relaxed text-muted">{t.forgotSpam}</p>
          ) : null}
          <Link to="/login" search={langSearch(lang)} className="inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.backToLogin}
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4 rounded-card border border-fg/10 bg-surface p-5 sm:p-6">
          <label className="block text-xs font-medium text-muted">
            {t.email}
            <input
              required
              type="email"
              name="email"
              value={email}
              placeholder="you@example.com"
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg placeholder:text-muted/70 focus:border-accent/60"
            />
          </label>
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
            {busy ? t.working : t.forgotSubmit}
          </button>
          <Link
            to="/login"
            search={langSearch(lang)}
            className="inline-flex min-h-11 items-center justify-center text-sm text-muted hover:text-fg"
          >
            {t.backToLogin}
          </Link>
        </form>
      )}
    </div>
  );
}
