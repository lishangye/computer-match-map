import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { listPublicContests } from "@/lib/admin/console.functions";
import { buildCollection, type CollectionResult } from "@/lib/collections";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";

const PATH = "/open-to-all";

export const Route = createFileRoute("/open-to-all")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: async (): Promise<{ result: CollectionResult; origin: string }> => {
    try {
      const contests = await listPublicContests();
      return {
        result: buildCollection("openToAll", contests, todayISO()),
        ...(await seoOriginLoader()),
      };
    } catch {
      return {
        result: buildCollection("openToAll", [], todayISO()),
        ...(await seoOriginLoader()),
      };
    }
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    return seoHead({
      page: "openToAll",
      lang,
      path: PATH,
      origin: loaderData?.origin,
      jsonLd: collectionJsonLd({
        page: "openToAll",
        lang,
        path: PATH,
        contests: loaderData?.result.contests ?? [],
        origin: loaderData?.origin,
      }),
    });
  },
  component: OpenToAllPage,
});

function OpenToAllPage() {
  const { result } = Route.useLoaderData();
  return <CollectionPage collection="openToAll" result={result} />;
}
