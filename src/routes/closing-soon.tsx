import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { collectionHead, loadCollection } from "@/lib/collection-route";
import { langOf } from "@/lib/seo";

export const Route = createFileRoute("/closing-soon")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: () => loadCollection("closingSoon"),
  head: ({ match, loaderData }) => collectionHead("closingSoon", langOf(match.search), loaderData),
  component: ClosingSoonPage,
});

function ClosingSoonPage() {
  const { result, topicIndex } = Route.useLoaderData();
  return <CollectionPage collection="closingSoon" result={result} topicIndex={topicIndex} />;
}
