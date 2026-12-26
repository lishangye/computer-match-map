import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { listPublicContests } from "@/lib/admin/console.functions";
import { buildCollection, type CollectionResult } from "@/lib/collections";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";

const PATH = "/closing-soon";

export const Route = createFileRoute("/closing-soon")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: async (): Promise<{ result: CollectionResult; origin: string }> => {
    try {
      const contests = await listPublicContests();
      return {
        result: buildCollection("closingSoon", contests, todayISO()),
        ...(await seoOriginLoader()),
      };
    } catch {
      return {
        result: buildCollection("closingSoon", [], todayISO()),
        ...(await seoOriginLoader()),
      };
    }
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    return seoHead({
      page: "closingSoon",
      lang,
      path: PATH,
      origin: loaderData?.origin,
      jsonLd: collectionJsonLd({
        page: "closingSoon",
        lang,
        path: PATH,
        contests: loaderData?.result.contests ?? [],
        origin: loaderData?.origin,
      }),
    });
  },
  component: ClosingSoonPage,
});

function ClosingSoonPage() {
  const { result } = Route.useLoaderData();
  return <CollectionPage collection="closingSoon" result={result} />;
}
