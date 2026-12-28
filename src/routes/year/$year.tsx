import { createFileRoute, notFound } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { listPublicContests } from "@/lib/admin/console.functions";
import { TopicPage } from "@/components/topic-page";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import {
  adjacentYearTopic,
  buildTopicIndex,
  buildYearTopic,
  parseYearParam,
  yearTopicPath,
  type TopicIndex,
  type YearTopic,
} from "@/lib/topics";
import { useI18n } from "@/lib/i18n";
import { dictionary } from "@/i18n/dictionary";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

function yearHeading(year: number, title: string, lang: Lang): string {
  return lang === "zh" ? `${year} 年${title}` : `${year} ${title}`;
}

export const Route = createFileRoute("/year/$year")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async ({
    params,
  }): Promise<{ topic: YearTopic; topicIndex: TopicIndex; origin: string }> => {
    const year = parseYearParam(params.year);
    if (year === null) throw notFound();
    const [contests, originData] = await Promise.all([
      loadPublicDataOrThrow(() => listPublicContests()),
      seoOriginLoader(),
    ]);
    const today = todayISO();
    const topic = buildYearTopic(year, contests, today);
    // Only years with real dated public phases exist; no infinite calendar.
    if (!topic) throw notFound();
    return { topic, topicIndex: buildTopicIndex(contests, today), ...originData };
  },
  head: ({ match, matches, params, loaderData }) => {
    const lang = langOf(match.search);
    const rootOrigin = (matches[0]?.loaderData as { origin?: string } | undefined)?.origin;
    const origin = loaderData?.origin ?? rootOrigin;
    const parsed = parseYearParam(params.year);
    const path = parsed === null ? `/year/${params.year}` : yearTopicPath(parsed);
    const dict = dictionary[lang];
    if (match.status === "error") {
      return seoHead({
        page: "notFound",
        lang,
        path,
        origin,
        title: `${dict.catalogUnavailableTitle} · ${dict.siteName}`,
        description: dict.catalogUnavailableBody,
        noindex: true,
      });
    }
    if (!loaderData || parsed === null) {
      return seoHead({ page: "notFound", lang, path, origin, noindex: true });
    }
    const heading = yearHeading(loaderData.topic.year, dict.topicYearTitle, lang);
    const title = `${heading} · ${dict.siteName}`;
    const description = `${loaderData.topic.year} · ${dict.topicYearIntro}`;
    return seoHead({
      page: "year",
      lang,
      path,
      title,
      description,
      origin,
      jsonLd: collectionJsonLd({
        page: "year",
        lang,
        path,
        contests: loaderData.topic.contests,
        name: heading,
        description: dict.topicYearIntro,
        origin,
        breadcrumbs: [
          { name: dict.navHome, path: "/" },
          { name: dict.topicYearsTitle, path: "/contest" },
          { name: heading, path },
        ],
      }),
    });
  },
  notFoundComponent: TopicNotFound,
  component: YearTopicPage,
});

function YearTopicPage() {
  const { topic, topicIndex } = Route.useLoaderData();
  const { lang, t } = useI18n();
  const heading = yearHeading(topic.year, t.topicYearTitle, lang);
  const adjacent = adjacentYearTopic(topic.year, topicIndex.years);
  const prev = adjacent.prev
    ? { label: String(adjacent.prev), path: yearTopicPath(adjacent.prev) }
    : undefined;
  const next = adjacent.next
    ? { label: String(adjacent.next), path: yearTopicPath(adjacent.next) }
    : undefined;
  return (
    <TopicPage
      kind="year"
      heading={heading}
      intro={t.topicYearIntro}
      guide={{
        who: t.topicYearWho,
        dates: t.topicYearDates,
        rules: t.topicYearRules,
        advice: t.topicYearAdvice,
      }}
      contests={topic.contests}
      dateSpan={topic.dateSpan}
      totalPrizeUsd={topic.totalPrizeUsd}
      topicIndex={topicIndex}
      prev={prev}
      next={next}
      year={topic.year}
    />
  );
}

function TopicNotFound() {
  const { t } = useI18n();
  return (
    <div className="rounded-card border border-fg/10 bg-surface px-6 py-12">
      <h1 className="text-2xl font-semibold">{t.notFound}</h1>
      <p className="mt-2 text-sm text-muted">{t.notFoundBody}</p>
    </div>
  );
}
