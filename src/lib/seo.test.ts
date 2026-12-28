import assert from "node:assert/strict";
import { test } from "node:test";
import { contests } from "../data/contests.ts";
import {
  collectionJsonLd,
  contestJsonLd,
  isDatedContestPhase,
  langOf,
  langOfSearchStr,
  seoHead,
  serializeJsonLd,
  webPageJsonLd,
  websiteJsonLd,
  type SeoPage,
} from "./seo.ts";
import { dictionary } from "../i18n/dictionary.ts";

/**
 * `seo.ts` produces the tags a crawler reads before any JavaScript runs.
 * These tests pin self-referencing bilingual canonicals, the full alternate
 * set, OG/Twitter cards, safe JSON-LD and the rule that registration/workshop
 * nodes, periodic series and undated phases never become fake Events.
 */

const ORIGIN = "https://atlas.example";
const PAGES: SeoPage[] = [
  "home",
  "contest",
  "calendar",
  "about",
  "archive",
  "submit",
  "saved",
  "login",
  "forgotPassword",
  "resetPassword",
  "closingSoon",
  "ai",
  "cashPrizes",
  "online",
  "openToAll",
  "sources",
  "teams",
  "account",
  "category",
  "year",
];

function linksOf(head: ReturnType<typeof seoHead>) {
  return new Map(head.links.map((link) => [link.rel + (link.hrefLang ? `:${link.hrefLang}` : ""), link.href]));
}

function metasOf(head: ReturnType<typeof seoHead>) {
  return new Map(
    head.meta.map((meta) => {
      const named = meta as { name?: string; property?: string; content?: string };
      return [named.name ?? named.property ?? "title", named.content ?? (meta as { title?: string }).title ?? ""];
    }),
  );
}

test("langOf defaults to en and only accepts the two real languages", () => {
  assert.equal(langOf(undefined), "en");
  assert.equal(langOf({ lang: "en" }), "en");
  assert.equal(langOf({ lang: "zh" }), "zh");
  assert.equal(langOf({ lang: "fr" } as never), "en");
  assert.equal(langOf({ lang: "" } as never), "en");
  assert.equal(langOf({ lang: 42 } as never), "en");
  assert.equal(langOfSearchStr("?lang=zh"), "zh");
  assert.equal(langOfSearchStr("?utm_source=x&lang=en"), "en");
});

test("every page produces exactly one title, description and robots meta", () => {
  for (const page of PAGES) {
    for (const lang of ["zh", "en"] as const) {
      const head = seoHead({ page, lang, path: "/x", origin: ORIGIN });
      const titles = head.meta.filter((m) => "title" in m && m.title);
      const descriptions = head.meta.filter((m) => (m as { name?: string }).name === "description");
      const robots = head.meta.filter((m) => (m as { name?: string }).name === "robots");
      assert.equal(titles.length, 1, `${page}/${lang}: ${titles.length} titles`);
      assert.equal(descriptions.length, 1, `${page}/${lang}: ${descriptions.length} descriptions`);
      assert.equal(robots.length, 1, `${page}/${lang}: ${robots.length} robots`);
      assert.ok(String((titles[0] as { title: string }).title).length > 0, `${page}/${lang}: empty title`);
    }
  }
});

test("Open Graph and Twitter tags are present with an absolute preview image", () => {
  for (const page of PAGES) {
    for (const lang of ["zh", "en"] as const) {
      const head = seoHead({ page, lang, path: "/x", origin: ORIGIN });
      const metas = metasOf(head);
      for (const key of [
        "og:type",
        "og:site_name",
        "og:title",
        "og:description",
        "og:url",
        "og:image",
        "og:image:width",
        "og:image:height",
        "og:image:alt",
        "og:locale",
        "og:locale:alternate",
        "twitter:card",
        "twitter:title",
        "twitter:description",
        "twitter:image",
        "twitter:image:alt",
      ]) {
        assert.ok(String(metas.get(key) ?? "").trim().length > 0, `${page}/${lang}: missing ${key}`);
      }
      assert.equal(metas.get("og:image"), `${ORIGIN}/og.jpg`);
      assert.equal(metas.get("twitter:image"), `${ORIGIN}/og.jpg`);
      assert.equal(metas.get("og:url"), lang === "zh" ? `${ORIGIN}/x?lang=zh` : `${ORIGIN}/x`);
      assert.equal(metas.get("og:locale"), lang === "zh" ? "zh_CN" : "en_US");
    }
  }
});

test("canonical is self-referencing per language and alternates cross-link both", () => {
  for (const page of PAGES) {
    for (const lang of ["zh", "en"] as const) {
      const head = seoHead({ page, lang, path: "/contest/noip", origin: ORIGIN });
      const links = linksOf(head);
      const expectedCanonical = lang === "zh" ? `${ORIGIN}/contest/noip?lang=zh` : `${ORIGIN}/contest/noip`;
      assert.equal(links.get("canonical"), expectedCanonical, `${page}/${lang}`);
      assert.equal(links.get("alternate:zh-CN"), `${ORIGIN}/contest/noip?lang=zh`);
      assert.equal(links.get("alternate:en"), `${ORIGIN}/contest/noip`);
      assert.equal(links.get("alternate:x-default"), `${ORIGIN}/contest/noip`);
      for (const href of links.values()) {
        assert.ok(href.startsWith(`${ORIGIN}/`), `${page}/${lang}: ${href} is off-origin`);
      }
    }
  }
});

test("the zh page canonical is the zh URL, not the English URL", () => {
  const head = seoHead({ page: "contest", lang: "zh", path: "/contest", origin: ORIGIN });
  const links = linksOf(head);
  assert.equal(links.get("canonical"), `${ORIGIN}/contest?lang=zh`);
  assert.equal(links.get("alternate:zh-CN"), `${ORIGIN}/contest?lang=zh`);
  assert.equal(links.get("alternate:en"), `${ORIGIN}/contest`);
  assert.equal(links.get("alternate:x-default"), `${ORIGIN}/contest`);
});

test("filters, tracking params and ?lang=en never enter canonical or hreflang URLs", () => {
  const head = seoHead({
    page: "contest",
    lang: "en",
    path: "/contest?category=ctf&sort=hot&utm_source=x&lang=en",
    origin: ORIGIN,
  });
  const links = linksOf(head);
  assert.equal(links.get("canonical"), `${ORIGIN}/contest`);
  assert.equal(links.get("alternate:zh-CN"), `${ORIGIN}/contest?lang=zh`);
  assert.equal(metasOf(head).get("og:url"), `${ORIGIN}/contest`);
});

test("a caller-supplied title and description win over the dictionary", () => {
  const head = seoHead({
    page: "contest",
    lang: "zh",
    path: "/contest/noip",
    title: "自定义标题",
    description: "自定义描述",
    origin: ORIGIN,
  });
  assert.ok(head.meta.some((m) => "title" in m && m.title === "自定义标题"));
  assert.ok(head.meta.some((m) => (m as { content?: string }).content === "自定义描述"));
});

test("the en dictionary is used when lang is en", () => {
  const zh = seoHead({ page: "calendar", lang: "zh", path: "/calendar", origin: ORIGIN });
  const en = seoHead({ page: "calendar", lang: "en", path: "/calendar", origin: ORIGIN });
  assert.notEqual((zh.meta[0] as { title: string }).title, (en.meta[0] as { title: string }).title);
  assert.ok(String((en.meta[0] as { title: string }).title).includes(dictionary.en.seo.calendar.title.split(" ")[0]!));
});

test("noindex and extraMeta work without duplicating existing tags", () => {
  const head = seoHead({
    page: "saved",
    lang: "en",
    path: "/saved",
    origin: ORIGIN,
    robots: "noindex, nofollow",
    extraMeta: [{ name: "google-site-verification", content: "token" }],
  });
  assert.equal(metasOf(head).get("robots"), "noindex, nofollow");
  assert.equal(metasOf(head).get("google-site-verification"), "token");
  const defaultRobots = seoHead({ page: "about", lang: "en", path: "/about", origin: ORIGIN });
  assert.equal(metasOf(defaultRobots).get("robots"), "index, follow");
});

test("no scripts block is emitted when there is no JSON-LD", () => {
  const head = seoHead({ page: "about", lang: "zh", path: "/about", origin: ORIGIN });
  assert.equal(head.scripts, undefined);
});

// --------------------------------------------------------------- JSON-LD

const noip = contests.find((c) => c.slug === "noip")!;
const csp = contests.find((c) => c.slug === "csp")!;

test("contestJsonLd keeps an explicit clock on the Shanghai offset", () => {
  const contestPhase = noip.season.find((phase) => phase.phase === "contest")!;
  const timed = {
    ...noip,
    season: [{ ...contestPhase, start_time: "09:00", end_time: "14:00" }],
  };
  const graph = contestJsonLd(timed, "zh", "2026-11-08") as {
    "@graph": { endDate?: string; startDate?: string }[];
  };
  const events = graph["@graph"].filter((node) => node.startDate);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.endDate, `${contestPhase.end}T14:00:00+08:00`);
  assert.equal(events[0]?.startDate, `${contestPhase.start}T09:00:00+08:00`);
});

test("contestJsonLd emits a WebPage, Events for contest phases and a BreadcrumbList", () => {
  const graph = contestJsonLd(noip, "zh", "2026-10-01") as { "@graph": { "@type": string }[] };
  assert.equal(graph["@graph"][0]?.["@type"], "WebPage");
  assert.equal(graph["@graph"].filter((n) => n["@type"] === "WebPage").length, 1);
  assert.equal(graph["@graph"].filter((n) => n["@type"] === "Event").length, 1);
  assert.equal(graph["@graph"].filter((n) => n["@type"] === "BreadcrumbList").length, 1);
});

test("registration and workshop nodes never become Event objects", () => {
  // CSP has registration + prelim + final; only the two contest rounds are Events.
  const graph = contestJsonLd(csp, "en", "2026-09-01", ORIGIN) as {
    "@graph": { "@type": string; name?: string; startDate?: string }[];
  };
  const events = graph["@graph"].filter((node) => node["@type"] === "Event");
  assert.equal(events.length, 2);
  assert.ok(events.every((event) => !/registration/i.test(event.name ?? "")));
  assert.ok(events.some((event) => event.startDate === "2026-09-19"));
  assert.ok(events.some((event) => event.startDate === "2026-10-31"));

  const workshop = {
    ...noip,
    season: [
      { ...noip.season[0]!, phase: "workshop" as const, start: "2026-08-01", end: "2026-08-03" },
      { ...noip.season[0]!, phase: "registration" as const, start: "2026-09-01", end: "2026-09-10" },
    ],
  };
  const workshopGraph = contestJsonLd(workshop, "en", "2026-10-01", ORIGIN) as {
    "@graph": { "@type": string }[];
  };
  assert.equal(workshopGraph["@graph"].filter((node) => node["@type"] === "Event").length, 0);
});

test("periodic, undated and malformed phases are not emitted as Events", () => {
  const periodic = {
    ...noip,
    periodic: true,
    season: [{ ...noip.season[0]!, start: "2026-07-18", end: "2026-07-24" }],
  };
  const periodicGraph = contestJsonLd(periodic, "en", "2026-10-01", ORIGIN) as { "@graph": { "@type": string }[] };
  assert.equal(periodicGraph["@graph"].filter((node) => node["@type"] === "Event").length, 0);

  const malformed = {
    ...noip,
    season: [
      { ...noip.season[0]!, start: "2026-02-30", end: "2026-03-01" },
      { ...noip.season[0]!, start: "2026-07-24", end: "2026-07-18" },
    ],
  };
  const malformedGraph = contestJsonLd(malformed, "en", "2026-10-01", ORIGIN) as { "@graph": { "@type": string }[] };
  assert.equal(malformedGraph["@graph"].filter((node) => node["@type"] === "Event").length, 0);

  const periodicPhase = isDatedContestPhase(periodic, noip.season[0]!);
  assert.equal(periodicPhase, false);
  assert.equal(
    isDatedContestPhase({ periodic: false }, { phase: "regional", start: "2026-10-17", end: "2026-12-20" }),
    false,
    "a multi-month regional window is not one Event",
  );
  assert.equal(
    isDatedContestPhase({ periodic: false }, { phase: "regional", start: "2026-10-17", end: "2026-10-18" }),
    true,
  );
});

test("contest JSON-LD does not invent price, free entry, venue or rich-result claims", () => {
  const json = JSON.stringify(contestJsonLd(noip, "zh", "2026-10-01", ORIGIN));
  for (const forbidden of ["isAccessibleForFree", "offers", "price", "location", "AggregateRating", "review"]) {
    assert.ok(!json.includes(forbidden), `unexpected invented field: ${forbidden}`);
  }
});

test("contestJsonLd uses the language-specific URL consistently", () => {
  const zh = JSON.stringify(contestJsonLd(noip, "zh", "2026-10-01", ORIGIN));
  const en = JSON.stringify(contestJsonLd(noip, "en", "2026-10-01", ORIGIN));
  assert.ok(zh.includes(`${ORIGIN}/contest/${noip.slug}?lang=zh`));
  assert.ok(!zh.includes(`"url":"${ORIGIN}/contest/${noip.slug}"`));
  assert.ok(en.includes(`${ORIGIN}/contest/${noip.slug}`));
  assert.ok(en.includes(noip.name_en));
  assert.ok(zh.includes(noip.name_zh));
  assert.notEqual(zh, en);
});

test("contestJsonLd falls back to the loud invalid host, never a plausible one", () => {
  const graph = contestJsonLd(noip, "zh", "2026-10-01") as {
    "@graph": { "@id"?: string; url?: string }[];
  };
  const hosts = new Set<string>();
  for (const node of graph["@graph"]) {
    for (const value of [node["@id"], node.url]) {
      if (!value) continue;
      try {
        hosts.add(new URL(String(value).split("#")[0]!).origin);
      } catch {
        assert.fail(`unparseable url in JSON-LD: ${value}`);
      }
    }
  }
  assert.deepEqual([...hosts], ["https://contest-atlas.invalid"], [...hosts].join(", "));
});

test("contestJsonLd uses the provided origin for the page, events, breadcrumbs and isPartOf", () => {
  const graph = contestJsonLd(noip, "en", "2026-10-01", ORIGIN) as {
    "@graph": {
      "@type": string;
      "@id"?: string;
      url?: string;
      isPartOf?: { "@id"?: string };
      itemListElement?: { item?: string }[];
    }[];
  };
  const pageUrl = `${ORIGIN}/contest/${noip.slug}`;
  const nodes = graph["@graph"];
  assert.equal(nodes[0]?.["@id"], pageUrl);
  assert.equal(nodes[0]?.url, pageUrl);
  assert.equal(nodes[0]?.isPartOf?.["@id"], `${ORIGIN}/contest`);
  assert.equal(nodes.filter((node) => node["@type"] === "Event").length, 1);
  for (const node of nodes) {
    if (node.url) assert.ok(node.url.startsWith(`${ORIGIN}/`), `off-origin url: ${node.url}`);
    if (node["@id"]) assert.ok(node["@id"].startsWith(`${ORIGIN}/`), `off-origin @id: ${node["@id"]}`);
  }
  assert.ok(!JSON.stringify(graph).includes("contest-atlas.invalid"), "fallback host leaked into JSON-LD");
});

test("JSON-LD @ids are unique and anchored to the page", () => {
  const graph = contestJsonLd(noip, "zh", "2026-10-01") as { "@graph": { "@id"?: string }[] };
  const ids = graph["@graph"].map((n) => n["@id"]!).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length, "duplicate @id");
  const page = graph["@graph"][0]!["@id"];
  assert.ok(ids.slice(1).every((id) => id?.startsWith(page!)), "a node @id is not under the page @id");
});

test("JSON-LD is serialisable and escapes every script-closing or HTML-sensitive character", () => {
  const head = seoHead({
    page: "contest",
    lang: "zh",
    path: "/contest/noip",
    jsonLd: contestJsonLd(noip, "zh", "2026-10-01"),
    origin: ORIGIN,
  });
  const script = head.scripts![0]!;
  assert.equal(script.type, "application/ld+json");
  assert.ok(!script.children.includes("</"), "raw </ present in JSON-LD");
  assert.ok(!script.children.includes("<script"), "raw <script present in JSON-LD");
  assert.ok(!script.children.includes("<"), "raw < present in JSON-LD");
  const parsed = JSON.parse(script.children);
  assert.equal(parsed["@context"], "https://schema.org");
  assert.ok(!serializeJsonLd({ value: "</script><script>alert(1)</script>" }).includes("</"));
});

test("a description containing </script> is escaped, not emitted raw", () => {
  const hostile = { ...noip, summary_zh: "介绍</script><script>alert(1)</script>" };
  const head = seoHead({
    page: "contest",
    lang: "zh",
    path: "/contest/x",
    jsonLd: contestJsonLd(hostile, "zh", "2026-10-01"),
    origin: ORIGIN,
  });
  const children = head.scripts![0]!.children;
  assert.ok(!/<\/script/i.test(children), "unescaped </script in JSON-LD");
  assert.doesNotThrow(() => JSON.parse(children));
  const parsed = JSON.parse(children) as { "@graph": { description?: string }[] };
  assert.equal(parsed["@graph"][0]?.description, hostile.summary_zh);
});

test("contestJsonLd survives a contest with an empty season", () => {
  const bare = { ...noip, season: [] };
  const graph = contestJsonLd(bare, "en", "2026-10-01") as { "@graph": { "@type": string }[] };
  assert.equal(graph["@graph"].filter((node) => node["@type"] === "Event").length, 0);
  assert.equal(graph["@graph"].filter((node) => node["@type"] === "WebPage").length, 1);
});

test("collectionJsonLd emits CollectionPage, ItemList and optional BreadcrumbList on language URLs", () => {
  const langZh = collectionJsonLd({
    page: "ai",
    lang: "zh",
    path: "/ai",
    contests: [noip],
    origin: ORIGIN,
    breadcrumbs: [
      { name: "首页", path: "/" },
      { name: "AI", path: "/ai" },
    ],
  }) as {
    "@context": string;
    "@graph": {
      "@type": string;
      "@id"?: string;
      url?: string;
      inLanguage?: string;
      itemListElement?: { url?: string; name?: string; item?: string }[];
    }[];
  };
  assert.equal(langZh["@context"], "https://schema.org");
  assert.deepEqual(
    langZh["@graph"].map((node) => node["@type"]),
    ["CollectionPage", "ItemList", "BreadcrumbList"],
  );
  assert.equal(langZh["@graph"][0]?.["@id"], `${ORIGIN}/ai?lang=zh`);
  assert.equal(langZh["@graph"][0]?.url, `${ORIGIN}/ai?lang=zh`);
  assert.equal(langZh["@graph"][0]?.inLanguage, "zh-CN");
  assert.equal(langZh["@graph"][1]?.["itemListElement"]?.[0]?.url, `${ORIGIN}/contest/${noip.slug}?lang=zh`);
  assert.equal(langZh["@graph"][1]?.["itemListElement"]?.[0]?.name, noip.name_zh);

  const langEn = collectionJsonLd({
    page: "ai",
    lang: "en",
    path: "/ai",
    contests: [noip],
    name: "Custom AI page",
    description: "Custom description",
    origin: ORIGIN,
  }) as { "@graph": { "@id"?: string; inLanguage?: string; name?: string; description?: string }[] };
  assert.equal(langEn["@graph"][0]?.inLanguage, "en");
  assert.equal(langEn["@graph"][0]?.["@id"], `${ORIGIN}/ai`);
  assert.equal(langEn["@graph"][0]?.name, "Custom AI page");
  assert.equal(langEn["@graph"][0]?.description, "Custom description");
  assert.equal(langEn["@graph"].length, 2);
});

test("collection JSON-LD survives the head script escape and parses", () => {
  const head = seoHead({
    page: "closingSoon",
    lang: "zh",
    path: "/closing-soon",
    jsonLd: collectionJsonLd({
      page: "closingSoon",
      lang: "zh",
      path: "/closing-soon",
      contests: [noip],
      origin: ORIGIN,
    }),
    origin: ORIGIN,
  });
  const script = head.scripts![0]!;
  assert.equal(script.type, "application/ld+json");
  assert.ok(!script.children.includes("</"));
  const parsed = JSON.parse(script.children);
  assert.equal(parsed["@context"], "https://schema.org");
});

test("websiteJsonLd emits WebSite + WebPage with a valid language-aware search action", () => {
  for (const lang of ["en", "zh"] as const) {
    const graph = websiteJsonLd(lang, ORIGIN) as {
      "@graph": {
        "@type": string;
        url?: string;
        inLanguage?: string;
        potentialAction?: { target?: { urlTemplate?: string } };
      }[];
    };
    assert.equal(graph["@graph"][0]?.["@type"], "WebSite");
    assert.equal(graph["@graph"][0]?.inLanguage, lang === "zh" ? "zh-CN" : "en");
    assert.equal(graph["@graph"][0]?.url, lang === "zh" ? `${ORIGIN}/?lang=zh` : `${ORIGIN}/`);
    const template = graph["@graph"][0]?.potentialAction?.target?.urlTemplate ?? "";
    assert.ok(template.startsWith(`${ORIGIN}/contest?`), template);
    assert.ok(template.includes("q={search_term_string}"), template);
    assert.equal(template.match(/\?/g)?.length, 1, template);
  }
});

test("webPageJsonLd emits a WebPage and BreadcrumbList when breadcrumbs are supplied", () => {
  const graph = webPageJsonLd({
    lang: "en",
    path: "/archive",
    name: "Archive",
    description: "Past contests",
    origin: ORIGIN,
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Archive", path: "/archive" },
    ],
  }) as { "@graph": { "@type": string; itemListElement?: { item?: string }[] }[] };
  assert.deepEqual(
    graph["@graph"].map((node) => node["@type"]),
    ["WebPage", "BreadcrumbList"],
  );
  assert.equal(graph["@graph"][1]?.itemListElement?.[1]?.item, `${ORIGIN}/archive`);
});
