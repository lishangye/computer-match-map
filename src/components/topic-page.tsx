import type { Contest } from "@/data/types";
import { Breadcrumbs } from "@/components/breadcrumb";
import { ContestCard } from "@/components/contest-card";
import { TopicGuide, type TopicGuideCopy } from "@/components/topic-guide";
import { TopicNavigation } from "@/components/topic-nav";
import { formatPrizeUsd } from "@/lib/prize";
import { formatRange } from "@/lib/contest";
import type { CategoryTopicId, TopicDateSpan, TopicIndex } from "@/lib/topics";
import { useI18n } from "@/lib/i18n";

export type TopicNavLink = { label: string; path: string };

/**
 * Shared editorial layout for generated category and year topic pages.
 * Existing five collection pages keep their own layout but share the guide,
 * breadcrumbs and navigation components.
 */
export function TopicPage({
  kind,
  heading,
  intro,
  guide,
  contests,
  dateSpan,
  totalPrizeUsd,
  topicIndex,
  prev,
  next,
  category,
  year,
}: {
  kind: "category" | "year";
  heading: string;
  intro: string;
  guide: TopicGuideCopy;
  contests: Contest[];
  dateSpan: TopicDateSpan | null;
  totalPrizeUsd: number;
  topicIndex: TopicIndex;
  prev?: TopicNavLink;
  next?: TopicNavLink;
  category?: CategoryTopicId;
  year?: number;
}) {
  const { lang, t } = useI18n();
  const dateText = dateSpan ? formatRange(dateSpan.start, dateSpan.end, lang) : t.topicNoFixedDate;

  return (
    <div
      className="min-w-0 space-y-6"
      data-testid="topic-page"
      data-topic-kind={kind}
      data-topic-id={category ?? year}
    >
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          {
            name: kind === "category" ? t.topicCategoriesTitle : t.topicYearsTitle,
            path: "/contest",
          },
          { name: heading },
        ]}
      />

      <header className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-widest text-accent">
          {kind === "category" ? t.topicCategoriesTitle : t.topicYearsTitle}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{heading}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{intro}</p>
      </header>

      <section
        aria-label={t.collectionStatContests}
        className="flex flex-wrap items-center gap-3 rounded-card border border-fg/10 bg-surface p-4"
      >
        <div className="min-w-0 rounded-lg border border-fg/10 bg-bg px-3 py-2">
          <p data-testid="topic-count" className="text-xl font-semibold tabular-nums" suppressHydrationWarning>
            {contests.length}
          </p>
          <p className="mt-0.5 text-xs leading-snug text-muted">{t.collectionStatContests}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-fg/10 bg-bg px-3 py-2">
          <p data-testid="topic-date-range" className="text-sm font-semibold" suppressHydrationWarning>
            {dateText}
          </p>
          <p className="mt-0.5 text-xs leading-snug text-muted">{t.topicDateRangeLabel}</p>
        </div>
        {totalPrizeUsd > 0 ? (
          <div className="min-w-0 rounded-lg border border-accent/30 bg-bg px-3 py-2">
            <p className="text-xl font-semibold tabular-nums text-accent" suppressHydrationWarning>
              {formatPrizeUsd(totalPrizeUsd, lang)}
            </p>
            <p className="mt-0.5 text-xs leading-snug text-muted">{t.collectionStatPrizePool}</p>
          </div>
        ) : null}
      </section>

      <TopicGuide guide={guide} />

      {contests.length === 0 ? (
        <p className="rounded-card border border-dashed border-fg/15 px-4 py-10 text-center text-sm text-muted">
          {t.collectionEmptyIntro}
        </p>
      ) : (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contests.map((contest) => (
            <ContestCard key={contest.id} contest={contest} phaseYear={kind === "year" ? year : undefined} />
          ))}
        </div>
      )}

      <TopicNavigation
        topicIndex={topicIndex}
        prev={prev}
        next={next}
        currentCategory={category}
        currentYear={year}
      />
    </div>
  );
}

