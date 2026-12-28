import { Link } from "@tanstack/react-router";
import type { Contest } from "@/data/types";
import type { ClosingSoonStrip as ClosingSoonStripData } from "@/lib/closing-soon";
import { formatDay } from "@/lib/contest";
import { formatPrizeUsd } from "@/lib/prize";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { langSearch } from "@/lib/site";

export function ClosingSoonStrip({ strip }: { strip: ClosingSoonStripData }) {
  const { lang, t } = useI18n();
  const heading =
    strip.mode === "7d"
      ? t.closingThisWeek
      : strip.mode === "14d"
        ? t.closingInTwoWeeks
        : t.closingUpcoming;

  const urgency = (daysLeft: number) =>
    daysLeft <= 0
      ? t.daysLeftToday
      : daysLeft === 1
        ? t.dayLeftOne
        : t.daysLeftMany.replace("{n}", String(daysLeft));

  const venue = (value: Contest["format"]["venue"]) =>
    value === "hybrid"
      ? t.closingVenueHybrid
      : value === "online"
        ? t.closingVenueOnline
        : t.closingVenueOnsite;

  return (
    <section
      aria-labelledby="closing-soon-title"
      data-testid="closing-soon-strip"
      data-mode={strip.mode}
      className="min-w-0 space-y-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="closing-soon-title" className="text-xl font-semibold">
          {heading}
        </h2>
        <Link
          to="/contest"
          search={{ sort: "deadline", ...langSearch(lang) }}
          data-testid="closing-see-all"
          className="inline-flex h-11 items-center text-sm font-medium text-accent"
        >
          {t.viewAll} →
        </Link>
      </div>
      {strip.items.length === 0 ? (
        <p className="rounded-card border border-dashed border-fg/15 px-4 py-6 text-sm text-muted">
          {t.closingNone}
        </p>
      ) : (
        <div
          data-testid="closing-soon-scroller"
          className="flex w-full max-w-full gap-3 overflow-x-auto pb-2"
        >
          {strip.items.map((item) => (
            <article
              key={`${item.slug}-${item.phase}-${item.date}`}
              data-testid="closing-soon-card"
              data-slug={item.slug}
              data-days-left={item.daysLeft}
              className="flex w-64 shrink-0 flex-col gap-2 rounded-card border border-fg/10 bg-surface p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium",
                    item.daysLeft <= 1
                      ? "bg-accent text-bg"
                      : item.daysLeft <= 7
                        ? "border border-accent/50 text-accent"
                        : "border border-fg/15 text-muted",
                  )}
                >
                  {urgency(item.daysLeft)}
                </span>
                <span className="text-xs text-muted">{formatDay(item.date, lang)}</span>
              </div>
              <Link
                to="/contest/$slug"
                params={{ slug: item.slug }}
                search={langSearch(lang)}
                className="line-clamp-2 text-base font-semibold leading-snug text-fg hover:text-accent"
              >
                {lang === "zh" ? item.nameZh : item.nameEn}
              </Link>
              <div className="mt-auto flex flex-wrap gap-1.5 text-xs text-muted">
                <span className="rounded-md border border-fg/15 px-2 py-0.5">
                  {t.phase[item.phase] ?? item.phase}
                </span>
                <span className="rounded-md border border-fg/15 px-2 py-0.5">
                  {venue(item.venue)}
                </span>
                {item.prizeUsd !== undefined ? (
                  <span
                    data-testid="closing-prize-badge"
                    className="rounded-md border border-accent/40 bg-accent/10 px-2 py-0.5 font-medium text-accent"
                  >
                    {formatPrizeUsd(item.prizeUsd, lang, { compact: true })}
                  </span>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
