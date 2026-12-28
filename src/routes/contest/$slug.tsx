import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import type { Contest, Lang } from "@/data/types";
import { ContestCard } from "@/components/contest-card";
import { ContestNote } from "@/components/contest-note";
import { SubscribeCard } from "@/components/subscribe-card";
import { FavoriteButton } from "@/components/favorite-button";
import { StatusChip } from "@/components/status-chip";
import { TrustBadge, TrustWarning } from "@/components/trust-badge";
import { SourceList } from "@/components/source-list";
import { FeedbackForm } from "@/components/feedback-form";
import { ContestTeamSection } from "@/components/contest-team-section";
import { ContestCommentsSection } from "@/components/contest-comments-section";
import { contestIcsEvents, downloadIcs, formatPhaseWhen, isEnded, relatedContests, statusOf, timelinePhases, todayISO } from "@/lib/contest";
import { buildContestGoogleEventUrl, feedPath } from "@/lib/calendar-links";
import { useIcsDownloadLink } from "@/lib/use-ics-download";
import { IcsDownloadFeedback } from "@/components/ics-download-feedback";
import { StarInvite, useStarInvite } from "@/components/star-invite";
import { formatPrizeUsd } from "@/lib/prize";
import { contestForDetail } from "@/lib/catalog-source";
import { contestJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { Breadcrumbs } from "@/components/breadcrumb";
import { publicContestBySlug } from "@/lib/admin/console.functions";
import { getContestSources } from "@/lib/admin/sources.functions";
import { listContestComments, listTeamPosts } from "@/lib/community.functions";
import type { PublicComment, PublicTeamPost } from "@/lib/community";
import type { PublicSource } from "@/lib/sources";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { dictionary } from "@/i18n/dictionary";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

export const Route = createFileRoute("/contest/$slug")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  // `head()` has no React context, so this loader is what makes a per-contest
  // title and JSON-LD possible. The body reads the same row, so the visible
  // timeline and the JSON-LD dates cannot diverge.
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async ({
    params,
  }): Promise<{
    contest: Contest;
    sources: PublicSource[];
    comments: PublicComment[];
    teamPosts: PublicTeamPost[];
    origin: string;
  }> => {
    // A database/read failure must propagate to the safe 5xx error boundary;
    // only a real missing/hidden/ended row resolves to null and becomes 404.
    const contest = await loadPublicDataOrThrow(() => publicContestBySlug({ data: params.slug }));
    if (!contest) throw notFound();
    // The registry, not `contest.official_url` plus `extra_links`. Falling back to
    // the old flat list when the registry is empty would hide exactly the records
    // this signal exists to flag -- a contest nobody registered a source for must
    // say so, not quietly render the old unlabelled row.
    const [sources, comments, teamPosts, originData] = await Promise.all([
      getContestSources({ data: { slug: params.slug } }).catch(() => []),
      listContestComments({ data: { contestSlug: params.slug } })
        .then((result) => result.comments)
        .catch(() => []),
      listTeamPosts({ data: { contestSlug: params.slug } })
        .then((result) => result.posts)
        .catch(() => []),
      seoOriginLoader(),
    ]);
    return { contest, sources, comments, teamPosts, ...originData };
  },
  head: ({ match, matches, params, loaderData }) => {
    const lang = langOf(match.search);
    const contest = loaderData?.contest ?? null;
    const brand = dictionary[lang].siteName;
    // `loaderData` is absent when the loader throws `notFound()` (missing,
    // hidden, or ended contest). Render a noindex 404 head without JSON-LD so
    // hidden/ended records cannot leak into search results, while still using
    // the root loader's origin for safe absolute links.
    const rootOrigin = (matches[0]?.loaderData as { origin?: string } | undefined)?.origin;
    const origin = loaderData?.origin ?? rootOrigin;
    const path = `/contest/${params.slug}`;
    if (match.status === "error") {
      return seoHead({
        page: "notFound",
        lang,
        path,
        origin,
        title: `${dictionary[lang].catalogUnavailableTitle} · ${brand}`,
        description: dictionary[lang].catalogUnavailableBody,
        noindex: true,
      });
    }
    if (!contest) {
      return seoHead({ page: "notFound", lang, path, origin, noindex: true });
    }
    const years = contest.season
      .map((phase) => phase.start.slice(0, 4))
      .filter((year) => /^\d{4}$/.test(year))
      .sort();
    const yearHint = years.length
      ? years[0] === years[years.length - 1]
        ? years[0]!
        : `${years[0]}–${years[years.length - 1]}`
      : "";
    const name = lang === "zh" ? contest.name_zh : contest.name_en;
    const description =
      (lang === "zh" ? contest.summary_zh : contest.summary_en).trim() ||
      dictionary[lang].seo.contest.desc;
    return seoHead({
      page: "contest",
      lang,
      path,
      title: `${name}${yearHint ? ` ${yearHint}` : ""} · ${brand}`,
      description,
      jsonLd: contestJsonLd(contest, lang, todayISO(), origin),
      origin,
    });
  },
  notFoundComponent: ContestNotFound,
  component: ContestDetail,
});

function ContestNotFound() {
  const { lang, t } = useI18n();
  return (
    <div className="rounded-card border border-fg/10 bg-surface px-6 py-12">
      <h1 className="text-2xl font-semibold">{t.notFound}</h1>
      <p className="mt-2 text-sm text-muted">{t.notFoundBody}</p>
      <Link to="/contest" search={langSearch(lang)} className="mt-6 inline-flex h-11 items-center text-sm font-medium text-accent">
        {t.back}
      </Link>
    </div>
  );
}

function ContestDetail() {
  const { slug } = Route.useParams();
  const { contest: loaded, sources, comments, teamPosts } = Route.useLoaderData();
  const { lang, t } = useI18n();
  const { catalog, catalogReady, hiddenSlugs } = useAtlas();
  const heroStar = useStarInvite();
  const timelineStar = useStarInvite();
  const contestIcsHref = feedPath(lang, { slug });
  const contestIcs = useIcsDownloadLink({
    href: contestIcsHref,
    fallbackFilename: `${slug}.ics`,
    onSuccess: heroStar.notify,
  });
  // The loader row is the database record (the same one JSON-LD uses). The
  // catalog is that store once the root loader succeeded. Neither path paints
  // the seed file over a row the server already read.
  const today = todayISO();
  const contest: Contest | undefined = contestForDetail(loaded, catalog, slug);
  // Not in the seed yet — most likely an admin-created contest. Hold the
  // skeleton until the DB catalog settles rather than flashing "not found".
  if (!contest && !catalogReady) {
    return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }

  if (!contest || hiddenSlugs.includes(contest.slug) || isEnded(contest, today)) {
    return <ContestNotFound />;
  }

  const name = lang === "zh" ? contest.name_zh : contest.name_en;
  const other = lang === "zh" ? contest.name_en : contest.name_zh;
  const pick = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const sites = lang === "zh" ? contest.sites_zh : contest.sites_en;
  const team =
    contest.format.team === "both" ? `${t.teamIndividual} / ${t.teamTeam}` : contest.format.team === "team" ? t.teamTeam : t.teamIndividual;
  const venue =
    contest.format.venue === "hybrid"
      ? `${t.venueOnline} / ${t.venueOnsite}`
      : contest.format.venue === "online"
        ? t.venueOnline
        : t.venueOnsite;
  const audience =
    contest.audience === "middle" ? t.audMiddle : contest.audience === "college" ? t.audCollege : t.audOpen;
  const related = relatedContests(catalog, contest);
  const phases = timelinePhases(contest);
  const googleEventUrl = buildContestGoogleEventUrl({
    contest,
    lang,
    phaseLabel: (phase) => t.phase[phase] ?? phase,
    today,
  });
  const exportAll = () => {
    const ok = downloadIcs(
      `${contest.slug}.ics`,
      contestIcsEvents(contest, lang, (phase) => t.phase[phase] ?? phase),
    );
    if (ok) timelineStar.notify();
  };

  return (
    <article className="space-y-8">
      <div>
        <Breadcrumbs
          items={[
            { name: t.navHome, path: "/" },
            { name: t.navContests, path: "/contest" },
            { name },
          ]}
        />
        <Link to="/contest" search={langSearch(lang)} className="mt-3 inline-flex text-sm text-accent">
          {t.back}
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-accent">{pick(contest.short_zh, contest.short_en)}</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">{name}</h1>
            <p className="mt-1 text-sm text-muted">{other}</p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <StatusChip status={statusOf(contest, today)} />
            {contest.prize_usd !== undefined ? (
              <span
                data-testid="detail-prize"
                className="inline-flex items-center rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-sm font-medium text-accent"
              >
                {t.cashPrize} · {formatPrizeUsd(contest.prize_usd, lang)}
              </span>
            ) : null}
          </div>
        </div>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-fg">{pick(contest.summary_zh, contest.summary_en)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href={contest.official_url}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
          >
            {t.official}
          </a>
          <FavoriteButton slug={contest.slug} />
          {googleEventUrl ? (
            <a
              href={googleEventUrl}
              target="_blank"
              rel="noreferrer noopener"
              data-testid="contest-google-calendar"
              className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm font-medium text-fg"
            >
              {t.addGoogleCalendar}
            </a>
          ) : null}
          <a
            href={contestIcsHref}
            download
            onClick={contestIcs.onClick}
            aria-busy={contestIcs.pending || undefined}
            aria-disabled={contestIcs.pending}
            data-testid="contest-apple-outlook-ics"
            className={
              "inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm font-medium text-fg" +
              (contestIcs.pending ? " opacity-60" : "")
            }
          >
            {t.appleOutlookIcs}
          </a>
          {contest.extra_links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm"
            >
              {pick(link.label_zh, link.label_en)}
            </a>
          ))}
        </div>
        <IcsDownloadFeedback failed={contestIcs.failed} onRetry={contestIcs.retry} className="mt-2" />
        <StarInvite invite={heroStar} className="mt-3" />
      </div>

      <dl className="grid gap-3 sm:grid-cols-2">
        <Fact title={t.organizer} body={pick(contest.organizer_zh, contest.organizer_en)} />
        <Fact title={t.who} body={audience} />
        <Fact title={t.how} body={`${team} · ${venue}\n${pick(contest.rules_zh, contest.rules_en)}`} />
        <Fact title={t.focus} body={pick(contest.focus_zh, contest.focus_en)} />
        {contest.prize_usd !== undefined ? (
          <Fact title={t.prizePool} body={formatPrizeUsd(contest.prize_usd, lang)} />
        ) : null}
        <Fact title={t.awards} body={pick(contest.awards_zh, contest.awards_en)} />
        <Fact title={t.weight} body={pick(contest.weight_zh, contest.weight_en)} />
      </dl>

      <ContestNote slug={contest.slug} />

      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">{t.timeline}</h2>
          {phases.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <SubscribeCard slug={contest.slug} compact />
              <button type="button" onClick={exportAll} className="h-11 rounded-lg border border-fg/15 px-3 text-sm">
                {t.addAll}
              </button>
            </div>
          ) : null}
        </div>
        <StarInvite invite={timelineStar} className="mt-3" />
        {contest.periodic ? <p className="mt-3 text-sm text-muted">{t.noIcs}</p> : null}
        <ol className="mt-4 space-y-3">
          {phases.map((phase) => (
            <li key={`${phase.start}-${phase.phase}-${phase.note_en}`} className="rounded-card border border-fg/10 bg-surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{t.phase[phase.phase]}</p>
                <p className="text-sm text-muted">{formatPhaseWhen(phase, lang)}</p>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-fg">{pick(phase.note_zh, phase.note_en)}</p>
              <button
                type="button"
                className="mt-3 h-11 text-sm font-medium text-accent"
                onClick={() => {
                  const ok = downloadIcs(`${contest.slug}-${phase.start}.ics`, [
                    {
                      uid: `${contest.slug}-${phase.start}-${phase.phase}@contest-atlas`,
                      start: phase.start,
                      end: phase.end,
                      title: `${pick(contest.short_zh, contest.short_en)} · ${t.phase[phase.phase]}`,
                      description: pick(phase.note_zh, phase.note_en),
                      url: contest.official_url,
                    },
                  ]);
                  if (ok) timelineStar.notify();
                }}
              >
                {t.addCalendar}
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">{t.confirm}</p>
        <p className="mt-1 text-xs text-muted">{t.timezoneNote}</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">{t.sites}</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed">
          {sites.map((site) => (
            <li key={site} className="rounded-lg border border-fg/10 bg-surface px-3 py-3">
              {site}
            </li>
          ))}
        </ul>
      </section>

      <SourceList sources={sources} lang={lang} />

      <TrustWarning
        updatedAt={contest.updatedAt}
        verifiedAt={contest.verifiedAt}
        lang={lang}
      />

      <TrustBadge
        updatedAt={contest.updatedAt}
        verifiedAt={contest.verifiedAt}
        lang={lang}
        className="mt-2"
      />

      <ContestTeamSection contest={contest} initialPosts={teamPosts} />

      <ContestCommentsSection contest={contest} initialComments={comments} />

      <FeedbackForm contestSlug={contest.slug} className="mt-4" />

      {related.length > 0 ? (
        <section>
          <h2 className="text-xl font-semibold">{t.related}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((item) => (
              <ContestCard key={item.id} contest={item} />
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}

function Fact({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-card border border-fg/10 bg-surface p-4">
      <dt className="text-xs font-medium tracking-wide text-accent">{title}</dt>
      <dd className="mt-2 text-sm leading-relaxed whitespace-pre-line text-fg">{body}</dd>
    </div>
  );
}
