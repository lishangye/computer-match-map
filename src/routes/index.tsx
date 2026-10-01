import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import type { ContestStatus, Lang } from "@/data/types";
import { ContestCard } from "@/components/contest-card";
import { listNotices, type NoticeRow } from "@/lib/atlas.functions";
import { contestsInMonth, statusOf, todayISO } from "@/lib/contest";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: async (): Promise<{ notices: NoticeRow[]; origin: string }> => {
    try {
      return { notices: await listNotices(), ...(await seoOriginLoader()) };
    } catch {
      return { notices: [], ...(await seoOriginLoader()) };
    }
  },
  head: ({ match, loaderData }) =>
    seoHead({ page: "home", lang: langOf(match.search), path: "/", origin: loaderData?.origin }),
  component: Home,
});

const buckets: ContestStatus[] = ["open", "upcoming", "ongoing"];

function Home() {
  const { lang, t } = useI18n();
  const { catalog, hiddenSlugs } = useAtlas();
  const publicCatalog = catalog.filter((contest) => !hiddenSlugs.includes(contest.slug));
  const { notices } = Route.useLoaderData();
  const today = todayISO();
  const year = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const [month, setMonth] = useState<number | null>(currentMonth);
  const [showAll, setShowAll] = useState(false);

  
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

      {notices.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{t.siteNotices}</h2>
          <ul className="space-y-2">
            {notices.map((notice) => (
              <li key={notice.id} className="rounded-card border border-fg/10 bg-surface px-4 py-3">
                <p className="font-medium">{lang === "zh" ? notice.titleZh : notice.titleEn}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted">{lang === "zh" ? notice.bodyZh : notice.bodyEn}</p>
              </li>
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
                        search={{ lang }}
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
                search={{ status, lang }}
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
