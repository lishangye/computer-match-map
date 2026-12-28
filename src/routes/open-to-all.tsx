import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { CollectionPage } from "@/components/collection-page";
import { collectionHead, loadCollection } from "@/lib/collection-route";
import { langOf } from "@/lib/seo";
import { catalogErrorHeaders } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

export const Route = createFileRoute("/open-to-all")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: () => loadCollection("openToAll"),
  head: ({ match, loaderData }) => collectionHead("openToAll", langOf(match.search), loaderData, match.status),
  component: OpenToAllPage,
});

function OpenToAllPage() {
  const { result, topicIndex } = Route.useLoaderData();
  return <CollectionPage collection="openToAll" result={result} topicIndex={topicIndex} />;
}
