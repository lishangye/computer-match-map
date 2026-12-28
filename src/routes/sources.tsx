import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import type { Lang } from "@/data/types";
import {
  type PublicSourcesDashboard,
  type PublicSourceContestSummary,
  type PublicDashboardSource,
} from "@/lib/public-sources";
import { getPublicSourcesDashboard } from "@/lib/public-sources.functions";
import { SOURCE_KINDS, sourceDisplayLabel, sourceHost, sourceKindLabel, type SourceKind, type SourceState } from "@/lib/sources";
import { formatDay } from "@/lib/contest";
import { langOf, seoHead, webPageJsonLd } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { Breadcrumbs } from "@/components/breadcrumb";
import { dictionary } from "@/i18n/dictionary";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

const SOURCE_STATES: readonly SourceState[] = ["fresh", "stale", "unchecked", "broken"];

export const Route = createFileRoute("/sources")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async (): Promise<{ dashboard: PublicSourcesDashboard; origin: string }> => {
    const [dashboard, originData] = await Promise.all([
      loadPublicDataOrThrow(() => getPublicSourcesDashboard()),
      seoOriginLoader(),
    ]);
    return { dashboard, ...originData };
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    const dict = dictionary[lang];
    return seoHead({
      page: "sources",
      lang,
      path: "/sources",
      origin,
      jsonLd: webPageJsonLd({
        lang,
        path: "/sources",
        name: dict.seo.sources.title,
        description: dict.seo.sources.desc,
        origin,
        breadcrumbs: [
          { name: dict.navHome, path: "/" },
          { name: dict.navSources, path: "/sources" },
        ],
      }),
    });
  },
  component: PublicSourcesPage,
});

function PublicSourcesPage() {
  const { lang, t } = useI18n();
  const { dashboard } = Route.useLoaderData();
  const [kindFilter, setKindFilter] = useState<SourceKind | "">("");
  const [stateFilter, setStateFilter] = useState<SourceState | "">("");

  const contestBySlug = useMemo(
    () => new Map(dashboard.contests.map((contest) => [contest.slug, contest])),
    [dashboard.contests],
  );
  const filtered = useMemo(
    () =>
      dashboard.sources.filter(
        (source) =>
          (!kindFilter || source.kind === kindFilter) &&
          (!stateFilter || source.state === stateFilter),
      ),
    [dashboard.sources, kindFilter, stateFilter],
  );

  const stateLabel = (state: SourceState) =>
    state === "broken"
      ? t.sourceBroken
      : state === "unchecked"
        ? t.sourceUnchecked
        : state === "stale"
          ? t.sourceStale
          : t.sourceChecked;

  const dateOrMissing = (day: string | null) => (day ? formatDay(day, lang) : t.publicSourcesNotRecorded);

  return (
    <div className="min-w-0 space-y-6" data-testid="public-sources-page">
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t.navSources },
        ]}
      />
      <header className="min-w-0">
        <h1 className="text-3xl font-semibold tracking-tight">{t.publicSourcesTitle}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{t.publicSourcesIntro}</p>
        <p
          data-testid="public-sources-scope"
          className="mt-3 max-w-3xl rounded-card border border-accent/30 bg-accent/5 px-3 py-2 text-xs leading-relaxed text-fg"
        >
          {t.publicSourcesScopeNote}
        </p>
      </header>

      <section
        aria-label={t.publicSourcesTitle}
        className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-3"
      >
        <KpiCard
          testId="sources-kpi-contests"
          value={String(dashboard.contestsTracked)}
          label={t.publicSourcesKpiContests}
        />
        <KpiCard
          testId="sources-kpi-verified"
          value={`${dashboard.verifiedContests} (${dashboard.verifiedContestPct}%)`}
          label={t.publicSourcesKpiVerified}
        />
        <KpiCard
          testId="sources-kpi-sources"
          value={String(dashboard.totalSources)}
          label={t.publicSourcesKpiSources}
        />
        <KpiCard
          testId="sources-kpi-first-party"
          value={String(dashboard.firstPartySources)}
          label={t.publicSourcesKpiFirstParty}
          sub={`${t.publicSourcesKpiAggregator}: ${dashboard.aggregatorSources} · ${t.sourceThirdParty}: ${dashboard.thirdPartySources}`}
        />
        <KpiCard
          testId="sources-kpi-latest-verified"
          value={dateOrMissing(dashboard.latestVerifiedAt)}
          label={t.publicSourcesKpiLatestVerified}
          compact
        />
        <KpiCard
          testId="sources-kpi-latest-updated"
          value={dateOrMissing(dashboard.latestUpdatedAt)}
          label={t.publicSourcesKpiLatestUpdated}
          compact
        />
      </section>

      <section className="min-w-0 space-y-3" aria-labelledby="source-kinds-title">
        <h2 id="source-kinds-title" className="text-xl font-semibold">
          {t.publicSourcesKindBreakdown}
        </h2>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {dashboard.kinds.map((row) => (
            <article
              key={row.kind}
              data-testid="source-kind-summary"
              data-kind={row.kind}
              data-total={row.total}
              data-verified={row.verified}
              data-stale={row.stale}
              data-unchecked={row.unchecked}
              data-broken={row.broken}
              className="min-w-0 rounded-card border border-fg/10 bg-surface p-4"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="min-w-0 break-words text-sm font-semibold">{sourceKindLabel(row.kind, t)}</h3>
                <span className="shrink-0 text-sm font-semibold tabular-nums" suppressHydrationWarning>
                  {row.total}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-1.5 text-xs text-muted">
                <div className="flex min-w-0 items-baseline justify-between gap-1">
                  <dt className="truncate">{t.sourceChecked}</dt>
                  <dd className="font-medium tabular-nums text-fg">{row.verified}</dd>
                </div>
                <div className="flex min-w-0 items-baseline justify-between gap-1">
                  <dt className="truncate">{t.sourceStale}</dt>
                  <dd className="font-medium tabular-nums text-fg">{row.stale}</dd>
                </div>
                <div className="flex min-w-0 items-baseline justify-between gap-1">
                  <dt className="truncate">{t.sourceUnchecked}</dt>
                  <dd className="font-medium tabular-nums text-fg">{row.unchecked}</dd>
                </div>
                <div className="flex min-w-0 items-baseline justify-between gap-1">
                  <dt className="truncate">{t.sourceBroken}</dt>
                  <dd className="font-medium tabular-nums text-fg">{row.broken}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>

      <section className="min-w-0 space-y-3" aria-labelledby="public-sources-list-title">
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="public-sources-list-title" className="text-xl font-semibold">
              {t.publicSourcesListTitle}
            </h2>
            <p className="mt-1 text-sm text-muted" data-testid="public-sources-total">
              {t.sourceTotal.replace("{n}", String(filtered.length))}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <label className="block min-w-0 text-xs text-muted">
              {t.publicSourcesFilterKind}
              <select
                data-testid="sources-filter-kind"
                value={kindFilter}
                onChange={(event) => setKindFilter(event.target.value as SourceKind | "")}
                className="mt-1 block h-11 w-full max-w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg sm:w-auto"
              >
                <option value="">{t.publicSourcesAllKinds}</option>
                {SOURCE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {sourceKindLabel(kind, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.publicSourcesFilterState}
              <select
                data-testid="sources-filter-state"
                value={stateFilter}
                onChange={(event) => setStateFilter(event.target.value as SourceState | "")}
                className="mt-1 block h-11 w-full max-w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg sm:w-auto"
              >
                <option value="">{t.publicSourcesAllStates}</option>
                {SOURCE_STATES.map((state) => (
                  <option key={state} value={state}>
                    {stateLabel(state)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {filtered.length === 0 ? (
          <p
            data-testid="public-sources-empty"
            className="rounded-card border border-dashed border-fg/15 px-4 py-10 text-center text-sm text-muted"
          >
            {t.publicSourcesEmpty}
          </p>
        ) : (
          <ul className="space-y-3" data-testid="public-sources-list">
            {filtered.map((source) => (
              <PublicSourceCard
                key={`${source.contestSlug}-${source.id}`}
                source={source}
                contest={contestBySlug.get(source.contestSlug)}
                lang={lang}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="min-w-0 space-y-2 rounded-card border border-fg/10 bg-surface p-4">
        <h2 className="text-lg font-semibold">{t.publicSourcesMethodologyTitle}</h2>
        <p className="text-sm leading-relaxed text-muted">{t.publicSourcesMethodologyBody}</p>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link
            to="/submit"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-fg hover:border-accent/50 hover:text-accent"
          >
            {t.publicSourcesSubmitLink}
          </Link>
          <Link
            to="/about"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-fg hover:border-accent/50 hover:text-accent"
          >
            {t.publicSourcesAboutLink}
          </Link>
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  testId,
  value,
  label,
  sub,
  compact = false,
}: {
  testId: string;
  value: string;
  label: string;
  sub?: string;
  compact?: boolean;
}) {
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-card border border-fg/10 bg-surface px-3 py-3"
    >
      <p
        className={cn("font-semibold tabular-nums", compact ? "text-base" : "text-xl")}
        suppressHydrationWarning
      >
        {value}
      </p>
      <p className="mt-0.5 break-words text-xs leading-snug text-muted">{label}</p>
      {sub ? <p className="mt-1 break-words text-[11px] leading-snug text-muted">{sub}</p> : null}
    </div>
  );
}

function PublicSourceCard({
  source,
  contest,
  lang,
}: {
  source: PublicDashboardSource;
  contest: PublicSourceContestSummary | undefined;
  lang: Lang;
}) {
  const { t } = useI18n();
  const label = sourceDisplayLabel(source, lang);
  const contestName = contest
    ? lang === "zh"
      ? contest.shortZh || contest.nameZh
      : contest.shortEn || contest.nameEn
    : source.contestSlug;
  const stateText =
    source.state === "broken"
      ? t.sourceBroken
      : source.state === "unchecked"
        ? t.sourceUnchecked
        : source.state === "stale"
          ? t.sourceStale
          : source.checkedAt
            ? `${t.sourceChecked} · ${formatDay(source.checkedAt, lang)}`
            : t.sourceChecked;
  const tone =
    source.state === "broken"
      ? "border-red-500/40 text-red-600 dark:text-red-400"
      : source.state === "stale"
        ? "border-amber-500/40 text-amber-700 dark:text-amber-300"
        : "border-fg/15";

  return (
    <li
      data-testid="public-source-row"
      data-contest-slug={source.contestSlug}
      data-kind={source.kind}
      data-state={source.state}
      data-first-party={source.firstParty ? "yes" : "no"}
      className="min-w-0 rounded-card border border-fg/10 bg-surface p-4"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <Link
            to="/contest/$slug"
            params={{ slug: source.contestSlug }}
            search={langSearch(lang)}
            className="inline-block max-w-full break-words text-sm font-semibold text-fg hover:text-accent"
          >
            {contestName}
          </Link>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span className="rounded border border-fg/15 px-1.5 py-0.5">
              {sourceKindLabel(source.kind, t)}
            </span>
            <span className="rounded border border-fg/15 px-1.5 py-0.5">
              {source.firstParty ? t.sourceFirstParty : t.sourceThirdParty}
            </span>
          </p>
        </div>
        <span className={cn("shrink-0 rounded border px-1.5 py-0.5 text-xs", tone)}>
          {stateText}
        </span>
      </div>
      <div className="mt-2 min-w-0">
        <a
          href={source.href}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="public-source-link"
          className="block max-w-full break-all text-sm text-accent underline underline-offset-4"
        >
          {label}
        </a>
        <p className="mt-1 break-all text-xs text-muted">{sourceHost(source.href)}</p>
      </div>
      {source.state === "fresh" && source.checkedAt ? (
        <p className="mt-1 text-xs text-muted">
          {t.sourceCheckedOn} {formatDay(source.checkedAt, lang)}
        </p>
      ) : null}
    </li>
  );
}
