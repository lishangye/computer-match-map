import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import type { Lang } from "@/data/types";
import { MIN_PASSWORD_LENGTH } from "@/lib/account-input";
import { GROK_PROVIDERS, authClient, grokAuthEnabled, signIn } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useI18n } from "@/lib/i18n";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) => seoHead({ page: "login", lang: langOf(match.search), path: "/login", origin: loaderData?.origin }),
  component: LoginPage,
});

function LoginPage() {
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    // Sign-up must meet the same floor as the server; sign-in stays open to
    // existing accounts whose password predates it (e.g. the dev bootstrap admin).
    if (mode === "up" && password.length < MIN_PASSWORD_LENGTH) {
      setError(t.passwordHint);
      return;
    }
    setBusy(true);
    const run =
      mode === "up"
        ? authClient.signUp.email({ email: email.trim(), password, name: name.trim() || email.trim() })
        : authClient.signIn.email({ email: email.trim(), password });
    void run
      .then(async (result) => {
        if (result.error) {
          const raw = result.error.message ?? t.authError;
          setError(/invalid email/i.test(raw)
            ? "请使用完整邮箱（引导管理员邮箱见项目文档，不在页面上公开）"
            : raw);
          return;
        }
        const token = result.data && "token" in result.data ? result.data.token : undefined;
        if (token) {
          try {
            window.sessionStorage.setItem("grok-auth.bearer-token", token);
          } catch {
            /* storage unavailable */
          }
        }
        await authClient.getSession();
        await navigate({ to: "/account", search: { lang } });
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

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{mode === "up" ? t.registerTitle : t.loginTitle}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t.loginLead}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 rounded-card border border-fg/10 bg-surface p-1">
        <button
          type="button"
          onClick={() => setMode("in")}
          className={mode === "in" ? "h-11 rounded-lg bg-accent text-sm font-medium text-bg" : "h-11 rounded-lg text-sm text-muted"}
        >
          {t.signIn}
        </button>
        <button
          type="button"
          onClick={() => setMode("up")}
          className={mode === "up" ? "h-11 rounded-lg bg-accent text-sm font-medium text-bg" : "h-11 rounded-lg text-sm text-muted"}
        >
          {t.signUp}
        </button>
      </div>
      <form onSubmit={onSubmit} className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
        {mode === "up" ? (
          <Field label={t.displayName} value={name} onChange={setName} autoComplete="name" />
        ) : null}
        <Field label={t.email} value={email} onChange={setEmail} type="email" autoComplete="username" placeholder="admin@example.com" />
        <Field
          label={t.password}
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete={mode === "up" ? "new-password" : "current-password"}
        />
        <p className="text-xs text-muted">{t.passwordHint}</p>
        {mode === "up" ? <p className="text-xs text-muted">{t.firstAdmin}</p> : null}
        {error ? <p className="text-sm text-accent">{error}</p> : null}
        <button type="submit" disabled={busy} className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60">
          {busy ? t.working : mode === "up" ? t.signUp : t.signIn}
        </button>
        {mode === "in" ? (
          <Link
            to="/forgot-password"
            search={{ lang }}
            className="inline-flex h-9 items-center justify-center text-sm text-muted hover:text-fg"
          >
            {t.forgotTitle}
          </Link>
        ) : null}
      </form>
      {grokAuthEnabled ? (
        <div className="space-y-2">
          {GROK_PROVIDERS.map((provider) => (
            <button
              key={provider.providerId}
              type="button"
              className="h-11 w-full rounded-lg border border-fg/15 text-sm font-medium"
              onClick={() => {
                setError("");
                void signIn(provider.providerId, { callbackURL: `/?lang=${lang}` }).catch(() => setError(t.authError));
              }}
            >
              {t.continueWith} {provider.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete: string;
  placeholder?: string;
}) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <input
        required={type !== "text"}
        type={type}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
      />
    </label>
  );
}
