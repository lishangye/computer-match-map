import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { collectionHead, loadCollection } from "@/lib/collection-route";
import { langOf } from "@/lib/seo";

export const Route = createFileRoute("/ai")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: () => loadCollection("ai"),
  head: ({ match, loaderData }) => collectionHead("ai", langOf(match.search), loaderData),
  component: AiPage,
});

function AiPage() {
  const { result, topicIndex } = Route.useLoaderData();
  return <CollectionPage collection="ai" result={result} topicIndex={topicIndex} />;
}
