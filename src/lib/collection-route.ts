import type { Lang } from "@/data/types";
import { listPublicContests } from "@/lib/admin/console.functions";
import { buildCollection, COLLECTION_PATHS, type CollectionId, type CollectionResult } from "@/lib/collections";
import { todayISO } from "@/lib/contest";
import { collectionJsonLd, seoHead, type SeoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { buildTopicIndex, type TopicIndex } from "@/lib/topics";
import { dictionary, type Dict } from "@/i18n/dictionary";
import { loadPublicDataOrThrow } from "@/lib/catalog-load";

export type CollectionLoaderData = {
  result: CollectionResult;
  topicIndex: TopicIndex;
  origin: string;
};

export async function loadCollection(id: CollectionId): Promise<CollectionLoaderData> {
  const [contests, originData] = await Promise.all([
    loadPublicDataOrThrow(() => listPublicContests()),
    seoOriginLoader(),
  ]);
  const today = todayISO();
  return {
    result: buildCollection(id, contests, today),
    topicIndex: buildTopicIndex(contests, today),
    ...originData,
  };
}

export function collectionLabel(id: CollectionId, t: Dict): string {
  return id === "closingSoon"
    ? t.collectionClosingSoon
    : id === "ai"
      ? t.collectionAi
      : id === "cashPrizes"
        ? t.collectionCashPrizes
        : id === "online"
          ? t.collectionOnline
          : t.collectionOpenToAll;
}

export function collectionHead(
  id: CollectionId,
  lang: Lang,
  loaderData: Partial<CollectionLoaderData> | undefined,
  status?: string,
): SeoHead {
  const path = COLLECTION_PATHS[id];
  const dict = dictionary[lang];
  if (!loaderData?.result || status === "error") {
    const unavailable = status === "error";
    return seoHead({
      page: "notFound",
      lang,
      path,
      origin: loaderData?.origin,
      ...(unavailable
        ? {
            title: `${dict.catalogUnavailableTitle} · ${dict.siteName}`,
            description: dict.catalogUnavailableBody,
          }
        : {}),
      noindex: true,
    });
  }
  const contests = loaderData.result.contests;
  const empty = contests.length === 0;
  const label = collectionLabel(id, dict);
  return seoHead({
    page: id,
    lang,
    path,
    origin: loaderData.origin,
    robots: empty ? "noindex, follow" : "index, follow",
    jsonLd: collectionJsonLd({
      page: id,
      lang,
      path,
      contests,
      origin: loaderData.origin,
      breadcrumbs: [
        { name: dict.navHome, path: "/" },
        { name: label, path },
      ],
    }),
  });
}
