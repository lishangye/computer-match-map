import type { Contest, Lang, PhaseKey } from "@/data/types";
// Relative, not `@/`: this module is exercised by `node --test` through
// `seo.test.ts`, and bare node cannot resolve the path alias. Same reason
// `contest.ts` and `export.ts` use relative paths.
import { dictionary } from "../i18n/dictionary.ts";
import { absoluteUrl, alternates, canonicalUrl } from "./site.ts";

/**
 * Keys of the `seo` dictionary block, one per indexable page.
 *
 * The bilingual dictionary is the single registry, so a new page cannot be
 * rendered without matching zh/en title and description.
 */
export type SeoPage = keyof (typeof dictionary)["zh"]["seo"];

export type HeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string }
  | Record<string, string>;
// `hrefLang` is React's prop name and is emitted with that casing, which is fine:
// HTML attribute names are case-insensitive, so any parser lowercases it to
// `hreflang`. The lowercase spelling is rejected by React on the client
// ("Invalid DOM property"), and it is only the XML side of this feature — the
// sitemap — that is genuinely case-sensitive.
export type HeadLink = { rel: string; href: string; hrefLang?: string; type?: string; title?: string };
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
  /** Extra page-specific meta tags (e.g. the public Search Console verification tag). */
  extraMeta?: HeadMeta[];
  /** Robots policy. Private/auth/404 pages should pass a noindex value. */
  robots?: string;
  /** Shorthand for `robots: "noindex, follow"`. */
  noindex?: boolean;
  /** Extra JSON-LD graph, serialized into one `application/ld+json` block. */
  jsonLd?: unknown;
  /** Social preview image path/URL; defaults to the site's 1200×630 card. */
  image?: string;
  /**
   * Absolute origin from the route loader. Required during SSR; without it the
   * URLs fall back to an invalid host, which is loud on purpose.
   */
  origin?: string;
};

const DEFAULT_IMAGE_PATH = "/og.jpg";
const OG_IMAGE_WIDTH = "1200";
const OG_IMAGE_HEIGHT = "630";
const INTL_LOCALE: Record<Lang, string> = { zh: "zh_CN", en: "en_US" };

/**
 * Per-page `<head>`.
 *
 * Every route gets its own natural title/description, a self-referencing
 * canonical (English is the bare path, Chinese is `?lang=zh`), the complete
 * zh-CN/en/x-default alternate set, Open Graph/Twitter cards with an existing
 * preview image, and optional JSON-LD.
 *
 * Canonical URLs deliberately drop filters, sort keys, tracking parameters and
 * `?lang=en`; those are views of the same document. `?lang=zh` is the one
 * meaningful query parameter and stays on the Chinese canonical.
 */
export function seoHead({
  page,
  lang,
  path,
  title,
  description,
  extraMeta,
  robots,
  noindex,
  jsonLd,
  image,
  origin,
}: SeoInput): SeoHead {
  const copy = dictionary[lang].seo[page];
  const resolvedTitle = title?.trim() || copy.title;
  const resolvedDescription = description?.trim() || copy.desc;
  const canonical = canonicalUrl(path, lang, origin);
  const { zh, en } = alternates(path, origin);
  const siteName = dictionary[lang].siteName;
  const previewImage = absoluteUrl(image ?? DEFAULT_IMAGE_PATH, origin);
  const previewAlt = `${siteName} — ${resolvedTitle}`;
  const robotsContent = robots ?? (noindex ? "noindex, follow" : "index, follow");

  const head: SeoHead = {
    meta: [
      { title: resolvedTitle },
      { name: "description", content: resolvedDescription },
      { name: "robots", content: robotsContent },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: siteName },
      { property: "og:title", content: resolvedTitle },
      { property: "og:description", content: resolvedDescription },
      { property: "og:url", content: canonical },
      { property: "og:image", content: previewImage },
      { property: "og:image:width", content: OG_IMAGE_WIDTH },
      { property: "og:image:height", content: OG_IMAGE_HEIGHT },
      { property: "og:image:alt", content: previewAlt },
      { property: "og:locale", content: INTL_LOCALE[lang] },
      { property: "og:locale:alternate", content: INTL_LOCALE[lang === "zh" ? "en" : "zh"] },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: resolvedTitle },
      { name: "twitter:description", content: resolvedDescription },
      { name: "twitter:image", content: previewImage },
      { name: "twitter:image:alt", content: previewAlt },
      ...(extraMeta ?? []),
    ],
    links: [
      { rel: "canonical", href: canonical },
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
    head.scripts = [{ type: "application/ld+json", children: serializeJsonLd(jsonLd) }];
  }

  return head;
}

/** Read `?lang` out of a validated search object; anything unexpected is en. */
export function langOf(search: unknown): Lang {
  const value = (search as { lang?: unknown } | undefined)?.lang;
  return value === "zh" ? "zh" : "en";
}

/** Read `?lang` from a raw query string (server-side root loader). */
export function langOfSearchStr(searchStr: string | undefined): Lang {
  const value = new URLSearchParams(searchStr ?? "").get("lang");
  return value === "zh" ? "zh" : "en";
}

/**
 * Serialize JSON-LD safely for an HTML `<script>` body.
 *
 * Escaping every `<`, `>` and `&` (plus the two JavaScript line separators)
 * prevents `</script>` / `<!--` from closing or confusing the script element
 * while remaining valid JSON. Contest summaries, notes and organizer names are
 * operator/catalog text and must never be able to inject markup.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDay(day: string): boolean {
  if (!ISO_DAY.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

function daysInclusive(start: string, end: string): number {
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) + 1 : Number.NaN;
}

/** Date-only, unless the phase carries an explicit Asia/Shanghai clock time. */
function schemaDay(day: string, time?: string): string {
  return time && CLOCK.test(time) ? `${day}T${time}:00+08:00` : day;
}

const ATTENDANCE: Record<Contest["format"]["venue"], string> = {
  online: "https://schema.org/OnlineEventAttendanceMode",
  onsite: "https://schema.org/OfflineEventAttendanceMode",
  hybrid: "https://schema.org/MixedEventAttendanceMode",
};

/** Phases that represent an actual competition node, not sign-up or a workshop. */
const CONTEST_EVENT_PHASES: ReadonlySet<PhaseKey> = new Set([
  "prelim",
  "regional",
  "final",
  "contest",
]);

type EventCandidate = {
  phase: PhaseKey;
  start: string;
  end: string;
  start_time?: string;
  end_time?: string;
  note_zh?: string;
  note_en?: string;
};

function clockMinutes(value: string | undefined): number | null {
  if (!value || !CLOCK.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  if (hours === undefined || minutes === undefined) return null;
  return hours * 60 + minutes;
}

/**
 * Decide whether a season phase is a real, dated contest occurrence.
 *
 * Registration deadlines and workshops are not `Event`s; periodic series never
 * become one; malformed/inverted dates are dropped. A `regional` node spanning
 * more than a week is a multi-site season window (the record says dates differ
 * by site), not one weekend activity, so it stays visible in the UI without
 * being misrepresented as a standalone Event. Same-day clock times that run
 * backwards (for example 14:00 → 09:00) are not a valid occurrence.
 */
export function isDatedContestPhase(contest: Pick<Contest, "periodic">, phase: EventCandidate): boolean {
  if (contest.periodic) return false;
  if (!CONTEST_EVENT_PHASES.has(phase.phase)) return false;
  if (!isRealDay(phase.start) || !isRealDay(phase.end)) return false;
  if (phase.start > phase.end) return false;
  if (phase.phase === "regional") {
    const span = daysInclusive(phase.start, phase.end);
    if (!Number.isFinite(span) || span > 7) return false;
  }
  if (phase.start === phase.end) {
    const startMinutes = clockMinutes(phase.start_time);
    const endMinutes = clockMinutes(phase.end_time);
    if (startMinutes !== null && endMinutes !== null && endMinutes < startMinutes) return false;
  }
  return true;
}

type EventDateRange = { startDate: string; endDate?: string };

/**
 * Build schema.org start/end values without inventing missing clock times.
 * A date-only `endDate` would sort before an explicit same-day start time, so
 * it is omitted in that ambiguous case; a valid end time on a later day or the
 * same day is kept inclusive.
 */
function eventDateRange(phase: EventCandidate): EventDateRange | null {
  const startMinutes = clockMinutes(phase.start_time);
  const endMinutes = clockMinutes(phase.end_time);
  if (phase.start === phase.end) {
    if (startMinutes !== null && endMinutes !== null && endMinutes < startMinutes) return null;
    if (startMinutes !== null && endMinutes === null) {
      return { startDate: schemaDay(phase.start, phase.start_time) };
    }
  }
  return {
    startDate: schemaDay(phase.start, phase.start_time),
    endDate: schemaDay(phase.end, phase.end_time),
  };
}

function languageTag(lang: Lang): string {
  return lang === "zh" ? "zh-CN" : "en";
}

function localizedName(contest: Contest, lang: Lang): string {
  return lang === "zh" ? contest.name_zh : contest.name_en;
}

export type BreadcrumbItem = { name: string; path: string };

/** BreadcrumbList node for one language's canonical URLs. */
export function breadcrumbJsonLd({
  lang,
  origin,
  items,
  pageUrl,
}: {
  lang: Lang;
  origin?: string;
  items: readonly BreadcrumbItem[];
  pageUrl?: string;
}): unknown {
  const id = `${pageUrl ?? canonicalUrl(items.at(-1)?.path ?? "/", lang, origin)}#breadcrumb`;
  return {
    "@type": "BreadcrumbList",
    "@id": id,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: canonicalUrl(item.path, lang, origin),
    })),
  };
}

const WEBSITE_DESCRIPTION: Record<Lang, string> = {
  zh: "计算机竞赛双语介绍与赛程目录，按类型、受众、形式与日期筛选，并订阅日历。",
  en: "Bilingual computer contest introductions and schedules, filterable by category, audience, format and date, with calendar subscriptions.",
};

/** WebSite graph for the home page: site identity plus a safe site-search action. */
export function websiteJsonLd(lang: Lang, origin?: string): unknown {
  const siteName = dictionary[lang].siteName;
  const description = dictionary[lang].seo.home.desc || WEBSITE_DESCRIPTION[lang];
  const home = canonicalUrl("/", lang, origin);
  const contestBase = absoluteUrl("/contest", origin);
  const target = lang === "zh" ? `${contestBase}?q={search_term_string}&lang=zh` : `${contestBase}?q={search_term_string}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${home}#website`,
        name: siteName,
        alternateName: lang === "zh" ? "Contest Atlas" : "赛图",
        url: home,
        description,
        inLanguage: languageTag(lang),
        publisher: { "@type": "Organization", name: siteName, url: home },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: target },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "WebPage",
        "@id": home,
        url: home,
        name: dictionary[lang].seo.home.title,
        description,
        inLanguage: languageTag(lang),
        isPartOf: { "@id": `${home}#website` },
      },
    ],
  };
}

/** Generic WebPage + optional BreadcrumbList graph for editorial pages. */
export function webPageJsonLd({
  lang,
  path,
  name,
  description,
  origin,
  breadcrumbs,
}: {
  lang: Lang;
  path: string;
  name: string;
  description: string;
  origin?: string;
  breadcrumbs?: readonly BreadcrumbItem[];
}): unknown {
  const url = canonicalUrl(path, lang, origin);
  const home = canonicalUrl("/", lang, origin);
  const graph: unknown[] = [
    {
      "@type": "WebPage",
      "@id": url,
      url,
      name,
      description,
      inLanguage: languageTag(lang),
      isPartOf: { "@id": `${home}#website` },
      ...(breadcrumbs?.length ? { breadcrumb: { "@id": `${url}#breadcrumb` } } : {}),
    },
  ];
  if (breadcrumbs?.length) {
    graph.push(breadcrumbJsonLd({ lang, origin, items: breadcrumbs, pageUrl: url }));
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

/**
 * JSON-LD graph for an editorial collection landing page: a CollectionPage
 * plus one ItemList of its current public contests.
 */
export function collectionJsonLd({
  page,
  lang,
  path,
  contests,
  name,
  description,
  origin,
  breadcrumbs,
}: {
  page: SeoPage;
  lang: Lang;
  path: string;
  contests: readonly Pick<Contest, "slug" | "name_zh" | "name_en">[];
  /** Optional override for dynamic category/year topics. */
  name?: string;
  description?: string;
  origin?: string;
  breadcrumbs?: readonly BreadcrumbItem[];
}): unknown {
  const copy = dictionary[lang].seo[page];
  const url = canonicalUrl(path, lang, origin);
  const listId = `${url}#items`;
  const home = canonicalUrl("/", lang, origin);
  const graph: unknown[] = [
    {
      "@type": "CollectionPage",
      "@id": url,
      name: name ?? copy.title,
      description: description ?? copy.desc,
      url,
      inLanguage: languageTag(lang),
      isPartOf: { "@id": `${home}#website` },
      mainEntity: { "@id": listId },
      ...(breadcrumbs?.length ? { breadcrumb: { "@id": `${url}#breadcrumb` } } : {}),
    },
    {
      "@type": "ItemList",
      "@id": listId,
      numberOfItems: contests.length,
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      itemListElement: contests.map((contest, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: canonicalUrl(`/contest/${contest.slug}`, lang, origin),
        name: lang === "zh" ? contest.name_zh : contest.name_en,
      })),
    },
  ];
  if (breadcrumbs?.length) {
    graph.push(breadcrumbJsonLd({ lang, origin, items: breadcrumbs, pageUrl: url }));
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

/**
 * JSON-LD graph for a contest page: WebPage + BreadcrumbList plus one Event
 * only when the page has a unique, applicable, currently relevant occurrence.
 *
 * Google's Event structured-data guidance expects one event per page URL, so
 * multi-round/multi-site series and pages whose only Event phase already ended
 * keep the visible schedule and page semantics without emitting an Event or
 * sharing one URL across multiple independent Events. No non-standard or
 * finished status value is emitted. We do not claim a
 * price, free entry, venue address, location, virtual URL or rich-result
 * eligibility the catalog does not contain.
 */
export function contestJsonLd(contest: Contest, lang: Lang, today: string, origin?: string): unknown {
  const page = canonicalUrl(`/contest/${contest.slug}`, lang, origin);
  const name = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const fullName = localizedName(contest, lang);
  const breadcrumbId = `${page}#breadcrumb`;
  const listUrl = canonicalUrl("/contest", lang, origin);

  const datedPhases = [...contest.season]
    .filter((phase) => isDatedContestPhase(contest, phase))
    .sort(
      (a, b) =>
        a.start.localeCompare(b.start) ||
        (a.start_time ?? "").localeCompare(b.start_time ?? "") ||
        a.end.localeCompare(b.end) ||
        (a.end_time ?? "").localeCompare(b.end_time ?? "") ||
        a.phase.localeCompare(b.phase),
    );

  // A page is eligible for a single Event only when there is exactly one real
  // dated contest phase and it has not already finished.
  const uniquePhase = datedPhases.length === 1 && datedPhases[0]!.end >= today ? datedPhases[0]! : null;
  const range = uniquePhase ? eventDateRange(uniquePhase) : null;
  const events: Record<string, unknown>[] =
    uniquePhase && range
      ? [
          {
            "@type": "Event",
            "@id": `${page}#event-${uniquePhase.phase}-${uniquePhase.start}`,
            name: `${fullName} · ${dictionary[lang].phase[uniquePhase.phase] ?? uniquePhase.phase}`,
            startDate: range.startDate,
            ...(range.endDate ? { endDate: range.endDate } : {}),
            description:
              name(uniquePhase.note_zh ?? "", uniquePhase.note_en ?? "") ||
              name(contest.summary_zh, contest.summary_en),
            url: page,
            eventStatus: "https://schema.org/EventScheduled",
            eventAttendanceMode: ATTENDANCE[contest.format.venue],
            organizer: {
              "@type": "Organization",
              name: name(
                contest.organizer_zh || contest.organizer_en,
                contest.organizer_en || contest.organizer_zh,
              ),
            },
          },
        ]
      : [];

  const graph: unknown[] = [
    {
      "@type": "WebPage",
      "@id": page,
      name: fullName,
      description: name(contest.summary_zh, contest.summary_en),
      url: page,
      inLanguage: languageTag(lang),
      isPartOf: { "@id": listUrl },
      breadcrumb: { "@id": breadcrumbId },
      ...(events.length
        ? { mainEntity: events.map((event) => ({ "@id": event["@id"] })) }
        : {}),
    },
    ...events,
    breadcrumbJsonLd({
      lang,
      origin,
      pageUrl: page,
      items: [
        { name: dictionary[lang].navHome, path: "/" },
        { name: dictionary[lang].navContests, path: "/contest" },
        { name: fullName, path: `/contest/${contest.slug}` },
      ],
    }),
  ];

  return { "@context": "https://schema.org", "@graph": graph };
}
