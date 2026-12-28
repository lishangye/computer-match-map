import { Link } from "@tanstack/react-router";
import {
  COLLECTION_IDS,
  COLLECTION_PATHS,
  type CollectionId,
  type CollectionResult,
} from "@/lib/collections";
import { formatPrizeUsd } from "@/lib/prize";
import { type TopicIndex } from "@/lib/topics";
import { langSearch } from "@/lib/site";
import { ContestCard } from "@/components/contest-card";
import { Breadcrumbs } from "@/components/breadcrumb";
import { TopicGuide } from "@/components/topic-guide";
import { TopicNavigation } from "@/components/topic-nav";
import { useI18n } from "@/lib/i18n";
import type { Dict } from "@/i18n/dictionary";

type StringDictKey = {
  [K in keyof Dict]: Dict[K] extends string ? K : never;
}[keyof Dict];

type CollectionCopyKey = {
  label: StringDictKey;
  title: StringDictKey;
  intro: StringDictKey;
};

const COLLECTION_COPY: Record<CollectionId, CollectionCopyKey> = {
  closingSoon: {
    label: "collectionClosingSoon",
    title: "collectionClosingSoonTitle",
    intro: "collectionClosingSoonIntro",
  },
  ai: {
    label: "collectionAi",
    title: "collectionAiTitle",
    intro: "collectionAiIntro",
  },
  cashPrizes: {
    label: "collectionCashPrizes",
    title: "collectionCashPrizesTitle",
    intro: "collectionCashPrizesIntro",
  },
  online: {
    label: "collectionOnline",
    title: "collectionOnlineTitle",
    intro: "collectionOnlineIntro",
  },
  openToAll: {
    label: "collectionOpenToAll",
    title: "collectionOpenToAllTitle",
    intro: "collectionOpenToAllIntro",
  },
};

/**
 * Shared editorial layout for the five programmatic SEO collection pages.
 *
 * Copy lives in the dictionary so EN/`?lang=zh` parity is enforced by the
 * dictionary tests, while the contest list and its stats come from the pure
 * collection builder. The CTA intentionally carries the collection's query
 * params into `/contest`, so a reader can widen the view without retyping
 * filters.
 */
export function CollectionPage({
  collection,
  result,
  topicIndex,
}: {
  collection: CollectionId;
  result: CollectionResult;
  topicIndex?: TopicIndex;
}) {
  const { lang, t } = useI18n();
  const copy = COLLECTION_COPY[collection];
  const others = COLLECTION_IDS.filter((id) => id !== collection);
  const guide = collection === "ai" ? t.categoryTopics.ai : t.collectionGuide[collection];
  const index = COLLECTION_IDS.indexOf(collection);
  const prevId = index > 0 ? COLLECTION_IDS[index - 1] : undefined;
  const nextId = index < COLLECTION_IDS.length - 1 ? COLLECTION_IDS[index + 1] : undefined;

  return (
    <div
      className="min-w-0 space-y-6"
      data-testid="collection-page"
      data-collection={collection}
      data-mode={result.mode}
      data-window-days={result.windowDays ?? ""}
    >
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t[copy.label] },
        ]}
      />

      <header className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-widest text-accent">
          {t.collectionsFooter}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{t[copy.title]}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{t[copy.intro]}</p>
        {collection === "closingSoon" ? (
          <div className="mt-3 space-y-1">
            <p
              data-testid="collection-window"
              className="inline-flex rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent"
            >
              {result.windowDays === 14 ? t.collectionWindow14 : t.collectionWindowSoonest}
            </p>
            {result.windowDays === null ? (
              <p className="text-xs leading-relaxed text-muted">{t.collectionWindowFallbackNote}</p>
            ) : null}
          </div>
        ) : null}
      </header>

      <section
        aria-label={t.collectionStatContests}
        className="flex flex-wrap items-center gap-3 rounded-card border border-fg/10 bg-surface p-4"
      >
        <div className="min-w-0 rounded-lg border border-fg/10 bg-bg px-3 py-2">
          <p
            data-testid="collection-count"
            className="text-xl font-semibold tabular-nums"
            suppressHydrationWarning
          >
            {result.contests.length}
          </p>
          <p className="mt-0.5 text-xs leading-snug text-muted">{t.collectionStatContests}</p>
        </div>
        {result.totalPrizeUsd > 0 ? (
          <div className="min-w-0 rounded-lg border border-accent/30 bg-bg px-3 py-2">
            <p
              data-testid="collection-prize-pool"
              className="text-xl font-semibold tabular-nums text-accent"
              suppressHydrationWarning
            >
              {formatPrizeUsd(result.totalPrizeUsd, lang)}
            </p>
            <p className="mt-0.5 text-xs leading-snug text-muted">{t.collectionStatPrizePool}</p>
          </div>
        ) : null}
        <Link
          to="/contest"
          search={{ ...result.query, ...langSearch(lang) }}
          data-testid="collection-open-directory"
          className="ml-auto inline-flex h-11 shrink-0 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
        >
          {t.collectionOpenDirectory}
        </Link>
      </section>

      <TopicGuide guide={guide} />

      {result.contests.length === 0 ? (
        <section
          data-testid="collection-empty"
          className="rounded-card border border-dashed border-fg/15 px-4 py-10 text-center"
        >
          <h2 className="text-lg font-semibold">{t.collectionEmptyTitle}</h2>
          <p className="mt-2 text-sm text-muted">{t.collectionEmptyIntro}</p>
          <p className="mt-1 text-sm text-muted">{t.collectionEmptyBody}</p>
          <Link
            to="/contest"
            search={{ ...result.query, ...langSearch(lang) }}
            className="mt-4 inline-flex h-11 items-center text-sm font-medium text-accent"
          >
            {t.collectionOpenDirectory}
          </Link>
        </section>
      ) : (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {result.contests.map((contest) => (
            <ContestCard key={contest.id} contest={contest} />
          ))}
        </div>
      )}

      <section aria-labelledby="more-collections-title" className="space-y-3">
        <h2 id="more-collections-title" className="text-xl font-semibold">
          {t.collectionMore}
        </h2>
        <nav className="flex flex-wrap gap-2">
          {others.map((id) => (
            <Link
              key={id}
              to={COLLECTION_PATHS[id]}
              search={langSearch(lang)}
              data-testid="collection-cross-link"
              data-collection-link={id}
              className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm text-fg hover:border-accent/50 hover:text-accent"
            >
              {t[COLLECTION_COPY[id].label]}
            </Link>
          ))}
        </nav>
      </section>

      <TopicNavigation
        topicIndex={topicIndex}
        prev={
          prevId
            ? { label: t[COLLECTION_COPY[prevId].label], path: COLLECTION_PATHS[prevId] }
            : undefined
        }
        next={
          nextId
            ? { label: t[COLLECTION_COPY[nextId].label], path: COLLECTION_PATHS[nextId] }
            : undefined
        }
        currentCollection={collection}
      />
    </div>
  );
}
