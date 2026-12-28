import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { collectionHead, loadCollection } from "@/lib/collection-route";
import { langOf } from "@/lib/seo";
import { catalogErrorHeaders } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

export const Route = createFileRoute("/online")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: () => loadCollection("online"),
  head: ({ match, loaderData }) => collectionHead("online", langOf(match.search), loaderData, match.status),
  component: OnlinePage,
});

function OnlinePage() {
  const { result, topicIndex } = Route.useLoaderData();
  return <CollectionPage collection="online" result={result} topicIndex={topicIndex} />;
}
