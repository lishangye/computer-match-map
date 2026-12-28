import { Link } from "@tanstack/react-router";
import type { Category, Contest } from "@/data/types";
import { formatPhaseWhen, formatRange, nearestPhase, statusOf, todayISO } from "@/lib/contest";
import { formatPrizeUsd } from "@/lib/prize";
import { useI18n } from "@/lib/i18n";
import { StatusChip } from "@/components/status-chip";
import { FavoriteButton } from "@/components/favorite-button";
import { langSearch } from "@/lib/site";

const categoryKey = {
  oi: "catOi",
  algorithm: "catAlgorithm",
  ctf: "catCtf",
  systems: "catSystems",
  dev: "catDev",
  online: "catOnline",
  ai: "catAi",
} as const satisfies Record<Category, "catOi" | "catAlgorithm" | "catCtf" | "catSystems" | "catDev" | "catOnline" | "catAi">;

export function ContestCard({ contest, phaseYear }: { contest: Contest; phaseYear?: number }) {
  const { lang, t } = useI18n();
  const today = todayISO();
  const status = statusOf(contest, today);
  const name = lang === "zh" ? contest.name_zh : contest.name_en;
  const short = lang === "zh" ? contest.short_zh : contest.short_en;
  const summary = lang === "zh" ? contest.summary_zh : contest.summary_en;
  const phase = nearestPhase(contest, today);
  const yearPhases =
    phaseYear === undefined || contest.periodic
      ? []
      : contest.season
          .filter(
            (item) =>
              Number(item.start.slice(0, 4)) <= phaseYear &&
              Number(item.end.slice(0, 4)) >= phaseYear,
          )
          .sort((a, b) => a.start.localeCompare(b.start) || a.phase.localeCompare(b.phase));
  const yearWhen = yearPhases.length
    ? `${[...new Set(yearPhases.map((item) => t.phase[item.phase] ?? item.phase))].join(" / ")} · ${formatRange(
        yearPhases[0]!.start,
        yearPhases.map((item) => item.end).sort().at(-1)!,
        lang,
      )}`
    : t.confirm;
  const when = contest.periodic
    ? t.statusPeriodic
    : phaseYear !== undefined
      ? yearWhen
      : phase
        ? `${t.phase[phase.phase]} · ${formatPhaseWhen(phase, lang)}`
        : t.confirm;

  return (
    <article
      data-testid="contest-card"
      data-slug={contest.slug}
      className="flex h-full flex-col gap-3 rounded-card border border-fg/10 bg-surface p-4 transition-colors duration-200 hover:border-accent/40"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-accent">{short}</p>
          <h3 className="mt-1 text-lg font-semibold leading-snug text-fg">{name}</h3>
        </div>
        <StatusChip status={status} />
      </div>
      <p className="text-sm text-fg">{when}</p>
      <div className="flex flex-wrap gap-1.5">
        <p className="w-fit rounded-md border border-fg/15 px-2 py-1 text-xs text-muted">{t[categoryKey[contest.category]]}</p>
        {contest.prize_usd !== undefined ? (
          <p
            data-testid="prize-pill"
            className="w-fit rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent"
          >
            {t.cashPrize} · {formatPrizeUsd(contest.prize_usd, lang, { compact: true })}
          </p>
        ) : null}
      </div>
      <p className="line-clamp-3 text-sm leading-relaxed text-muted">{summary}</p>
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Link
          to="/contest/$slug"
          params={{ slug: contest.slug }}
          search={langSearch(lang)}
          className="inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
        >
          {t.details}
        </Link>
        <a
          href={contest.official_url}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm font-medium text-fg"
        >
          {t.official}
        </a>
        <FavoriteButton slug={contest.slug} />
      </div>
    </article>
  );
}

export function ContestSkeleton() {
  return (
    <div className="h-56 animate-pulse rounded-card border border-fg/10 bg-surface" aria-hidden="true">
      <div className="m-4 h-3 w-16 rounded bg-fg/10" />
      <div className="mx-4 h-5 w-2/3 rounded bg-fg/10" />
      <div className="mx-4 mt-4 h-3 w-1/2 rounded bg-fg/10" />
      <div className="mx-4 mt-3 h-12 rounded bg-fg/5" />
    </div>
  );
}
