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

export const Route = createFileRoute("/saved")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) => seoHead({ page: "saved", lang: langOf(match.search), path: "/saved", origin: loaderData?.origin }),
  component: SavedPage,
});

function SavedPage() {
  const { lang, t } = useI18n();
  const { authPending, signedIn, ready, slugs, catalog } = useAtlas();
  const items = publicContests(catalog, todayISO()).filter((contest) => slugs.includes(contest.slug));

  if (authPending || (signedIn && !ready)) {
    return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }

  if (!signedIn) {
    return (
      <div className="rounded-card border border-dashed border-fg/15 px-4 py-12 text-center">
        <h1 className="text-2xl font-semibold">{t.savedTitle}</h1>
        <p className="mt-2 text-sm text-muted">{t.savedEmptyBody}</p>
        <Link to="/login" search={{ lang }} className="mt-4 inline-flex h-11 items-center text-sm font-medium text-accent">
          {t.signIn}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.savedTitle}</h1>
        <p className="mt-2 text-sm text-muted">{resultsCount(items.length, lang, t.results)}</p>
      </div>
      <SavedExportBar />
      {items.length === 0 ? (
        <div className="rounded-card border border-dashed border-fg/15 px-4 py-12 text-center">
          <h2 className="text-lg font-semibold">{t.savedEmpty}</h2>
          <p className="mt-2 text-sm text-muted">{t.savedEmptyBody}</p>
          <Link to="/contest" search={{ lang }} className="mt-4 inline-flex h-11 items-center text-sm font-medium text-accent">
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
