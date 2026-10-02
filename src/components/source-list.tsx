import type { Lang } from "@/data/types";
import {
  groupSourcesByKind,
  sourceDisplayLabel,
  sourceKindLabel,
  type PublicSource,
  type SourceState,
} from "@/lib/sources";
import { formatDay } from "@/lib/contest";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/**
 * "Where these dates come from."
 *
 * The detail page used to print one flat row of anchors — the organizer's page and
 * a couple of third-party calendars, indistinguishable, with nothing saying when
 * anyone last opened either. A reader deciding whether to trust a date had nothing
 * to go on, which is the whole reason this site bothers to record sources at all.
 *
 * So each link says three things: what kind of source it is (grouped, organizer
 * first, aggregators last), whether it is still the organizers' own page, and when
 * a human last opened it. That last one is the honest bit: "未核对" is rendered as
 * 未核对, never as today's date or the contest's write time. A link nobody has
 * opened and one opened this morning must not look the same.
 *
 * Broken links stay in the list. A site that moved is exactly the link a reader has
 * bookmarked, and deleting it would leave them with a dead bookmark and no story.
 */
export function SourceList({
  sources,
  lang,
  className,
}: {
  sources: readonly PublicSource[];
  lang?: Lang;
  className?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const activeLang = lang ?? i18n.lang;

  if (sources.length === 0) {
    // Say so rather than rendering an empty section. An empty list is itself a
    // fact about how well-maintained this record is.
    return (
      <section className={className} data-source-list="empty">
        <h2 className="text-xl font-semibold">{t.sourcesAdminTitle}</h2>
        <p className="mt-3 text-sm text-muted">{t.sourceNoSources}</p>
      </section>
    );
  }

  const groups = groupSourcesByKind(sources);
  const hasThirdParty = sources.some((source) => !source.firstParty);

  return (
    <section className={className} data-source-list="ok">
      <h2 className="text-xl font-semibold">{t.sourcesAdminTitle}</h2>
      {hasThirdParty ? <p className="mt-2 text-sm text-muted">{t.sourceKindHint}</p> : null}

      <div className="mt-3 space-y-4">
        {groups.map((group) => (
          <div key={group.kind}>
            <h3 className="text-xs font-medium uppercase tracking-wide text-accent">
              {sourceKindLabel(group.kind, t)}
            </h3>
            <ul className="mt-2 space-y-2">
              {group.sources.map((source) => (
                <SourceRowItem key={source.id} source={source} lang={activeLang} t={t} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function SourceRowItem({
  source,
  lang,
  t,
}: {
  source: PublicSource;
  lang: Lang;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const label = sourceDisplayLabel(source, lang);
  const note = (lang === "zh" ? source.noteZh : source.noteEn) || (lang === "zh" ? source.noteEn : source.noteZh);
  // Formatted here rather than on the server: the day is the same fact either way,
  // and this keeps the loader from having to know the language.
  const checkedLabel = source.checkedAt ? formatDay(source.checkedAt, lang) : null;
  return (
    <li
      className="rounded-card border border-fg/10 bg-surface px-3 py-3"
      data-source-state={source.state}
      data-source-kind={source.kind}
      data-source-first-party={source.firstParty ? "yes" : "no"}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <a
          href={source.href}
          target="_blank"
          rel="noreferrer noopener"
          className="text-sm font-medium text-fg underline underline-offset-4 hover:text-accent"
        >
          {label}
        </a>
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {!source.firstParty ? (
            <span className="rounded border border-fg/15 px-1.5 py-0.5">{t.sourceThirdParty}</span>
          ) : null}
          <StateChip state={source.state} checkedLabel={checkedLabel} t={t} />
        </span>
      </div>
      <p className="mt-1 break-all text-xs text-muted">{source.href}</p>
      {note ? <p className="mt-1 text-xs leading-relaxed text-muted">{note}</p> : null}
    </li>
  );
}

/**
 * The check state, and the date it refers to.
 *
 * `unchecked` gets the same visual weight as `stale` on purpose: on a young
 * registry "nobody has opened this" is the common case, and a badge that appears
 * on nearly every row stops being read. It is not dressed as a warning — it is
 * stated, which is the honest amount of alarm for "we don't know".
 */
function StateChip({
  state,
  checkedLabel,
  t,
}: {
  state: SourceState;
  checkedLabel: string | null;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const text =
    state === "broken"
      ? t.sourceBroken
      : state === "unchecked"
        ? t.sourceUnchecked
        : state === "stale"
          ? t.sourceStale
          : checkedLabel
            ? `${t.sourceChecked} · ${t.sourceCheckedOn} ${checkedLabel}`
            : t.sourceChecked;
  const tone =
    state === "broken"
      ? "border-red-500/40 text-red-600 dark:text-red-400"
      : state === "stale"
        ? "border-amber-500/40 text-amber-700 dark:text-amber-300"
        : "border-fg/15";
  return (
    <span className={cn("rounded border px-1.5 py-0.5", tone)} data-source-chip={state}>
      {text}
    </span>
  );
}
