import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { collectionHead, loadCollection } from "@/lib/collection-route";
import { langOf } from "@/lib/seo";

export const Route = createFileRoute("/open-to-all")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: () => loadCollection("openToAll"),
  head: ({ match, loaderData }) => collectionHead("openToAll", langOf(match.search), loaderData),
  component: OpenToAllPage,
});

function OpenToAllPage() {
  const { result, topicIndex } = Route.useLoaderData();
  return <CollectionPage collection="openToAll" result={result} topicIndex={topicIndex} />;
}
