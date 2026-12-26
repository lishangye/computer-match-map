import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { listPublicContests } from "@/lib/admin/console.functions";
import { buildCollection, type CollectionResult } from "@/lib/collections";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";

const PATH = "/online";

export const Route = createFileRoute("/online")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: async (): Promise<{ result: CollectionResult; origin: string }> => {
    try {
      const contests = await listPublicContests();
      return {
        result: buildCollection("online", contests, todayISO()),
        ...(await seoOriginLoader()),
      };
    } catch {
      return {
        result: buildCollection("online", [], todayISO()),
        ...(await seoOriginLoader()),
      };
    }
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    return seoHead({
      page: "online",
      lang,
      path: PATH,
      origin: loaderData?.origin,
      jsonLd: collectionJsonLd({
        page: "online",
        lang,
        path: PATH,
        contests: loaderData?.result.contests ?? [],
        origin: loaderData?.origin,
      }),
    });
  },
  component: OnlinePage,
});

function OnlinePage() {
  const { result } = Route.useLoaderData();
  return <CollectionPage collection="online" result={result} />;
}
