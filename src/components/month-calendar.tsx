import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { Contest, Lang } from "@/data/types";
import { formatDay, formatPhaseWhen, isLivePhase, publicContests, todayISO } from "@/lib/contest";
import { type DayEvent, monthEvents, monthMatrix, uniqueContests } from "@/lib/month-grid";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { langSearch } from "@/lib/site";

/** Names per cell before the "+N" overflow. The 3rd only shows from `sm` up. */
const MAX_NAMES = 3;
const MOBILE_MAX_NAMES = 2;

type Props = {
  year: number;
  month: number;
  contests: Contest[];
};

/** Where a picked day sits, so a pick from another month is ignored, not cleared. */
type Pick = { year: number; month: number; iso: string };

/**
 * Month grid: every day of `month` with the contests whose season phase covers
 * it. Clicking a day lists that day's phases underneath. Padding days from the
 * neighbouring months are layout only — not interactive, not filled.
 */
export function MonthCalendar({ year, month, contests }: Props) {
  const { lang, t } = useI18n();
  const today = todayISO();
  const [pick, setPick] = useState<Pick | null>(null);

  const weeks = useMemo(() => monthMatrix(year, month), [year, month]);
  // Calendar callers already pass the public list; filter again here so a seed
  // fallback or a future caller cannot paint an ended season on the grid.
  const shown = useMemo(() => publicContests(contests, today), [contests, today]);
  const byDay = useMemo(() => monthEvents(shown, year, month), [shown, year, month]);

  const selected = pick && pick.year === year && pick.month === month ? pick.iso : null;
  const dayEvents = selected ? (byDay.get(selected) ?? []) : [];

  return (
    <section data-testid="month-calendar" className="overflow-hidden rounded-card border border-fg/10 bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-fg/10 px-4 py-3">
        <h2 className="text-lg font-semibold">
          {t.months[month - 1]} · {year}
        </h2>
        <p className="text-sm text-muted">
          {byDay.size} {t.busyDays}
        </p>
      </div>

      <div className="grid grid-cols-7 border-b border-fg/10">
        {t.weekdays.map((label) => (
          <div key={label} className="py-2 text-center text-xs text-muted">
            {label}
          </div>
        ))}
      </div>

      {weeks.map((week) => (
        <div key={week[0]!.iso} className="grid grid-cols-7 border-b border-fg/5 last:border-b-0">
          {week.map((cell) => {
            const events = cell.inMonth ? byDay.get(cell.iso) : undefined;
            const named = events ? uniqueContests(events) : [];
            const isSelected = cell.iso === selected;
            const isToday = cell.iso === today;
            // Mobile hides the third name (`hidden sm:flex`), so its "+N" must
            // count from what is actually visible there; desktop keeps the
            // three-name cap. CSS-only keeps SSR and hydration identical.
            const mobileOverflow = named.length - MOBILE_MAX_NAMES;
            const desktopOverflow = named.length - MAX_NAMES;

            const body = (
              <>
                <span
                  className={cn(
                    "text-xs font-medium tabular-nums",
                    isToday
                      ? "text-accent underline decoration-accent/60 underline-offset-4"
                      : named.length
                        ? "text-fg"
                        : "text-muted",
                  )}
                >
                  {cell.day}
                </span>
                {named.length > 0 ? (
                  <span className="mt-0.5 flex min-w-0 flex-col gap-px">
                    {named.slice(0, MAX_NAMES).map((event, index) => (
                      <span
                        key={event.contest.id}
                        className={cn(
                          "flex min-w-0 items-center gap-1",
                          index === 2 && "hidden sm:flex",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            isLivePhase(event.phase) ? "bg-accent" : "bg-muted",
                          )}
                        />
                        <span
                          className={cn(
                            "truncate text-[0.625rem] leading-tight",
                            isLivePhase(event.phase) ? "text-fg" : "text-muted",
                          )}
                        >
                          {lang === "zh" ? event.contest.short_zh : event.contest.short_en}
                        </span>
                      </span>
                    ))}
                    {mobileOverflow > 0 ? (
                      <span className="text-[0.625rem] leading-tight text-muted sm:hidden">
                        +{mobileOverflow}
                      </span>
                    ) : null}
                    {desktopOverflow > 0 ? (
                      <span className="hidden text-[0.625rem] leading-tight text-muted sm:block">
                        +{desktopOverflow}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </>
            );

            if (!cell.inMonth) {
              return (
                <div key={cell.iso} className="min-h-20 bg-bg/40 p-1.5 opacity-50 sm:min-h-24">
                  <span className="text-xs text-muted tabular-nums">{cell.day}</span>
                </div>
              );
            }

            const eventCountLabel =
              named.length === 1
                ? t.calendarDayEventsOne
                : t.calendarDayEventsMany.replace("{n}", String(named.length));

            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => setPick({ year, month, iso: cell.iso })}
                aria-pressed={isSelected}
                aria-label={`${formatDay(cell.iso, lang)} · ${eventCountLabel}`}
                className={cn(
                  "flex min-h-20 flex-col items-start p-1.5 text-left transition-colors hover:bg-fg/5 sm:min-h-24 sm:p-2",
                  isSelected && "bg-accent/15 ring-1 ring-inset ring-accent",
                )}
              >
                {body}
              </button>
            );
          })}
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-4 border-t border-fg/10 px-4 py-2.5 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-accent" />
          {t.legendLive}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-muted" />
          {t.legendSignup}
        </span>
      </div>

      <div className="border-t border-fg/10 px-4 py-3">
        {!selected ? (
          <p className="text-sm text-muted">{t.pickDay}</p>
        ) : (
          <>
            <h3 className="text-sm font-medium">
              {month}/{Number(selected.slice(8, 10))} · {t.dayAgenda}
            </h3>
            {dayEvents.length === 0 ? (
              <p className="mt-2 text-sm text-muted">{t.noDayEvents}</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {dayEvents.map((event) => (
                  <DayRow key={`${event.contest.id}-${event.phase.start}-${event.phase.phase}`} event={event} lang={lang} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function DayRow({ event, lang }: { event: DayEvent; lang: Lang }) {
  const { t } = useI18n();
  const { contest, phase, kind } = event;
  const badge =
    kind === "start" ? t.phaseStart : kind === "end" ? t.phaseEnd : t.phaseRun;
  return (
    <li>
      <Link
        to="/contest/$slug"
        params={{ slug: contest.slug }}
        search={langSearch(lang)}
        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 text-sm hover:bg-fg/5"
      >
        <span className="flex flex-wrap items-baseline gap-2">
          <span className="font-medium">{lang === "zh" ? contest.short_zh : contest.short_en}</span>
          <span className="text-muted">{t.phase[phase.phase]}</span>
          <span
            className={cn(
              "rounded-full border px-1.5 py-0.5 text-[0.625rem]",
              isLivePhase(phase) ? "border-accent/50 text-accent" : "border-fg/15 text-muted",
            )}
          >
            {badge}
          </span>
        </span>
        <span className="text-xs text-muted">{formatPhaseWhen(phase, lang)}</span>
      </Link>
    </li>
  );
}
