import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import type { Lang } from "@/data/types";
import { authClient } from "@/lib/auth/client";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/forgot-password")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) => seoHead({ page: "forgotPassword", lang: langOf(match.search), path: "/forgot-password", origin: loaderData?.origin }),
  component: ForgotPassword,
});

/**
 * Step 1 of password recovery: ask for the account email.
 *
 * The response is deliberately identical whether or not the address exists —
 * saying "no such account" turns this form into an account-enumeration oracle.
 * Whether the mail actually left the building is a separate question, answered
 * by the copy below rather than by the endpoint.
 */
function ForgotPassword() {
  const { lang, t } = useI18n();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  // null = not known yet. Only set once the confirmation is on screen, so this
  // request never competes with the submit for the network.
  const [mailOn, setMailOn] = useState<boolean | null>(null);

  useEffect(() => {
    if (!sent || mailOn !== null) return;
    let cancelled = false;
    void fetch("/api/mail-status")
      .then((res) => res.json())
      .then((body) => {
        if (!cancelled) setMailOn(body?.data?.configured === true);
      })
      .catch(() => {
        // Unknown is not the same as "no mail service"; staying null keeps the
        // generic wording rather than asserting something we could not check.
        if (!cancelled) setMailOn(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sent, mailOn]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error: err } = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo,
      });
      if (err) setError(err.message ?? t.authError);
      else setSent(true);
    } catch {
      setError(t.authError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.forgotTitle}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t.forgotLead}</p>
      </div>

      {sent ? (
        <div className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
          <p className="text-sm leading-relaxed">{t.forgotSent}</p>
          {/* Only claim "no mail service" when that was actually checked. On a
              deployment that has one, saying otherwise would be a lie. */}
          {mailOn === false ? (
            <p className="text-xs leading-relaxed text-muted">{t.forgotNoMail}</p>
          ) : null}
          {mailOn === true ? (
            <p className="text-xs leading-relaxed text-muted">{t.forgotSpam}</p>
          ) : null}
          <Link to="/login" search={{ lang }} className="inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.backToLogin}
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
          <label className="block text-xs text-muted">
            {t.email}
            <input
              required
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
            />
          </label>
          <p className="text-xs text-muted">{t.passwordHint}</p>
          {error ? <p className="text-sm text-accent">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60"
          >
            {busy ? t.working : t.forgotSubmit}
          </button>
          <Link to="/login" search={{ lang }} className="inline-flex h-11 items-center text-sm text-muted">
            {t.backToLogin}
          </Link>
        </form>
      )}
    </div>
  );
}
