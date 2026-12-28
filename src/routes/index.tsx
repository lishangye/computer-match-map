import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import type { ContestStatus, Lang } from "@/data/types";
import { ContestCard } from "@/components/contest-card";
import { ReminderPanel } from "@/components/reminder-panel";
import { SubscribeBar } from "@/components/subscribe-bar";
import { ClosingSoonStrip } from "@/components/closing-soon-strip";
import { QuickFilterPills } from "@/components/quick-filter-pills";
import { listNotices, type NoticeRow } from "@/lib/atlas.functions";
import { contestsInMonth, publicContests, statusOf, todayISO } from "@/lib/contest";
import { catalogKpis, closingSoonStrip } from "@/lib/closing-soon";
import { formatPrizeUsd } from "@/lib/prize";
import { langOf, seoHead, websiteJsonLd } from "@/lib/seo";
import { langSearch } from "@/lib/site";
import { seoOriginLoader } from "@/lib/seo-loader";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/**
 * One notice.
 *
 * Severity and pinning are rendered, not just stored: without a visual
 * difference, a "critical" warning and a routine note look identical, which is
 * the same reason the lifecycle columns exist in the first place. The anchor id
 * is what the RSS/Atom items link to, so the two must not drift.
 */
function NoticeItem({ notice, lang }: { notice: NoticeRow; lang: Lang }) {
  const { t } = useI18n();
  const severityLabel =
    notice.severity === "critical" ? t.noticeSeverityCritical : notice.severity === "warning" ? t.noticeSeverityWarning : null;
  return (
    <li
      id={`notice-${notice.id}`}
      data-severity={notice.severity}
      className={cn(
        "rounded-card border px-4 py-3",
        notice.severity === "critical"
          ? "border-red-500/40 bg-red-500/5"
          : notice.severity === "warning"
            ? "border-amber-500/40 bg-amber-500/5"
            : "border-fg/10 bg-surface",
      )}
    >
      <p className="font-medium">
        {notice.pinned ? <span className="mr-2 text-accent">📌</span> : null}
        {lang === "zh" ? notice.titleZh : notice.titleEn}
        {severityLabel ? <span className="ml-2 text-xs text-muted">· {severityLabel}</span> : null}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        {lang === "zh" ? notice.bodyZh : notice.bodyEn}
      </p>
    </li>
  );
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: async (): Promise<{ notices: NoticeRow[]; origin: string }> => {
    try {
      return { notices: await listNotices({ data: { limit: 12 } }), ...(await seoOriginLoader()) };
    } catch {
      return { notices: [], ...(await seoOriginLoader()) };
    }
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    return seoHead({
      page: "home",
      lang,
      path: "/",
      origin,
      jsonLd: websiteJsonLd(lang, origin),
      // Public Search Console URL-prefix verification token for
      // https://atlas.ztyrlsy.site/. Rendered in SSR HTML for both languages
      // from the home route only; never injected by client JavaScript.
      extraMeta: [
        {
          name: "google-site-verification",
          content: "485HL1yNWUFaMB10KULZ2o8w4y8jVtviQRqeGZ4LeiY",
        },
      ],
    });
  },
  component: Home,
});

const buckets: ContestStatus[] = ["open", "upcoming", "ongoing"];

function Home() {
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { catalog, hiddenSlugs } = useAtlas();
  const today = todayISO();
  const publicCatalog = publicContests(
    catalog.filter((contest) => !hiddenSlugs.includes(contest.slug)),
    today,
  );
  const { notices, origin } = Route.useLoaderData();
  const year = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const [month, setMonth] = useState<number | null>(currentMonth);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");

  const onHomeSearch = (event: FormEvent) => {
    event.preventDefault();
    void navigate({
      to: "/contest",
      search: { q: query.trim() || undefined, ...langSearch(lang) },
    });
  };

  const kpis = catalogKpis(publicCatalog, today);
  const closing = closingSoonStrip(publicCatalog, today);
  const monthContests = contestsInMonth(publicCatalog, year, currentMonth);
  const periodic = publicCatalog.filter((contest) => contest.periodic);
  const visible = showAll
    ? publicCatalog.filter((contest) => contest.featured)
    : month === null
      ? publicCatalog.filter((contest) => contest.featured)
      : contestsInMonth(publicCatalog, year, month);

  return (
    <div className="space-y-8">
      <section className="grid gap-6 rounded-card border border-fg/10 bg-surface p-6 sm:grid-cols-[1.4fr_0.8fr] sm:p-8">
        <div>
          <p className="text-xs font-medium tracking-widest text-accent uppercase">Contest Atlas</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">{t.brand}</h1>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-muted">{t.tagline}</p>
          <form onSubmit={onHomeSearch} data-testid="home-search-form" className="mt-4 flex max-w-xl items-center gap-2">
            <label htmlFor="home-search" className="sr-only">
              {t.search}
            </label>
            <input
              id="home-search"
              data-testid="home-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-11 min-w-0 flex-1 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg placeholder:text-muted"
            />
            <button
              type="submit"
              className="h-11 shrink-0 rounded-lg bg-accent px-4 text-sm font-medium text-bg"
            >
              {t.search}
            </button>
          </form>
          <QuickFilterPills lang={lang} mode="link" className="mt-3" />
          <div
            data-testid="home-kpis"
            className={cn(
              "mt-5 grid gap-2",
              kpis.totalPrizeUsd > 0 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3",
            )}
          >
            <div className="min-w-0 rounded-lg border border-fg/10 bg-bg px-3 py-2">
              <p data-testid="kpi-active" className="text-xl font-semibold tabular-nums" suppressHydrationWarning>
                {kpis.active}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-muted">{t.kpiActive}</p>
            </div>
            <div className="min-w-0 rounded-lg border border-fg/10 bg-bg px-3 py-2">
              <p data-testid="kpi-open" className="text-xl font-semibold tabular-nums" suppressHydrationWarning>
                {kpis.open}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-muted">{t.kpiOpen}</p>
            </div>
            <div className="min-w-0 rounded-lg border border-fg/10 bg-bg px-3 py-2">
              <p data-testid="kpi-closing7" className="text-xl font-semibold tabular-nums" suppressHydrationWarning>
                {kpis.closingWithin7}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-muted">{t.kpiClosing7}</p>
            </div>
            {kpis.totalPrizeUsd > 0 ? (
              <div className="min-w-0 rounded-lg border border-accent/30 bg-bg px-3 py-2">
                <p data-testid="kpi-prize" className="text-xl font-semibold tabular-nums text-accent" suppressHydrationWarning>
                  {formatPrizeUsd(kpis.totalPrizeUsd, lang, { compact: true })}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-muted">{t.kpiPrize}</p>
              </div>
            ) : null}
          </div>
        </div>
        <div className="border-t border-fg/10 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
          <p className="text-5xl font-semibold tabular-nums" suppressHydrationWarning>
            {monthContests.length}
          </p>
          <p className="mt-1 text-sm text-fg">{t.thisMonthCount}</p>
          <p className="mt-2 text-sm text-muted">{t.thisMonthHint}</p>
          <p className="mt-2 text-sm text-muted">
            {t.periodicHint} {periodic.length}
          </p>
        </div>
      </section>

      <SubscribeBar origin={origin} />

      <ClosingSoonStrip strip={closing} />

      <ReminderPanel />

      {notices.length > 0 ? (
        <section className="space-y-3" aria-labelledby="site-notices-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="site-notices-title" className="text-xl font-semibold">
              {t.siteNotices}
            </h2>
            {/* A machine-readable way to follow the site without opening it.
                Notices are not pages, so they are absent from the sitemap. */}
            <a
              href="/feed.xml"
              className="text-sm text-accent underline-offset-4 hover:underline"
              data-testid="feed-link"
            >
              {t.reminderFeed}
            </a>
          </div>
          <ul className="space-y-2">
            {notices.map((notice) => (
              <NoticeItem key={notice.id} notice={notice} lang={lang} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="grid gap-3 md:grid-cols-3">
        {buckets.map((status) => {
          const items = publicCatalog.filter((contest) => statusOf(contest, today) === status);
          const label = status === "open" ? t.statusOpen : status === "upcoming" ? t.statusUpcoming : t.statusOngoing;
          return (
            <div key={status} className="rounded-card border border-fg/10 bg-surface p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-base font-semibold">{label}</h2>
                <span className="text-sm tabular-nums text-muted" suppressHydrationWarning>
                  {items.length}
                </span>
              </div>
              {items.length === 0 ? (
                <p className="mt-3 text-sm text-muted">{t.emptyBucket}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {items.slice(0, 4).map((contest) => (
                    <li key={contest.id}>
                      <Link
                        to="/contest/$slug"
                        params={{ slug: contest.slug }}
                        search={langSearch(lang)}
                        className="block rounded-lg px-2 py-2 text-sm hover:bg-bg"
                      >
                        <span className="font-medium">{lang === "zh" ? contest.short_zh : contest.short_en}</span>
                        <span className="mt-0.5 block text-muted">
                          {lang === "zh" ? contest.name_zh : contest.name_en}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                to="/contest"
                search={{ status, ...langSearch(lang) }}
                className="mt-3 inline-flex h-11 items-center text-sm font-medium text-accent"
              >
                {t.viewAll}
              </Link>
            </div>
          );
        })}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-semibold">{showAll ? t.allMonths : t.featured}</h2>
          <button
            type="button"
            className="h-11 rounded-lg border border-fg/15 px-3 text-sm"
            onClick={() => {
              setShowAll((value) => !value);
              setMonth(showAll ? currentMonth : null);
            }}
          >
            {showAll ? t.months[currentMonth - 1] : t.allMonths}
          </button>
        </div>
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-12">
          {t.months.map((label, index) => {
            const value = index + 1;
            const active = !showAll && month === value;
            const count = contestsInMonth(publicCatalog, year, value).length;
            return (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setShowAll(false);
                  setMonth(value);
                }}
                className={cn(
                  "flex h-14 flex-col items-center justify-center rounded-lg border text-xs",
                  active ? "border-accent bg-accent text-bg" : "border-fg/10 bg-surface text-fg",
                )}
              >
                <span>{label}</span>
                <span className={cn("tabular-nums", active ? "text-bg/80" : "text-muted")}>{count}</span>
              </button>
            );
          })}
        </div>
        {visible.length === 0 ? (
          <p className="rounded-card border border-dashed border-fg/15 px-4 py-8 text-sm text-muted">{t.emptyBucket}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((contest) => (
              <ContestCard key={contest.id} contest={contest} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
