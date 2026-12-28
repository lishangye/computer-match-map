import { Link, createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { ContestCard } from "@/components/contest-card";
import { SavedExportBar } from "@/components/saved-export";
import { useAtlas } from "@/lib/atlas-state";
import { publicContests, todayISO } from "@/lib/contest";
import { useI18n } from "@/lib/i18n";
import { resultsCount } from "@/lib/plural";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";

export const Route = createFileRoute("/saved")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) =>
    seoHead({
      page: "saved",
      lang: langOf(match.search),
      path: "/saved",
      origin: loaderData?.origin,
      robots: "noindex, nofollow",
    }),
  component: SavedPage,
});

function SavedPage() {
  const { lang, t } = useI18n();
  const { authPending, signedIn, ready, slugs, catalog } = useAtlas();
  const items = publicContests(catalog, todayISO()).filter((contest) => slugs.includes(contest.slug));

  if (authPending || !ready) {
    return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.savedTitle}</h1>
        <p className="mt-2 text-sm text-muted">{resultsCount(items.length, lang, t.results)}</p>
      </div>
      {!signedIn ? (
        <div
          data-testid="guest-saved-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-accent/30 bg-accent/5 p-4"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold">{t.guestBannerTitle}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">{t.guestBannerBody}</p>
          </div>
          <Link
            to="/login"
            search={langSearch(lang)}
            className="inline-flex h-11 shrink-0 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
          >
            {t.signIn}
          </Link>
        </div>
      ) : null}
      <SavedExportBar />
      {items.length === 0 ? (
        <div className="rounded-card border border-dashed border-fg/15 px-4 py-12 text-center">
          <h2 className="text-lg font-semibold">{t.savedEmpty}</h2>
          <p className="mt-2 text-sm text-muted">{t.savedEmptyBody}</p>
          <Link to="/contest" search={langSearch(lang)} className="mt-4 inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.navContests}
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((contest) => (
            <ContestCard key={contest.id} contest={contest} />
          ))}
        </div>
      )}
    </div>
  );
}
