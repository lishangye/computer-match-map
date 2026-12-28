import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ContestQuery, SortKey } from "@/data/types";
import { ContestCard, ContestSkeleton } from "@/components/contest-card";
import { QuickFilterPills } from "@/components/quick-filter-pills";
import { Breadcrumbs } from "@/components/breadcrumb";
import { listPublicContests } from "@/lib/admin/console.functions";
import { filterContests, publicContests, todayISO } from "@/lib/contest";
import { resultsCount } from "@/lib/plural";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { availableCategoryTopics, availableYearTopics } from "@/lib/topics";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function readQuery(search: Record<string, unknown>): ContestQuery {
  const month = Number(search.month);
  const year = Number(search.year);
  const sort = search.sort;
  return {
    q: typeof search.q === "string" && search.q ? search.q : undefined,
    category: typeof search.category === "string" ? search.category : undefined,
    audience: typeof search.audience === "string" ? search.audience : undefined,
    team: typeof search.team === "string" ? search.team : undefined,
    venue: typeof search.venue === "string" ? search.venue : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
    month: month >= 1 && month <= 12 ? month : undefined,
    year: year >= 2020 && year <= 2035 ? year : undefined,
    minPrize: positiveInt(search.minPrize),
    closingDays: positiveInt(search.closingDays),
    sort:
      sort === "deadline" || sort === "hot" || sort === "start" || sort === "relevance" || sort === "prize"
        ? sort
        : undefined,
    saved: search.saved === true || search.saved === "1" || search.saved === "true" ? true : undefined,
    lang: search.lang === "zh" ? "zh" : undefined,
  };
}

export const Route = createFileRoute("/contest/")({
  validateSearch: (search: Record<string, unknown>): ContestQuery => readQuery(search),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async (): Promise<{ contests: Awaited<ReturnType<typeof listPublicContests>>; origin: string }> => {
    const [contests, originData] = await Promise.all([
      loadPublicDataOrThrow(() => listPublicContests()),
      seoOriginLoader(),
    ]);
    return { contests, ...originData };
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    return seoHead({
      page: "contest",
      lang,
      path: "/contest",
      origin,
      jsonLd: loaderData
        ? collectionJsonLd({
            page: "contest",
            lang,
            path: "/contest",
            contests: loaderData.contests,
            origin,
            breadcrumbs: [
              { name: lang === "zh" ? "首页" : "Home", path: "/" },
              { name: lang === "zh" ? "赛事" : "Contests", path: "/contest" },
            ],
          })
        : undefined,
    });
  },
  component: ContestListPage,
});

function ContestListPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { ready, slugs, hiddenSlugs, catalog } = useAtlas();
  const [draft, setDraft] = useState(search.q ?? "");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setDraft(search.q ?? "");
  }, [search.q]);

  useEffect(() => {
    if (draft === (search.q ?? "")) {
      setPending(false);
      return;
    }
    setPending(true);
    const timer = window.setTimeout(() => {
      setPending(false);
      void navigate({
        to: "/contest",
        search: { ...search, q: draft.trim() || undefined },
        replace: true,
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [draft, navigate, search]);

  // The root loader paints the database catalog on the first render. Waiting
  // on `catalogReady` only matters when that read failed and the seed is
  // standing in until the client fetch lands.
  const today = todayISO();
  const visibleCatalog = publicContests(
    catalog.filter((contest) => !hiddenSlugs.includes(contest.slug)),
    today,
  );
  const filtered = filterContests(visibleCatalog, search, today);
  const results = search.saved ? filtered.filter((contest) => slugs.includes(contest.slug)) : filtered;
  const year = search.year ?? Number(todayISO().slice(0, 4));

  const patch = (partial: Partial<ContestQuery>) => {
    void navigate({
      to: "/contest",
      search: { ...search, ...partial },
      replace: true,
    });
  };

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t.navContests },
        ]}
      />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.navContests}</h1>
        <p className="mt-2 text-sm text-muted">{resultsCount(results.length, lang, t.results)}</p>
      </div>

      <div className="grid gap-3 rounded-card border border-fg/10 bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-xs text-muted">
          {t.search}
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t.searchPlaceholder}
            className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
          />
        </label>
        <Select
          label={t.category}
          value={search.category ?? "all"}
          onChange={(category) => patch({ category: category === "all" ? undefined : category })}
          options={[
            ["all", t.all],
            ["oi", t.catOi],
            ["algorithm", t.catAlgorithm],
            ["ctf", t.catCtf],
            ["systems", t.catSystems],
            ["dev", t.catDev],
            ["online", t.catOnline],
            ["ai", t.catAi],
          ]}
        />
        <Select
          label={t.audience}
          value={search.audience ?? "all"}
          onChange={(audience) => patch({ audience: audience === "all" ? undefined : audience })}
          options={[
            ["all", t.all],
            ["middle", t.audMiddle],
            ["college", t.audCollege],
            ["open", t.audOpen],
          ]}
        />
        <Select
          label={t.team}
          value={search.team ?? "all"}
          onChange={(team) => patch({ team: team === "all" ? undefined : team })}
          options={[
            ["all", t.all],
            ["individual", t.teamIndividual],
            ["team", t.teamTeam],
          ]}
        />
        <Select
          label={t.venue}
          value={search.venue ?? "all"}
          onChange={(venue) => patch({ venue: venue === "all" ? undefined : venue })}
          options={[
            ["all", t.all],
            ["online", t.venueOnline],
            ["onsite", t.venueOnsite],
          ]}
        />
        <Select
          label={t.status}
          value={search.status ?? "all"}
          onChange={(status) => patch({ status: status === "all" ? undefined : status })}
          options={[
            ["all", t.all],
            ["open", t.statusOpen],
            ["upcoming", t.statusUpcoming],
            ["ongoing", t.statusOngoing],
            ["periodic", t.statusPeriodic],
          ]}
        />
        <Select
          label={t.month}
          value={search.month ? String(search.month) : "all"}
          onChange={(month) => patch({ month: month === "all" ? undefined : Number(month), year })}
          options={[["all", t.all], ...t.months.map((label, index) => [String(index + 1), label] as [string, string])]}
        />
        <Select
          label={t.prizeFilter}
          value={search.minPrize ? String(search.minPrize) : "all"}
          onChange={(prize) => patch({ minPrize: prize === "all" ? undefined : Number(prize) })}
          options={[
            ["all", t.all],
            ["1", t.prizeAnyCash],
            ["1000", t.prize1k],
            ["10000", t.prize10k],
            ["50000", t.prize50k],
          ]}
        />
        <Select
          label={t.sort}
          // Must mirror `filterContests`: with a query and no explicit choice,
          // the list is relevance-ordered, so showing "开始时间" here would lie.
          value={search.sort ?? (search.q ? "relevance" : "start")}
          onChange={(sort) => patch({ sort: sort as SortKey })}
          options={[
            ...(search.q ? ([["relevance", t.sortRelevance]] as [string, string][]) : []),
            ["start", t.sortStart],
            ["deadline", t.sortDeadline],
            ["prize", t.sortPrize],
            ["hot", t.sortHot],
          ]}
        />
      </div>

      <div className="space-y-2">
        <QuickFilterPills
          lang={lang}
          mode="toggle"
          search={search}
          onToggle={(partial) => patch(partial)}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="h-11 rounded-lg border border-fg/15 px-3 text-sm"
            onClick={() => {
              setDraft("");
              void navigate({ to: "/contest", search: langSearch(lang), replace: true });
            }}
          >
            {t.reset}
          </button>
        </div>
      </div>

      <TopicLinks contests={visibleCatalog} today={today} />

      {pending || (search.saved && !ready) ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          <ContestSkeleton />
          <ContestSkeleton />
          <ContestSkeleton />
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-card border border-dashed border-fg/15 px-4 py-12 text-center">
          <h2 className="text-lg font-semibold">{t.emptyTitle}</h2>
          <p className="mt-2 text-sm text-muted">{t.emptyBody}</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((contest) => (
            <ContestCard key={contest.id} contest={contest} />
          ))}
        </div>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

function TopicLinks({ contests, today }: { contests: ReturnType<typeof publicContests>; today: string }) {
  const { lang, t } = useI18n();
  const categories = availableCategoryTopics(contests, today);
  const years = availableYearTopics(contests, today);
  if (categories.length === 0 && years.length === 0) return null;
  const linkClass =
    "inline-flex h-10 items-center rounded-lg border border-fg/15 px-3 text-sm text-fg hover:border-accent/50 hover:text-accent";
  return (
    <section
      aria-labelledby="directory-topics-title"
      data-testid="directory-topics"
      className="space-y-3 rounded-card border border-fg/10 bg-surface p-4"
    >
      <h2 id="directory-topics-title" className="text-sm font-semibold">
        {t.topicCategoriesTitle} · {t.topicYearsTitle}
      </h2>
      <div className="flex flex-wrap gap-2">
        {categories.map((topic) => (
          <Link
            key={topic.category}
            to={`/category/${topic.category}` as "/"}
            search={langSearch(lang)}
            data-testid={`directory-category-${topic.category}`}
            className={linkClass}
          >
            {t.categoryTopics[topic.category].label}
          </Link>
        ))}
        {years.map((topic) => (
          <Link
            key={topic.year}
            to={`/year/${topic.year}` as "/"}
            search={langSearch(lang)}
            data-testid={`directory-year-${topic.year}`}
            className={linkClass}
          >
            {topic.year}
          </Link>
        ))}
      </div>
    </section>
  );
}
