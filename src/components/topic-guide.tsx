import { useI18n } from "@/lib/i18n";

export type TopicGuideCopy = {
  who: string;
  dates: string;
  rules: string;
  advice: string;
};

/** Shared audience/date/rule/selection guidance block for every topic page. */
export function TopicGuide({ guide }: { guide: TopicGuideCopy }) {
  const { t } = useI18n();
  const rows = [
    [t.topicGuideAudience, guide.who],
    [t.topicGuideDates, guide.dates],
    [t.topicGuideRules, guide.rules],
    [t.topicGuideAdvice, guide.advice],
  ] as const;
  return (
    <section
      data-testid="topic-guide"
      aria-labelledby="topic-guide-title"
      className="rounded-card border border-fg/10 bg-surface p-4"
    >
      <h2 id="topic-guide-title" className="text-lg font-semibold">
        {t.topicGuideTitle}
      </h2>
      <dl className="mt-3 grid gap-4 sm:grid-cols-2">
        {rows.map(([title, body]) => (
          <div key={title} className="min-w-0">
            <dt className="text-xs font-medium tracking-wide text-accent">{title}</dt>
            <dd className="mt-1 text-sm leading-relaxed text-muted">{body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
