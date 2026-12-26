import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { listPublicContests } from "@/lib/admin/console.functions";
import { buildCollection, type CollectionResult } from "@/lib/collections";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";

const PATH = "/cash-prizes";

export const Route = createFileRoute("/cash-prizes")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: async (): Promise<{ result: CollectionResult; origin: string }> => {
    try {
      const contests = await listPublicContests();
      return {
        result: buildCollection("cashPrizes", contests, todayISO()),
        ...(await seoOriginLoader()),
      };
    } catch {
      return {
        result: buildCollection("cashPrizes", [], todayISO()),
        ...(await seoOriginLoader()),
      };
    }
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    return seoHead({
      page: "cashPrizes",
      lang,
      path: PATH,
      origin: loaderData?.origin,
      jsonLd: collectionJsonLd({
        page: "cashPrizes",
        lang,
        path: PATH,
        contests: loaderData?.result.contests ?? [],
        origin: loaderData?.origin,
      }),
    });
  },
  component: CashPrizesPage,
});

function CashPrizesPage() {
  const { result } = Route.useLoaderData();
  return <CollectionPage collection="cashPrizes" result={result} />;
}
