import { Link } from "@tanstack/react-router";
import type { CollectionId } from "@/lib/collections";
import { COLLECTION_IDS, COLLECTION_PATHS } from "@/lib/collections";
import type { CategoryTopicId, TopicIndex } from "@/lib/topics";
import { categoryTopicPath, yearTopicPath } from "@/lib/topics";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

type TopicLink = { label: string; path: string };

function collectionLabel(id: CollectionId, t: ReturnType<typeof useI18n>["t"]): string {
  return id === "closingSoon"
    ? t.collectionClosingSoon
    : id === "ai"
      ? t.collectionAi
      : id === "cashPrizes"
        ? t.collectionCashPrizes
        : id === "online"
          ? t.collectionOnline
          : t.collectionOpenToAll;
}

export function TopicNavigation({
  topicIndex,
  prev,
  next,
  currentCollection,
  currentCategory,
  currentYear,
}: {
  topicIndex?: TopicIndex;
  prev?: TopicLink;
  next?: TopicLink;
  currentCollection?: CollectionId;
  currentCategory?: CategoryTopicId;
  currentYear?: number;
}) {
  const { lang, t } = useI18n();
  const categories = topicIndex?.categories ?? [];
  const years = topicIndex?.years ?? [];
  const linkClass =
    "inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm text-fg hover:border-accent/50 hover:text-accent";

  return (
    <div className="space-y-5" data-testid="topic-navigation">
      {prev || next ? (
        <nav aria-label={t.topicCategoriesTitle} className="flex flex-wrap justify-between gap-2">
          {prev ? (
            <Link
              to={prev.path as "/"}
              search={langSearch(lang)}
              rel="prev"
              data-testid="topic-prev"
              className={linkClass}
            >
              ← {t.topicPrev}: {prev.label}
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link
              to={next.path as "/"}
              search={langSearch(lang)}
              rel="next"
              data-testid="topic-next"
              className={linkClass}
            >
              {t.topicNext}: {next.label} →
            </Link>
          ) : null}
        </nav>
      ) : null}

      <section aria-labelledby="topic-collections-title" className="space-y-3">
        <h2 id="topic-collections-title" className="text-xl font-semibold">
          {t.collectionsFooter}
        </h2>
        <nav className="flex flex-wrap gap-2">
          {COLLECTION_IDS.map((id) => {
            const active = currentCollection === id;
            return (
              <Link
                key={id}
                to={COLLECTION_PATHS[id]}
                search={langSearch(lang)}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "inline-flex h-11 items-center rounded-lg border border-accent bg-accent px-3 text-sm font-medium text-bg"
                    : linkClass
                }
              >
                {collectionLabel(id, t)}
              </Link>
            );
          })}
          <Link to="/sources" search={langSearch(lang)} className={linkClass}>
            {t.navSources}
          </Link>
        </nav>
      </section>

      {categories.length > 0 || years.length > 0 ? (
        <div className="grid gap-5 md:grid-cols-2">
          {categories.length > 0 ? (
            <section aria-labelledby="topic-categories-title" className="space-y-3" data-testid="topic-categories">
              <h2 id="topic-categories-title" className="text-lg font-semibold">
                {t.topicCategoriesTitle}
              </h2>
              <nav className="flex flex-wrap gap-2">
                {categories.map((category) => {
                  const active = currentCategory === category;
                  return (
                    <Link
                      key={category}
                      to={categoryTopicPath(category)}
                      search={langSearch(lang)}
                      aria-current={active ? "page" : undefined}
                      data-testid={`category-topic-link-${category}`}
                      className={
                        active
                          ? "inline-flex h-11 items-center rounded-lg border border-accent bg-accent px-3 text-sm font-medium text-bg"
                          : linkClass
                      }
                    >
                      {t.categoryTopics[category].label}
                    </Link>
                  );
                })}
              </nav>
            </section>
          ) : null}
          {years.length > 0 ? (
            <section aria-labelledby="topic-years-title" className="space-y-3" data-testid="topic-years">
              <h2 id="topic-years-title" className="text-lg font-semibold">
                {t.topicYearsTitle}
              </h2>
              <nav className="flex flex-wrap gap-2">
                {years.map((year) => {
                  const active = currentYear === year;
                  return (
                    <Link
                      key={year}
                      to={yearTopicPath(year)}
                      search={langSearch(lang)}
                      aria-current={active ? "page" : undefined}
                      data-testid={`year-topic-link-${year}`}
                      className={
                        active
                          ? "inline-flex h-11 items-center rounded-lg border border-accent bg-accent px-3 text-sm font-medium text-bg"
                          : linkClass
                      }
                    >
                      {year}
                    </Link>
                  );
                })}
              </nav>
            </section>
          ) : null}
        </div>
      ) : null}

      <nav className="flex flex-wrap gap-2 text-sm">
        <Link to="/contest" search={langSearch(lang)} className={linkClass}>
          {t.topicOpenDirectory}
        </Link>
        <Link to="/calendar" search={langSearch(lang)} className={linkClass}>
          {t.topicOpenCalendar}
        </Link>
      </nav>
    </div>
  );
}
