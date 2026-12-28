import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import type { Contest, Lang } from "@/data/types";
import { CATEGORY_LABEL_KEYS, CATEGORIES } from "@/data/enums";
import { listArchiveContests } from "@/lib/admin/console.functions";
import { archiveLabel, archiveYears, filterArchive } from "@/lib/archive";
import { formatRange, timelinePhases } from "@/lib/contest";
import { resultsCount } from "@/lib/plural";
import { langOf, seoHead, webPageJsonLd } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { useI18n } from "@/lib/i18n";
import { Breadcrumbs } from "@/components/breadcrumb";
import { dictionary } from "@/i18n/dictionary";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

function readSearch(search: Record<string, unknown>): {
  lang?: Lang;
  year?: number;
  category?: string;
} {
  const year = Number(search.year);
  return {
    lang: search.lang === "zh" ? "zh" : undefined,
    year: Number.isInteger(year) && year > 0 ? year : undefined,
    category: typeof search.category === "string" && search.category !== "all" ? search.category : undefined,
  };
}

export const Route = createFileRoute("/archive")({
  validateSearch: readSearch,
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async (): Promise<{ contests: Contest[]; origin: string }> => {
    const [contests, originData] = await Promise.all([
      loadPublicDataOrThrow(() => listArchiveContests()),
      seoOriginLoader(),
    ]);
    return { contests, ...originData };
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    const dict = dictionary[lang];
    return seoHead({
      page: "archive",
      lang,
      path: "/archive",
      origin,
      jsonLd: webPageJsonLd({
        lang,
        path: "/archive",
        name: dict.seo.archive.title,
        description: dict.seo.archive.desc,
        origin,
        breadcrumbs: [
          { name: dict.navHome, path: "/" },
          { name: dict.navArchive, path: "/archive" },
        ],
      }),
    });
  },
  component: ArchivePage,
});

function ArchivePage() {
  const { lang, t } = useI18n();
  const { contests } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const years = archiveYears(contests);
  const rows = filterArchive(contests, { year: search.year, category: search.category });
  const categoryLabel = (category: string) => {
    const key = CATEGORY_LABEL_KEYS[category as keyof typeof CATEGORY_LABEL_KEYS];
    return key ? t[key] : category;
  };

  const patch = (next: { year?: number; category?: string }) => {
    void navigate({
      to: "/archive",
      search: {
        ...search,
        year: next.year ?? undefined,
        category: next.category || undefined,
      },
      replace: true,
    });
  };

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t.navArchive },
        ]}
      />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.archiveTitle}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{t.archiveLead}</p>
        <p className="mt-2 text-sm text-muted">{resultsCount(rows.length, lang, t.results)}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-card border border-fg/10 bg-surface p-4">
        <label className="block text-xs text-muted">
          {t.archiveYear}
          <select
            value={search.year ? String(search.year) : "all"}
            onChange={(event) =>
              patch({ ...search, year: event.target.value === "all" ? undefined : Number(event.target.value) })
            }
            className="mt-1 block h-11 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
          >
            <option value="all">{t.archiveAllYears}</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-muted">
          {t.category}
          <select
            value={search.category ?? "all"}
            onChange={(event) => patch({ ...search, category: event.target.value })}
            className="mt-1 block h-11 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
          >
            <option value="all">{t.all}</option>
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {categoryLabel(category)}
              </option>
            ))}
          </select>
        </label>
        <Link
          to="/archive"
          search={langSearch(lang)}
          className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm"
        >
          {t.reset}
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-card border border-dashed border-fg/15 px-4 py-10 text-sm text-muted">
          {t.archiveEmpty}
        </p>
      ) : (
        <ul className="space-y-3" data-testid="archive-list">
          {rows.map((contest) => {
            const phases = timelinePhases(contest);
            return (
              <li
                key={contest.slug}
                data-testid={`archive-row-${contest.slug}`}
                className="rounded-card border border-fg/10 bg-surface p-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-accent">
                      {archiveLabel(contest, lang)} · {categoryLabel(contest.category)}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold">
                      {lang === "zh" ? contest.name_zh : contest.name_en}
                    </h2>
                    <p className="text-sm text-muted">
                      {lang === "zh" ? contest.name_en : contest.name_zh}
                    </p>
                  </div>
                  <a
                    href={contest.official_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm"
                  >
                    {t.official}
                  </a>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-fg">
                  {lang === "zh" ? contest.summary_zh : contest.summary_en}
                </p>
                {phases.length > 0 ? (
                  <ul className="mt-3 space-y-1 text-xs text-muted">
                    {phases.map((phase) => (
                      <li key={`${phase.start}-${phase.phase}`}>
                        {t.phase[phase.phase] ?? phase.phase}: {formatRange(phase.start, phase.end, lang)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted">{t.archivePastHint}</p>
    </div>
  );
}
