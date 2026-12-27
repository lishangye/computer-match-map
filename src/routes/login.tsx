import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import type { Lang } from "@/data/types";
import { isValidEmail, normalizeEmail } from "@/lib/account-input";
import { authClient } from "@/lib/auth/client";
import { safeRedirectPath } from "@/lib/auth/safe-redirect";
import {
  authErrorMessageKey,
  evaluatePasswordPolicy,
  passwordPolicyMessageKey,
} from "@/lib/auth/security";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { PasswordChecklist, PasswordInput } from "@/components/password-field";
import { useI18n } from "@/lib/i18n";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";

type LoginSearch = {
  lang?: Lang;
  next?: string;
  redirect?: string;
  mode?: "up";
};

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
    next: typeof search.next === "string" ? search.next : undefined,
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
    mode: search.mode === "up" || search.mode === "signup" ? "up" : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) =>
    seoHead({ page: "login", lang: langOf(match.search), path: "/login", origin: loaderData?.origin }),
  component: LoginPage,
});

type AuthErrorLike = {
  status?: number;
  code?: string;
  message?: string;
  retryAfter?: number;
};

function LoginPage() {
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const { mode: modeParam, next, redirect } = Route.useSearch();
  const [mode, setMode] = useState<"in" | "up">(modeParam === "up" ? "up" : "in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [retryLeft, setRetryLeft] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (modeParam === "up") setMode("up");
  }, [modeParam]);

  useEffect(() => {
    if (retryLeft <= 0) return;
    const timer = window.setInterval(() => {
      setRetryLeft((current) => (current > 1 ? current - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryLeft]);

  const mismatch = mode === "up" && confirm.length > 0 && confirm !== password;

  const switchMode = (nextMode: "in" | "up") => {
    setMode(nextMode);
    setError("");
    setRetryLeft(0);
  };

  const fail = (errorLike: AuthErrorLike | null | undefined, isSignUp: boolean) => {
    const key = authErrorMessageKey(errorLike?.status, errorLike?.code, errorLike?.message);
    if (key === "authTooManyAttempts") {
      const retry =
        typeof errorLike?.retryAfter === "number" && errorLike.retryAfter > 0
          ? Math.ceil(errorLike.retryAfter)
          : 60;
      setRetryLeft(retry);
      setError(t.authTooManyAttempts.replace("{n}", String(retry)));
      return;
    }
    if (isSignUp && key === "authInvalidCredentials") {
      setError(t.authSignUpFailed);
      return;
    }
    setError(t[key]);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setRetryLeft(0);
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) {
      setError(t.loginInvalidEmail);
      return;
    }
    if (mode === "up") {
      const policy = evaluatePasswordPolicy(password, cleanEmail);
      if (!policy.ok) {
        setError(t[passwordPolicyMessageKey(policy.code)]);
        return;
      }
      if (password !== confirm) {
        setError(t.confirmMismatch);
        return;
      }
    }
    setBusy(true);
    const run =
      mode === "up"
        ? authClient.signUp.email({
            email: cleanEmail,
            password,
            name: name.trim() || cleanEmail,
          })
        : authClient.signIn.email({ email: cleanEmail, password });
    void run
      .then(async (result) => {
        if (result.error) {
          fail(result.error as AuthErrorLike, mode === "up");
          return;
        }
        await authClient.getSession();
        const destination = safeRedirectPath(next ?? redirect, "/account");
        const target = new URL(destination, window.location.origin);
        if (lang && !target.searchParams.has("lang")) target.searchParams.set("lang", lang);
        await navigate({ href: `${target.pathname}${target.search}${target.hash}` });
      })
      .catch(() => setError(t.authError))
      .finally(() => setBusy(false));
  };

  if (isPending) {
    return <div className="mx-auto h-64 max-w-md animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }

  if (user) {
    return (
      <div className="mx-auto max-w-md rounded-card border border-fg/10 bg-surface p-6">
        <h1 className="text-2xl font-semibold">{t.alreadyIn}</h1>
        <p className="mt-2 text-sm text-muted">{user.displayName ?? user.primaryEmail}</p>
        <Link to="/account" search={{ lang }} className="mt-4 inline-flex h-11 items-center text-sm font-medium text-accent">
          {t.goAccount}
        </Link>
      </div>
    );
  }

  const errorText = retryLeft > 0 ? t.authTooManyAttempts.replace("{n}", String(retryLeft)) : error;

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-5 md:grid-cols-[1.05fr_1fr] md:items-start md:gap-8">
      {/* On mobile the form comes first; on desktop the value card sits left. */}
      <aside className="order-2 space-y-5 rounded-card border border-fg/10 bg-gradient-to-br from-surface to-bg p-6 md:order-1 md:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
          <ShieldCheck className="size-4" aria-hidden="true" />
          {t.siteName}
        </div>
        <div>
          <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">{t.authBrandTitle}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t.authBrandLead}</p>
        </div>
        <ul className="space-y-3 text-sm">
          {[t.loginValueSync, t.loginValueTeams, t.loginValuePrivacy].map((line) => (
            <li key={line} className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
              <span className="leading-relaxed text-fg/90">{line}</span>
            </li>
          ))}
        </ul>
        <p className="border-t border-fg/10 pt-4 text-xs leading-relaxed text-muted">{t.loginFootnote}</p>
      </aside>

      <section className="order-1 rounded-card border border-fg/10 bg-surface p-4 shadow-2xl shadow-black/20 sm:p-6 md:order-2">
        <div className="mb-4">
          <h1 className="text-2xl font-semibold tracking-tight">
            {mode === "up" ? t.registerTitle : t.loginTitle}
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t.loginLead}</p>
        </div>

        <div aria-label={t.loginTitle} className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-fg/10 bg-bg p-1">
          <button
            type="button"
            aria-pressed={mode === "in"}
            onClick={() => switchMode("in")}
            className={
              mode === "in"
                ? "h-11 rounded-lg bg-accent text-sm font-semibold text-bg"
                : "h-11 rounded-lg text-sm font-medium text-muted hover:text-fg"
            }
          >
            {t.signIn}
          </button>
          <button
            type="button"
            aria-pressed={mode === "up"}
            onClick={() => switchMode("up")}
            className={
              mode === "up"
                ? "h-11 rounded-lg bg-accent text-sm font-semibold text-bg"
                : "h-11 rounded-lg text-sm font-medium text-muted hover:text-fg"
            }
          >
            {t.signUp}
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {mode === "up" ? (
            <label className="block text-xs font-medium text-muted">
              {t.displayName}
              <input
                type="text"
                name="name"
                value={name}
                autoComplete="name"
                maxLength={80}
                placeholder={t.displayName}
                onChange={(event) => setName(event.target.value)}
                className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg placeholder:text-muted/70 focus:border-accent/60"
              />
            </label>
          ) : null}

          <label className="block text-xs font-medium text-muted">
            {t.email}
            <input
              type="email"
              name="email"
              required
              value={email}
              autoComplete={mode === "up" ? "email" : "username"}
              placeholder="you@example.com"
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg placeholder:text-muted/70 focus:border-accent/60"
            />
          </label>

          {mode === "in" ? (
            <>
              <PasswordInput
                label={t.password}
                name="password"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                inputTestId="login-password"
              />
              <div className="flex justify-end">
                <Link
                  to="/forgot-password"
                  search={{ lang }}
                  className="inline-flex min-h-11 items-center text-sm text-muted hover:text-fg"
                >
                  {t.forgotTitle}
                </Link>
              </div>
            </>
          ) : (
            <>
              <PasswordInput
                label={t.password}
                name="password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                inputTestId="signup-password"
              />
              <PasswordChecklist password={password} email={email} />
              <div className="space-y-1">
                <PasswordInput
                  label={t.confirmPassword}
                  name="confirmPassword"
                  value={confirm}
                  onChange={setConfirm}
                  autoComplete="new-password"
                  inputTestId="signup-confirm"
                />
                {mismatch ? (
                  <p data-testid="confirm-mismatch" className="text-xs text-rose-300">
                    {t.confirmMismatch}
                  </p>
                ) : null}
              </div>
            </>
          )}

          {errorText ? (
            <p
              role="alert"
              data-testid="auth-error"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200"
            >
              {errorText}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-lg bg-accent text-sm font-semibold text-bg disabled:opacity-60"
          >
            {busy ? t.working : mode === "up" ? t.signUp : t.signIn}
          </button>
        </form>

        {mode === "in" ? (
          <p className="mt-4 text-center text-xs text-muted">{t.loginFootnote}</p>
        ) : (
          <p className="mt-4 text-center text-xs text-muted">{t.loginFootnote}</p>
        )}
      </section>
    </div>
  );
}
