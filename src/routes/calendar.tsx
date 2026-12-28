import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import type { Contest, Lang } from "@/data/types";
import { MonthCalendar } from "@/components/month-calendar";
import { SubscribeCard } from "@/components/subscribe-card";
import { Breadcrumbs } from "@/components/breadcrumb";
import { listPublicContests } from "@/lib/admin/console.functions";
import { contestsInMonth, formatPhaseWhen, phasesInMonth, publicContests, todayISO } from "@/lib/contest";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { availableYearTopics } from "@/lib/topics";
import { cn } from "@/lib/cn";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

export const Route = createFileRoute("/calendar")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async (): Promise<{ contests: Contest[]; origin: string }> => {
    const [contests, originData] = await Promise.all([
      loadPublicDataOrThrow(() => listPublicContests()),
      seoOriginLoader(),
    ]);
    return { contests, ...originData };
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    const dict = lang === "zh" ? { home: "首页", calendar: "年历" } : { home: "Home", calendar: "Calendar" };
    return seoHead({
      page: "calendar",
      lang,
      path: "/calendar",
      origin,
      jsonLd: loaderData
        ? collectionJsonLd({
            page: "calendar",
            lang,
            path: "/calendar",
            contests: loaderData.contests,
            origin,
            breadcrumbs: [
              { name: dict.home, path: "/" },
              { name: dict.calendar, path: "/calendar" },
            ],
          })
        : undefined,
    });
  },
  component: CalendarPage,
});

function CalendarPage() {
  const { lang, t } = useI18n();
  const { catalog, hiddenSlugs } = useAtlas();
  const today = todayISO();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const visible = publicContests(
    catalog.filter((contest) => !hiddenSlugs.includes(contest.slug)),
    today,
  );
  const periodic = visible.filter((contest) => contest.periodic);
  const yearTopics = availableYearTopics(visible, today);
  const nodes = visible
    .flatMap((contest) => phasesInMonth(contest, year, month).map((phase) => ({ contest, phase })))
    .sort((a, b) => a.phase.start.localeCompare(b.phase.start) || a.contest.id.localeCompare(b.contest.id));

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t.navCalendar },
        ]}
      />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t.navCalendar}</h1>
          <p className="mt-2 text-sm text-muted">{t.disclaimer}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="size-11 rounded-lg border border-fg/15"
            onClick={() => setYear((value) => value - 1)}
            aria-label={t.calendarPrevYear}
          >
            −
          </button>
          <p data-testid="calendar-year" className="min-w-16 text-center text-lg font-semibold tabular-nums">
            {year}
          </p>
          <button
            type="button"
            className="size-11 rounded-lg border border-fg/15"
            onClick={() => setYear((value) => value + 1)}
            aria-label={t.calendarNextYear}
          >
            +
          </button>
        </div>
      </div>

      <div data-testid="calendar-months" className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
        {t.months.map((label, index) => {
          const value = index + 1;
          const count = contestsInMonth(visible, year, value).length;
          const active = month === value;
          return (
            <button
              key={label}
              type="button"
              onClick={() => setMonth(value)}
              aria-pressed={active}
              className={cn(
                "flex h-16 flex-col items-center justify-center rounded-lg border text-sm",
                active ? "border-accent bg-accent text-bg" : "border-fg/10 bg-surface",
              )}
            >
              <span>{label}</span>
              <span className={cn("text-xs tabular-nums", active ? "text-bg/80" : "text-muted")}>{count}</span>
            </button>
          );
        })}
      </div>

      {yearTopics.length > 0 ? (
        <nav
          aria-label={t.topicYearsTitle}
          data-testid="calendar-year-topics"
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          <span className="text-xs uppercase tracking-wide text-muted">{t.topicYearsTitle}</span>
          {yearTopics.map((topic) => (
            <Link
              key={topic.year}
              to={`/year/${topic.year}` as "/"}
              search={langSearch(lang)}
              data-testid={`calendar-year-topic-${topic.year}`}
              className="inline-flex h-10 items-center rounded-lg border border-fg/15 px-3 text-fg hover:border-accent/50 hover:text-accent"
            >
              {topic.year}
            </Link>
          ))}
        </nav>
      ) : null}

      <MonthCalendar year={year} month={month} contests={visible} />

      <SubscribeCard year={year} month={month} />

      <section>
        <h2 className="text-xl font-semibold">
          {t.months[month - 1]} · {t.monthNodes}
        </h2>
        {nodes.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t.noPhases}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {nodes.map(({ contest, phase }) => (
              <li key={`${contest.id}-${phase.start}-${phase.phase}`}>
                <Link
                  to="/contest/$slug"
                  params={{ slug: contest.slug }}
                  search={langSearch(lang)}
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-card border border-fg/10 bg-surface px-4 py-3"
                >
                  <span>
                    <span className="font-medium">{lang === "zh" ? contest.short_zh : contest.short_en}</span>
                    <span className="ml-2 text-sm text-muted">{t.phase[phase.phase]}</span>
                    <span className="mt-1 block text-sm text-fg">{lang === "zh" ? phase.note_zh : phase.note_en}</span>
                  </span>
                  <span className="text-sm text-muted">{formatPhaseWhen(phase, lang)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-xl font-semibold">{t.standing}</h2>
        <p className="mt-2 text-sm text-muted">{t.standingBody}</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {periodic.map((contest) => (
            <li key={contest.id}>
              <Link
                to="/contest/$slug"
                params={{ slug: contest.slug }}
                search={langSearch(lang)}
                className="block rounded-card border border-fg/10 bg-surface px-4 py-3"
              >
                <span className="font-medium">{lang === "zh" ? contest.short_zh : contest.short_en}</span>
                <span className="mt-1 block text-sm text-muted">{lang === "zh" ? contest.name_zh : contest.name_en}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
