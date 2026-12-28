import { useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Lang } from "@/data/types";
import { RedirectToSignIn, UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useAtlas } from "@/lib/atlas-state";
import { normalizeEmail } from "@/lib/account-input";
import { useI18n } from "@/lib/i18n";
import {
  changeMyEmail,
  changeMyPassword,
  deleteMyAccount,
  exportMyData,
  getAccountState,
  listMySessions,
  revokeMySession,
  revokeOtherMySessions,
  setMyPassword,
  type AccountState,
} from "@/lib/account.functions";
import {
  getPersonalIcsInfo,
  getReminders,
  revokePersonalIcsToken,
  rotatePersonalIcsToken,
  saveReminderPreferences,
  testMyWebhook,
} from "@/lib/reminders.functions";
import {
  MAX_LEAD_DAYS,
  MIN_LEAD_DAYS,
  WEBHOOK_CHANNELS,
  type WebhookChannel,
} from "@/lib/reminders";
import { downloadText } from "@/lib/export";
import { signOut } from "@/lib/auth/client";
import { describeUserAgent } from "@/lib/auth/session-device";
import { PasswordChecklist, PasswordInput } from "@/components/password-field";
import { StarInvite, useStarInvite } from "@/components/star-invite";
import { cn } from "@/lib/cn";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";

export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) =>
    seoHead({
      page: "account",
      lang: langOf(match.search),
      path: "/account",
      origin: loaderData?.origin,
      robots: "noindex, nofollow",
    }),
  component: AccountPage,
});

/**
 * Account self-service.
 *
 * This page used to render a name, an email, a role, a count and a sign-out
 * button. Sign-up is open, so every reader who arrived had an account they
 * could not change the email on, set a password on, take data out of, or leave
 * — and a forgotten password was only recoverable by the operator.
 *
 * Every credential operation below goes through Better Auth's own endpoints
 * (see `auth/self-service.server.ts`); this file is the form layer.
 */
function AccountPage() {
  const { lang, t } = useI18n();
  const { user, isPending } = useCurrentUserState();
  const { ready, role, slugs } = useAtlas();
  const [gone, setGone] = useState(false);
  const state = useQuery({ queryKey: ["account-state"], queryFn: () => getAccountState() });

  if (isPending) return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  if (!user) return <RedirectToSignIn />;
  if (gone) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <div role="status" className="rounded-card border border-fg/10 bg-surface p-4">
          <p className="font-medium">{t.accountDeleted}</p>
        </div>
        <Link to="/" search={langSearch(lang)} className="inline-flex h-11 items-center text-sm font-medium text-accent">
          {t.navHome}
        </Link>
      </div>
    );
  }

  const data = state.data;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.navAccount}</h1>
        <p className="mt-2 text-sm text-muted">{t.accountLead}</p>
      </div>

      <section className="rounded-card border border-fg/10 bg-surface p-4">
        <p className="text-lg font-semibold">{user.displayName ?? t.displayName}</p>
        <p className="mt-1 break-all text-sm text-muted">{data?.email ?? user.primaryEmail}</p>
        <p className="mt-3 text-sm">
          {!ready || !role ? t.working : role === "admin" ? t.roleAdmin : t.roleUser}
          <span className="text-muted"> · {slugs.length} {t.navSaved}</span>
        </p>
        {data ? (
          <p className="mt-1 text-sm text-muted">
            {t.accountJoined} {data.createdAt.slice(0, 10)} ·{" "}
            {t.accountDataCount.replace(
              "{n}",
              String(data.favoriteCount + data.noteCount + data.feedbackCount),
            )}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-3">
          <Link to="/saved" search={langSearch(lang)} className="inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.navSaved}
          </Link>
          {role === "admin" ? (
            <Link to="/admin" search={langSearch(lang)} className="inline-flex h-11 items-center text-sm font-medium text-accent">
              {t.navAdmin}
            </Link>
          ) : null}
        </div>
      </section>

      <SecurityOverview data={data} />

      {/*
        The operator-side half of the forgotten-password problem. Telling the
        READER that no mail provider is configured would leak whether an account
        exists, so the state is surfaced here — to the signed-in account holder —
        and in the admin console.
      */}
      {data && !data.mailConfigured ? (
        <p role="status" data-testid="mail-warning" className="rounded-card border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          {t.accountNoMailNotice}
        </p>
      ) : null}

      <EmailCard current={data?.email ?? user.primaryEmail ?? ""} lang={lang} />
      <PasswordCard hasPassword={data?.hasPassword ?? true} lang={lang} />
      <SessionsCard />
      <ReminderSettingsCard lang={lang} />
      <PersonalIcsCard lang={lang} />
      <ExportCard lang={lang} />
      <DangerZoneCard onDeleted={() => setGone(true)} lang={lang} email={data?.email ?? user.primaryEmail ?? ""} />

      <div className="rounded-card border border-fg/10 bg-surface p-4">
        <UserButton />
      </div>
    </div>
  );
}

function SecurityOverview({ data }: { data: AccountState | undefined }) {
  const { t } = useI18n();
  const tiles = [
    {
      key: "email",
      label: t.email,
      value: data ? (data.emailVerified ? t.accountEmailVerified : t.accountEmailUnverified) : t.working,
      tone: data?.emailVerified ? "ok" : "warn",
    },
    {
      key: "password",
      label: t.accountPassword,
      value: data ? (data.hasPassword ? t.accountPasswordSet : t.accountPasswordNotSet) : t.working,
      tone: data?.hasPassword ? "ok" : "warn",
    },
    {
      key: "sessions",
      label: t.accountActiveSessions,
      value: data ? String(data.activeSessionCount) : t.working,
      tone: "neutral",
    },
    {
      key: "last-sign-in",
      label: t.accountLastSignIn,
      value: data
        ? data.lastSignInAt
          ? data.lastSignInAt.slice(0, 16)
          : t.accountNeverSignedIn
        : t.working,
      tone: "neutral",
    },
  ] as const;
  return (
    <section data-testid="security-overview" className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
      <h2 className="text-lg font-semibold">{t.accountSecurityTitle}</h2>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.key} className="min-w-0 rounded-lg border border-fg/10 bg-bg/60 p-3">
            <dt className="text-[11px] uppercase tracking-wide text-muted">{tile.label}</dt>
            <dd
              className={cn(
                "mt-1 break-words text-sm font-medium",
                tile.tone === "ok"
                  ? "text-emerald-300"
                  : tile.tone === "warn"
                    ? "text-amber-300"
                    : "text-fg",
              )}
            >
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Card({
  title,
  body,
  children,
  testId,
}: {
  title: string;
  body?: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <section data-testid={testId} className="space-y-3 rounded-card border border-fg/10 bg-surface p-4">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {body ? <p className="mt-1 text-sm text-muted">{body}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  ...input
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <input
        {...input}
        className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3 disabled:opacity-60"
      />
    </label>
  );
}

function Notice({ tone, text }: { tone: "ok" | "error"; text: string }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      data-testid={tone === "error" ? "form-error" : "form-ok"}
      className={cn("text-sm", tone === "error" ? "text-accent" : "text-muted")}
    >
      {text}
    </p>
  );
}

function EmailCard({ current, lang }: { current: string; lang: Lang }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [value, setValue] = useState("");
  const change = useMutation({
    mutationFn: () => changeMyEmail({ data: { newEmail: value } }),
    onSuccess: async () => {
      setValue("");
      await client.invalidateQueries({ queryKey: ["account-state"] });
    },
  });
  return (
    <Card title={t.accountEmail} testId="card-email">
      <p className="text-sm text-muted">{current}</p>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate();
        }}
      >
        <Field
          label={t.accountChangeEmail}
          name="newEmail"
          type="email"
          autoComplete="email"
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <button
          type="submit"
          disabled={change.isPending}
          className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60"
        >
          {change.isPending ? t.working : t.saveEmail}
        </button>
        {change.isSuccess ? <Notice tone="ok" text={t.accountEmailUpdated} /> : null}
        {change.isError ? (
          <Notice tone="error" text={errorText(change.error, t.saveEmailFailed)} />
        ) : null}
      </form>
      <p className="sr-only">{lang}</p>
    </Card>
  );
}

function PasswordCard({ hasPassword, lang }: { hasPassword: boolean; lang: Lang }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: () =>
      hasPassword
        ? changeMyPassword({ data: { currentPassword: current, newPassword: next } })
        : setMyPassword({ data: { newPassword: next } }),
    onSuccess: async () => {
      setCurrent("");
      setNext("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["account-state"] }),
        client.invalidateQueries({ queryKey: ["account-sessions"] }),
      ]);
    },
  });
  return (
    <Card
      title={hasPassword ? t.accountChangePassword : t.accountSetPassword}
      body={hasPassword ? undefined : t.accountSetPasswordBody}
      testId="card-password"
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate();
        }}
      >
        {hasPassword ? (
          <PasswordInput
            label={t.accountCurrentPassword}
            name="currentPassword"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            inputTestId="account-current-password"
          />
        ) : null}
        <PasswordInput
          label={t.accountNewPassword}
          name="newPassword"
          value={next}
          onChange={setNext}
          autoComplete="new-password"
          minLength={8}
          inputTestId="account-new-password"
        />
        {next ? <PasswordChecklist password={next} /> : null}
        <button
          type="submit"
          disabled={change.isPending}
          className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60"
        >
          {change.isPending ? t.working : t.savePassword}
        </button>
        {change.isSuccess ? <Notice tone="ok" text={t.accountPasswordUpdated} /> : null}
        {change.isError ? <Notice tone="error" text={errorText(change.error, t.savePasswordFailed)} /> : null}
      </form>
      <p className="sr-only">{lang}</p>
    </Card>
  );
}

function SessionsCard() {
  const { t } = useI18n();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["account-sessions"], queryFn: () => listMySessions() });
  const [notice, setNotice] = useState("");
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["account-sessions"] }),
      client.invalidateQueries({ queryKey: ["account-state"] }),
    ]);
  };
  const revoke = useMutation({
    mutationFn: (sessionId: string) => revokeMySession({ data: { sessionId } }),
    onSuccess: async () => {
      setNotice(t.accountSessionRevoked);
      await refresh();
    },
  });
  const revokeOthers = useMutation({
    mutationFn: () => revokeOtherMySessions(),
    onSuccess: async () => {
      setNotice(t.accountSessionsRevoked);
      await refresh();
    },
  });
  const sessions = query.data?.sessions ?? [];
  const otherCount = sessions.filter((session) => !session.isCurrent).length;
  return (
    <Card title={t.accountSessionsTitle} body={t.accountSessionsBody} testId="card-sessions">
      {query.isPending ? (
        <div className="h-20 animate-pulse rounded-lg border border-fg/10 bg-bg/50" />
      ) : query.isError ? (
        <Notice tone="error" text={errorText(query.error, t.actionFailed)} />
      ) : (
        <div className="space-y-3">
          {sessions.length > 0 ? (
            <ul className="space-y-2">
              {sessions.map((session) => (
                <li
                  key={session.id}
                  data-testid="account-session-row"
                  data-current={session.isCurrent ? "true" : "false"}
                  className="rounded-lg border border-fg/10 bg-bg/50 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        <span className="break-words">
                          {describeUserAgent(session.userAgent) ?? t.accountSessionUnknownDevice}
                        </span>
                        {session.isCurrent ? (
                          <span
                            data-testid="account-session-current"
                            className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                          >
                            {t.accountThisDevice}
                          </span>
                        ) : null}
                      </p>
                      <p className="break-all text-xs text-muted">IP {session.ipAddress ?? "—"}</p>
                      <p className="text-xs text-muted">
                        {t.accountSessionSignedIn} {session.createdAt.slice(0, 19)} · {t.accountSessionExpires}{" "}
                        {session.expiresAt.slice(0, 19)}
                      </p>
                    </div>
                    {!session.isCurrent ? (
                      <button
                        type="button"
                        data-testid="account-session-revoke"
                        disabled={revoke.isPending}
                        className="h-11 shrink-0 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200 disabled:opacity-40"
                        onClick={() => {
                          setNotice("");
                          revoke.mutate(session.id);
                        }}
                      >
                        {t.accountSessionRevoke}
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {otherCount > 0 ? (
            <button
              type="button"
              data-testid="account-sessions-revoke-others"
              disabled={revokeOthers.isPending}
              className="h-11 w-full rounded-lg border border-rose-500/40 px-3 text-sm font-medium text-rose-200 disabled:opacity-40"
              onClick={() => {
                setNotice("");
                revokeOthers.mutate();
              }}
            >
              {revokeOthers.isPending ? t.working : t.accountSessionsRevokeOthers}
            </button>
          ) : null}
          {notice ? (
            <p role="status" data-testid="session-notice" className="text-sm text-muted">
              {notice}
            </p>
          ) : null}
          {revoke.isError ? (
            <Notice tone="error" text={errorText(revoke.error, t.actionFailed)} />
          ) : null}
          {revokeOthers.isError ? (
            <Notice tone="error" text={errorText(revokeOthers.error, t.actionFailed)} />
          ) : null}
        </div>
      )}
    </Card>
  );
}

function ReminderSettingsCard({ lang }: { lang: Lang }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["reminders", lang], queryFn: () => getReminders() });
  const pref = query.data?.pref;
  const [draft, setDraft] = useState<null | typeof pref>(null);
  const current = draft ?? pref;
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookChannel, setWebhookChannel] = useState<WebhookChannel>("generic");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [webhookLoaded, setWebhookLoaded] = useState(false);

  useEffect(() => {
    if (!pref || webhookLoaded) return;
    setWebhookUrl(pref.webhookUrl);
    setWebhookChannel(pref.webhookChannel);
    setTelegramChatId(pref.telegramChatId);
    setWebhookLoaded(true);
  }, [pref, webhookLoaded]);

  const save = useMutation({
    mutationFn: (next: NonNullable<typeof pref>) => saveReminderPreferences({ data: next }),
    onSuccess: async () => {
      setDraft(null);
      await client.invalidateQueries({ queryKey: ["reminders"] });
    },
  });

  const saveWebhook = useMutation({
    mutationFn: () => {
      if (!current) throw new Error(t.actionFailed);
      return saveReminderPreferences({
        data: {
          ...current,
          webhookUrl: webhookUrl.trim(),
          webhookChannel,
          telegramChatId: telegramChatId.trim(),
        },
      });
    },
    onSuccess: async (saved) => {
      setWebhookUrl(saved.webhookUrl);
      setWebhookChannel(saved.webhookChannel);
      setTelegramChatId(saved.telegramChatId);
      await client.invalidateQueries({ queryKey: ["reminders"] });
    },
  });

  const testWebhook = useMutation({ mutationFn: () => testMyWebhook() });

  const update = (patch: Partial<NonNullable<typeof pref>>) => {
    if (!current) return;
    const next = { ...current, ...patch };
    setDraft(next);
    void save.mutateAsync(next).then(() => setDraft(null)).catch(() => undefined);
  };

  if (query.isPending) {
    return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }

  const testResult = testWebhook.data;

  return (
    <Card title={t.reminderSettings} body={t.remindersBody} testId="card-reminders">
      {current ? (
        <div className="space-y-3">
          <Toggle
            name="reminderEnabled"
            label={t.reminderEnabled}
            checked={current.enabled}
            onChange={(enabled) => update({ enabled })}
          />
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.reminderLeadDays}</span>
            <input
              name="leadDays"
              type="number"
              min={MIN_LEAD_DAYS}
              max={MAX_LEAD_DAYS}
              value={current.leadDays}
              onChange={(event) => update({ leadDays: Number(event.target.value) })}
              className="h-11 w-28 rounded-lg border border-fg/15 bg-surface px-3"
            />
          </label>
          <Toggle
            name="reminderFavoritesOnly"
            label={t.reminderFavoritesOnly}
            checked={current.favoritesOnly}
            onChange={(favoritesOnly) => update({ favoritesOnly })}
          />
          <Toggle
            name="reminderEmailDigest"
            label={t.reminderEmailDigest}
            checked={current.emailDigest}
            onChange={(emailDigest) => update({ emailDigest })}
            disabled={query.data?.mailConfigured === false}
          />
          {query.data?.mailConfigured === false ? (
            <p role="status" data-testid="reminder-no-mail" className="text-sm text-muted">
              {t.reminderNoMail}
            </p>
          ) : null}

          <div className="space-y-3 border-t border-fg/10 pt-3">
            <div>
              <h3 className="text-sm font-semibold">{t.webhookTitle}</h3>
              <p className="mt-1 text-xs text-muted">{t.webhookBody}</p>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{t.webhookChannel}</span>
              <select
                name="webhookChannel"
                value={webhookChannel}
                onChange={(event) => setWebhookChannel(event.target.value as WebhookChannel)}
                className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3"
              >
                {WEBHOOK_CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>
                    {channel === "generic"
                      ? t.webhookChannelGeneric
                      : channel === "bark"
                        ? t.webhookChannelBark
                        : channel === "feishu"
                          ? t.webhookChannelFeishu
                          : t.webhookChannelTelegram}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{t.webhookUrl}</span>
              <input
                name="webhookUrl"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://"
                value={webhookUrl}
                onChange={(event) => setWebhookUrl(event.target.value)}
                className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3"
              />
              <span className="mt-1 block text-xs text-muted">{t.webhookUrlHint}</span>
            </label>
            {webhookChannel === "telegram" ? (
              <label className="block text-sm">
                <span className="mb-1 block font-medium">{t.webhookTelegramChatId}</span>
                <input
                  name="telegramChatId"
                  autoComplete="off"
                  value={telegramChatId}
                  onChange={(event) => setTelegramChatId(event.target.value)}
                  className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3"
                />
              </label>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saveWebhook.isPending}
                onClick={() => saveWebhook.mutate()}
                className="h-11 rounded-lg border border-fg/15 px-4 text-sm font-medium disabled:opacity-60"
              >
                {saveWebhook.isPending ? t.working : t.webhookSave}
              </button>
              <button
                type="button"
                disabled={testWebhook.isPending || !webhookUrl.trim()}
                onClick={() => testWebhook.mutate()}
                className="h-11 rounded-lg border border-accent/50 px-4 text-sm font-medium text-accent disabled:opacity-50"
              >
                {testWebhook.isPending ? t.working : t.webhookTest}
              </button>
            </div>
            {saveWebhook.isSuccess ? <Notice tone="ok" text={t.webhookSaved} /> : null}
            {saveWebhook.isError ? (
              <Notice tone="error" text={errorText(saveWebhook.error, t.actionFailed)} />
            ) : null}
            {testResult ? (
              testResult.ok ? (
                <Notice tone="ok" text={t.webhookTestOk} />
              ) : (
                <Notice
                  tone="error"
                  text={testResult.reason === "not-configured" ? t.webhookTestNoConfig : t.webhookTestFailed}
                />
              )
            ) : null}
            {testWebhook.isError ? <Notice tone="error" text={t.webhookTestFailed} /> : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function PersonalIcsCard({ lang }: { lang: Lang }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const infoQuery = useQuery({ queryKey: ["personal-ics"], queryFn: () => getPersonalIcsInfo() });
  const [issued, setIssued] = useState<{ token: string; prefix: string; createdAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState<string | null>(null);
  const star = useStarInvite();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const rotate = useMutation({
    mutationFn: () => rotatePersonalIcsToken(),
    onSuccess: async (result) => {
      setIssued(result);
      setCopied(false);
      await client.invalidateQueries({ queryKey: ["personal-ics"] });
    },
  });
  const revoke = useMutation({
    mutationFn: () => revokePersonalIcsToken(),
    onSuccess: async () => {
      setIssued(null);
      setCopied(false);
      await client.invalidateQueries({ queryKey: ["personal-ics"] });
    },
  });

  const info = issued ?? infoQuery.data ?? null;
  const path = issued
    ? `/api/ics?${new URLSearchParams({ token: issued.token, lang }).toString()}`
    : null;
  const fullUrl = path ? (origin ? `${origin}${path}` : path) : null;
  const error = rotate.error ?? revoke.error;

  const copy = async () => {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      star.notify();
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card title={t.icsTokenTitle} body={t.icsTokenBody} testId="card-personal-ics">
      {info ? (
        <div className="space-y-1 text-sm">
          <p data-testid="ics-token-prefix" className="font-mono text-xs text-muted">
            {t.icsTokenCurrentPrefix.replace("{n}", info.prefix)}
          </p>
          <p className="text-xs text-muted">
            {t.icsTokenCreated.replace("{n}", info.createdAt.slice(0, 10))}
          </p>
        </div>
      ) : null}
      {issued && fullUrl ? (
        <div className="space-y-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.icsTokenUrlLabel}</span>
            <input
              readOnly
              data-testid="ics-token-url"
              value={fullUrl}
              className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3 font-mono text-xs"
            />
          </label>
          <button
            type="button"
            onClick={() => void copy()}
            className="h-11 rounded-lg border border-fg/15 px-4 text-sm font-medium"
          >
            {copied ? t.icsTokenCopied : t.icsTokenCopy}
          </button>
          <StarInvite invite={star} className="mt-3" />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={rotate.isPending}
          onClick={() => rotate.mutate()}
          className="h-11 rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60"
        >
          {rotate.isPending ? t.working : info ? t.icsTokenRotate : t.icsTokenGenerate}
        </button>
        {info ? (
          <button
            type="button"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate()}
            className="h-11 rounded-lg border border-red-500/40 px-4 text-sm font-medium text-red-600 disabled:opacity-60 dark:text-red-400"
          >
            {revoke.isPending ? t.working : t.icsTokenRevoke}
          </button>
        ) : null}
      </div>
      {info ? <p className="text-xs text-muted">{t.icsTokenRotateWarn}</p> : null}
      {error ? <Notice tone="error" text={errorText(error, t.actionFailed)} /> : null}
      <p className="sr-only">{lang}</p>
    </Card>
  );
}

function Toggle({
  name,
  label,
  checked,
  onChange,
  disabled,
}: {
  name: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-5 w-5 accent-[var(--color-accent)] disabled:opacity-50"
      />
      <span>{label}</span>
    </label>
  );
}

function ExportCard({ lang }: { lang: Lang }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  const download = useMutation({
    mutationFn: () => exportMyData(),
    onSuccess: (payload) => {
      const name = `contest-atlas-account-${new Date().toISOString().slice(0, 10)}.json`;
      downloadText(name, "application/json", `${JSON.stringify(payload, null, 2)}\n`);
      setDone(true);
    },
  });
  return (
    <Card title={t.accountExportTitle} body={t.accountExportBody} testId="card-export">
      <button
        type="button"
        disabled={download.isPending}
        onClick={() => download.mutate()}
        className="h-11 w-full cursor-pointer rounded-lg border border-fg/20 text-sm font-medium disabled:opacity-60"
      >
        {download.isPending ? t.working : t.accountExportData}
      </button>
      {done ? <Notice tone="ok" text={t.accountExported} /> : null}
      {download.isError ? <Notice tone="error" text={t.accountExportFailed} /> : null}
      <p className="sr-only">{lang}</p>
    </Card>
  );
}

function DangerZoneCard({ onDeleted, lang, email }: { onDeleted: () => void; lang: Lang; email: string }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState("");
  const remove = useMutation({
    mutationFn: () => deleteMyAccount({ data: { confirm } }),
    onSuccess: () => {
      void signOut().catch(() => undefined);
      onDeleted();
    },
  });
  return (
    <section
      data-testid="card-danger"
      className="space-y-3 rounded-card border border-red-500/40 bg-red-500/5 p-4"
    >
      <div>
        <h2 className="text-lg font-semibold text-red-600 dark:text-red-400">{t.accountDangerTitle}</h2>
        <p className="mt-1 text-sm text-muted">{t.accountDangerBody}</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          remove.mutate();
        }}
      >
        <div className="space-y-1">
          <p className="text-xs text-muted">
            <span className="font-mono">{email}</span>
          </p>
          <Field
            label={t.accountDeleteConfirm}
            name="deleteConfirm"
            type="email"
            autoComplete="off"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </div>
        <button
          type="submit"
          disabled={
            remove.isPending ||
            email.trim() === "" ||
            normalizeEmail(confirm) !== normalizeEmail(email)
          }
          className="h-11 w-full cursor-pointer rounded-lg bg-red-600 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {remove.isPending ? t.working : t.accountDelete}
        </button>
        {remove.isError ? <Notice tone="error" text={errorText(remove.error, t.accountDeleteFailed)} /> : null}
      </form>
      <p className="sr-only">{lang}</p>
    </section>
  );
}

/**
 * Server function errors arrive as `Error`, and the message is already a
 * bilingual, user-facing string (see `describeSelfServiceError`). Rendering
 * `err.message` is therefore the intended behaviour; the fallback covers the
 * case where the failure happened before the handler could shape it.
 */
function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
