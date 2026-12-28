import { createFileRoute, notFound } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { listPublicContests } from "@/lib/admin/console.functions";
import { TopicPage } from "@/components/topic-page";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import {
  adjacentCategoryTopic,
  buildCategoryTopic,
  buildTopicIndex,
  categoryTopicForPath,
  categoryTopicPath,
  type CategoryTopic,
  type TopicIndex,
} from "@/lib/topics";
import { useI18n } from "@/lib/i18n";
import { dictionary } from "@/i18n/dictionary";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

export const Route = createFileRoute("/category/$category")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async ({
    params,
  }): Promise<{ topic: CategoryTopic; topicIndex: TopicIndex; origin: string }> => {
    const category = categoryTopicForPath(params.category);
    if (!category) throw notFound();
    const [contests, originData] = await Promise.all([
      loadPublicDataOrThrow(() => listPublicContests()),
      seoOriginLoader(),
    ]);
    const today = todayISO();
    const topic = buildCategoryTopic(category, contests, today);
    // Empty categories are not generated: no indexable empty template page.
    if (topic.contests.length === 0) throw notFound();
    return { topic, topicIndex: buildTopicIndex(contests, today), ...originData };
  },
  head: ({ match, matches, params, loaderData }) => {
    const lang = langOf(match.search);
    const category = categoryTopicForPath(params.category);
    const rootOrigin = (matches[0]?.loaderData as { origin?: string } | undefined)?.origin;
    const origin = loaderData?.origin ?? rootOrigin;
    const path = category ? categoryTopicPath(category) : `/category/${params.category}`;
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
    if (!loaderData || !category) {
      return seoHead({ page: "notFound", lang, path, origin, noindex: true });
    }
    const copy = dict.categoryTopics[category];
    const title = `${copy.title} · ${dict.siteName}`;
    return seoHead({
      page: "category",
      lang,
      path,
      title,
      description: copy.intro,
      origin,
      jsonLd: collectionJsonLd({
        page: "category",
        lang,
        path,
        contests: loaderData.topic.contests,
        name: copy.title,
        description: copy.intro,
        origin,
        breadcrumbs: [
          { name: dict.navHome, path: "/" },
          { name: dict.topicCategoriesTitle, path: "/contest" },
          { name: copy.title, path },
        ],
      }),
    });
  },
  notFoundComponent: TopicNotFound,
  component: CategoryTopicPage,
});

function CategoryTopicPage() {
  const { topic, topicIndex } = Route.useLoaderData();
  const { t } = useI18n();
  const copy = t.categoryTopics[topic.category];
  const adjacent = adjacentCategoryTopic(topic.category, topicIndex.categories);
  const prev = adjacent.prev
    ? { label: t.categoryTopics[adjacent.prev].label, path: categoryTopicPath(adjacent.prev) }
    : undefined;
  const next = adjacent.next
    ? { label: t.categoryTopics[adjacent.next].label, path: categoryTopicPath(adjacent.next) }
    : undefined;
  return (
    <TopicPage
      kind="category"
      heading={copy.title}
      intro={copy.intro}
      guide={copy}
      contests={topic.contests}
      dateSpan={topic.dateSpan}
      totalPrizeUsd={topic.totalPrizeUsd}
      topicIndex={topicIndex}
      prev={prev}
      next={next}
      category={topic.category}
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
