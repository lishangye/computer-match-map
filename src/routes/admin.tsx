import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { getContest } from "@/data/contests";
import type { Lang } from "@/data/types";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { adminOverview, createNotice, deleteNotice, setUserRole, type AdminOverview } from "@/lib/atlas.functions";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/admin")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  component: AdminPage,
});

const emptyForm = { titleZh: "", titleEn: "", bodyZh: "", bodyEn: "" };

function AdminPage() {
  const { lang, t } = useI18n();
  const { user, isPending } = useCurrentUserState();
  const { ready, role } = useAtlas();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const reload = () => {
    setError("");
    return adminOverview()
      .then(setData)
      .catch((err: unknown) => {
        setData(null);
        const message = err instanceof Error ? err.message : "";
        setError(message === "Forbidden" ? t.adminForbidden : t.authError);
      });
  };

  useEffect(() => {
    if (isPending || !user || !ready || role !== "admin") return;
    void reload();
    // reload closes over the latest dictionary; role/user is the real trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPending, ready, role, user]);

  if (isPending || (user && !ready)) {
    return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }
  if (!user) return <RedirectToSignIn />;
  if (role !== "admin") {
    return (
      <div className="rounded-card border border-fg/10 bg-surface px-6 py-12">
        <h1 className="text-2xl font-semibold">{t.navAdmin}</h1>
        <p className="mt-2 text-sm text-muted">{t.adminForbidden}</p>
      </div>
    );
  }

  const onPublish = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    void createNotice({ data: form })
      .then(() => {
        setForm(emptyForm);
        return reload();
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "";
        setError(message === "Missing fields" ? t.missingFields : t.authError);
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.navAdmin}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{t.adminLead}</p>
      </div>
      {error ? <p className="text-sm text-accent">{error}</p> : null}

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{t.users}</h2>
        <ul className="space-y-2">
          {(data?.users ?? []).map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-fg/10 bg-surface px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{row.name}</p>
                <p className="truncate text-sm text-muted">{row.email}</p>
                <p className="text-xs text-muted">{row.role === "admin" ? t.roleAdmin : t.roleUser}</p>
              </div>
              <button
                type="button"
                className="h-11 rounded-lg border border-fg/15 px-3 text-sm"
                onClick={() => {
                  const next = row.role === "admin" ? "user" : "admin";
                  void setUserRole({ data: { userId: row.id, role: next } })
                    .then(() => reload())
                    .catch((err: unknown) => {
                      const message = err instanceof Error ? err.message : "";
                      setError(message === "Last admin" ? t.lastAdmin : t.authError);
                    });
                }}
              >
                {row.role === "admin" ? t.makeUser : t.makeAdmin}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{t.notices}</h2>
        <form onSubmit={onPublish} className="grid gap-3 rounded-card border border-fg/10 bg-surface p-4 sm:grid-cols-2">
          <Field label={t.noticeTitleZh} value={form.titleZh} onChange={(titleZh) => setForm({ ...form, titleZh })} />
          <Field label={t.noticeTitleEn} value={form.titleEn} onChange={(titleEn) => setForm({ ...form, titleEn })} />
          <Area label={t.noticeBodyZh} value={form.bodyZh} onChange={(bodyZh) => setForm({ ...form, bodyZh })} />
          <Area label={t.noticeBodyEn} value={form.bodyEn} onChange={(bodyEn) => setForm({ ...form, bodyEn })} />
          <button type="submit" disabled={busy} className="h-11 rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60 sm:col-span-2">
            {busy ? t.working : t.publish}
          </button>
        </form>
        {data && data.notices.length === 0 ? <p className="text-sm text-muted">{t.noNotices}</p> : null}
        <ul className="space-y-2">
          {(data?.notices ?? []).map((notice) => (
            <li key={notice.id} className="rounded-card border border-fg/10 bg-surface px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{lang === "zh" ? notice.titleZh : notice.titleEn}</p>
                  <p className="mt-1 text-sm text-muted">{lang === "zh" ? notice.bodyZh : notice.bodyEn}</p>
                </div>
                <button
                  type="button"
                  className="h-11 shrink-0 rounded-lg border border-fg/15 px-3 text-sm"
                  onClick={() => {
                    void deleteNotice({ data: notice.id }).then(() => reload());
                  }}
                >
                  {t.remove}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{t.favoriteRank}</h2>
        {data && data.ranks.length === 0 ? <p className="text-sm text-muted">{t.noFavoritesYet}</p> : null}
        <ul className="space-y-2">
          {(data?.ranks ?? []).map((rank) => {
            const contest = getContest(rank.slug);
            const name = contest ? (lang === "zh" ? contest.short_zh : contest.short_en) : rank.slug;
            return (
              <li key={rank.slug} className="flex items-center justify-between rounded-card border border-fg/10 bg-surface px-4 py-3">
                <span className="font-medium">{name}</span>
                <span className="text-sm tabular-nums text-muted">{rank.count}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
      />
    </label>
  );
}

function Area({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 min-h-24 w-full rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg"
      />
    </label>
  );
}
