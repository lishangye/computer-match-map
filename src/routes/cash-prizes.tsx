import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { collectionHead, loadCollection } from "@/lib/collection-route";
import { langOf } from "@/lib/seo";

export const Route = createFileRoute("/cash-prizes")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: () => loadCollection("cashPrizes"),
  head: ({ match, loaderData }) => collectionHead("cashPrizes", langOf(match.search), loaderData),
  component: CashPrizesPage,
});

function CashPrizesPage() {
  const { result, topicIndex } = Route.useLoaderData();
  return <CollectionPage collection="cashPrizes" result={result} topicIndex={topicIndex} />;
}
