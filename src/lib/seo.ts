import type { Contest, Lang } from "@/data/types";
// Relative, not `@/`: this module is exercised by `node --test` through
// `seo.test.ts`, and bare node cannot resolve the path alias. Same reason
// `contest.ts` and `export.ts` use relative paths.
import { dictionary } from "../i18n/dictionary.ts";
import { absoluteUrl, alternates } from "./site.ts";

/**
 * Keys of the `seo` dictionary block, one per indexable page.
 *
 * The bilingual dictionary is the single registry (including `/teams`), so a
 * new page cannot be rendered without matching zh/en title and description.
 */
export type SeoPage = keyof (typeof dictionary)["zh"]["seo"];

type HeadMeta = { title: string } | { name: string; content: string } | Record<string, string>;
// `hrefLang` is React's prop name and is emitted with that casing, which is fine:
// HTML attribute names are case-insensitive, so any parser lowercases it to
// `hreflang`. The lowercase spelling is rejected by React on the client
// ("Invalid DOM property"), and it is only the XML side of this feature — the
// sitemap — that is genuinely case-sensitive.
type HeadLink = { rel: string; href: string; hrefLang?: string; type?: string; title?: string };
type HeadScript = { type: string; children: string };

export type SeoHead = {
  meta: HeadMeta[];
  links: HeadLink[];
  scripts?: HeadScript[];
};

export type SeoInput = {
  page: SeoPage;
  lang: Lang;
  /** App path this head describes, e.g. `/contest/noip`. */
  path: string;
  title?: string;
  description?: string;
  /** Extra JSON-LD graph, serialized into one `application/ld+json` block. */
  jsonLd?: unknown;
  /**
   * Absolute origin from the route loader. Required during SSR; without it the
   * URLs fall back to an invalid host, which is loud on purpose.
   */
  origin?: string;
};

/**
 * Per-page `<head>`.
 *
 * Until this, `__root.tsx` held the only `head()` in the app, so every contest
 * page advertised the same title and description — to a crawler they were one
 * page. This adds a real title/description per route plus the two things a
 * bilingual site most conspicuously lacked: a `canonical` that keeps filter
 * queries from splitting ranking, and `hreflang` tying the zh and en versions
 * together. The bare path is the default English page; Chinese carries
 * `?lang=zh`.
 *
 * No `og:*`/`twitter:*` on purpose: the workspace PWA injector owns those and
 * overwrites whatever a route sets.
 */
export function seoHead({ page, lang, path, title, description, jsonLd, origin }: SeoInput): SeoHead {
  const copy = dictionary[lang].seo[page];
  const { zh, en } = alternates(path, origin);

  const head: SeoHead = {
    meta: [
      { title: title ?? copy.title },
      { name: "description", content: description ?? copy.desc },
    ],
    links: [
      { rel: "canonical", href: absoluteUrl(path, origin) },
      { rel: "alternate", hrefLang: "zh-CN", href: zh },
      { rel: "alternate", hrefLang: "en", href: en },
      { rel: "alternate", hrefLang: "x-default", href: en },
      // Feed autodiscovery. Notices are not pages, so they are absent from the
      // sitemap; without this link nothing tells a reader that the site has a
      // machine-readable announcement stream at all. Absolute, because a
      // relative feed href is ignored by several readers.
      { rel: "alternate", type: "application/rss+xml", title: "Contest Atlas notices", href: absoluteUrl("/feed.xml", origin) },
      { rel: "alternate", type: "application/atom+xml", title: "Contest Atlas notices (Atom)", href: absoluteUrl("/atom.xml", origin) },
    ],
  };

  if (jsonLd) {
    // `</script>` inside a string would close the tag early; the backslash form
    // is valid JSON and inert in HTML.
    const json = JSON.stringify(jsonLd).replaceAll("</", "<\\/");
    head.scripts = [{ type: "application/ld+json", children: json }];
  }

  return head;
}

/** Read `?lang` out of a validated search object; anything unexpected is en. */
export function langOf(search: unknown): Lang {
  const value = (search as { lang?: unknown } | undefined)?.lang;
  return value === "zh" ? "zh" : "en";
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Date-only, unless the phase carries an explicit Asia/Shanghai clock time. */
function schemaDay(day: string, time?: string): string {
  return time && CLOCK.test(time) ? `${day}T${time}:00+08:00` : day;
}

const ATTENDANCE: Record<Contest["format"]["venue"], string> = {
  online: "https://schema.org/OnlineEventAttendanceMode",
  onsite: "https://schema.org/OfflineEventAttendanceMode",
  hybrid: "https://schema.org/MixedEventAttendanceMode",
};

/**
 * JSON-LD graph for an editorial collection landing page: a `CollectionPage`
 * plus one `ItemList` of its current public contests. Kept beside
 * `contestJsonLd` so both consumers share the same origin rules and language
 * handling.
 */
export function collectionJsonLd({
  page,
  lang,
  path,
  contests,
  origin,
}: {
  page: SeoPage;
  lang: Lang;
  path: string;
  contests: readonly Pick<Contest, "slug" | "name_zh" | "name_en">[];
  origin?: string;
}): unknown {
  const copy = dictionary[lang].seo[page];
  const url = absoluteUrl(path, origin);
  const listId = `${url}#items`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": url,
        name: copy.title,
        description: copy.desc,
        url,
        inLanguage: lang === "zh" ? "zh-CN" : "en",
        isPartOf: { "@id": absoluteUrl("/", origin) },
        mainEntity: { "@id": listId },
      },
      {
        "@type": "ItemList",
        "@id": listId,
        numberOfItems: contests.length,
        itemListOrder: "https://schema.org/ItemListOrderAscending",
        itemListElement: contests.map((contest, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteUrl(`/contest/${contest.slug}`, origin),
          name: lang === "zh" ? contest.name_zh : contest.name_en,
        })),
      },
    ],
  };
}

/**
 * JSON-LD graph for a contest page: the page itself plus one `Event` per
 * season phase.
 *
 * Each phase is its own `Event` rather than one event with sub-events because
 * that is the shape search engines render as a date in the result — a
 * registration window and a final three months apart are not one occurrence.
 */
export function contestJsonLd(contest: Contest, lang: Lang, today: string, origin?: string): unknown {
  const page = absoluteUrl(`/contest/${contest.slug}`, origin);
  const name = (zh: string, en: string) => (lang === "zh" ? zh : en);

  const events = [...contest.season]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((phase) => ({
      "@type": "Event",
      "@id": `${page}#${phase.start}-${phase.phase}`,
      name: `${name(contest.short_zh, contest.short_en)} · ${phase.phase}`,
      startDate: schemaDay(phase.start, phase.start_time),
      // schema.org endDate is inclusive, same convention as the season data.
      // A clock time is attached as Asia/Shanghai; a date-only phase stays a date.
      endDate: schemaDay(phase.end, phase.end_time),
      description: name(phase.note_zh, phase.note_en),
      url: page,
      eventStatus:
        phase.end < today
          ? "https://schema.org/EventCompleted"
          : "https://schema.org/EventScheduled",
      eventAttendanceMode: ATTENDANCE[contest.format.venue],
      isAccessibleForFree: true,
      organizer: { "@type": "Organization", name: name(contest.organizer_zh, contest.organizer_en) },
      superEvent: { "@id": page },
    }));

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": page,
        name: name(contest.name_zh, contest.name_en),
        description: name(contest.summary_zh, contest.summary_en),
        url: page,
        inLanguage: lang === "zh" ? "zh-CN" : "en",
        isPartOf: { "@id": absoluteUrl("/contest", origin) },
      },
      ...events,
    ],
  };
}
