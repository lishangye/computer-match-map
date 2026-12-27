import assert from "node:assert/strict";
import { test } from "node:test";
import { contests } from "../data/contests.ts";
import { collectionJsonLd, contestJsonLd, langOf, seoHead, type SeoPage } from "./seo.ts";
import { dictionary } from "../i18n/dictionary.ts";

/**
 * `seo.ts` produces the tags a crawler reads before any JavaScript runs, and it
 * had no tests. The invariants worth pinning are the ones whose failure is
 * silent: a missing title, a canonical on the wrong host, JSON-LD that does not
 * parse, or a `</script>` that closes the block early.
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
];

function linksOf(head: ReturnType<typeof seoHead>) {
  return new Map(head.links.map((link) => [link.rel + (link.hrefLang ? `:${link.hrefLang}` : ""), link.href]));
}

test("langOf defaults to en and only accepts the two real languages", () => {
  assert.equal(langOf(undefined), "en");
  assert.equal(langOf({ lang: "en" }), "en");
  assert.equal(langOf({ lang: "zh" }), "zh");
  // Anything else must not become a third language with missing dictionary keys.
  assert.equal(langOf({ lang: "fr" } as never), "en");
  assert.equal(langOf({ lang: "" } as never), "en");
  assert.equal(langOf({ lang: 42 } as never), "en");
});

test("every page produces exactly one title and one description", () => {
  for (const page of PAGES) {
    for (const lang of ["zh", "en"] as const) {
      const head = seoHead({ page, lang, path: "/x", origin: ORIGIN });
      const titles = head.meta.filter((m) => "title" in m && m.title);
      const descriptions = head.meta.filter((m) => (m as { name?: string }).name === "description");
      assert.equal(titles.length, 1, `${page}/${lang}: ${titles.length} titles`);
      assert.equal(descriptions.length, 1, `${page}/${lang}: ${descriptions.length} descriptions`);
      assert.ok(String((titles[0] as { title: string }).title).length > 0, `${page}/${lang}: empty title`);
    }
  }
});

test("no og: or twitter: tags are emitted", () => {
  // The workspace PWA injector owns social cards and overwrites whatever a
  // route sets; emitting our own would fight it.
  for (const page of PAGES) {
    const head = seoHead({ page, lang: "zh", path: "/x", origin: ORIGIN });
    for (const meta of head.meta) {
      const name = (meta as { name?: string; property?: string }).name ?? (meta as { property?: string }).property;
      assert.ok(!/^og:|^twitter:/i.test(String(name ?? "")), `${page} emits ${name}`);
    }
  }
});

test("canonical plus the three hreflang alternates are always present and absolute", () => {
  for (const page of PAGES) {
    const head = seoHead({ page, lang: "zh", path: "/contest/noip", origin: ORIGIN });
    const links = linksOf(head);
    assert.ok(links.has("canonical"), `${page}: no canonical`);
    for (const key of ["alternate:zh-CN", "alternate:en", "alternate:x-default"]) {
      assert.ok(links.has(key), `${page}: no ${key}`);
    }
    for (const href of links.values()) {
      assert.ok(href.startsWith(`${ORIGIN}/`), `${page}: ${href} is off-origin`);
    }
  }
});

test("the zh alternate carries ?lang=zh and en is the bare default", () => {
  const links = linksOf(seoHead({ page: "contest", lang: "en", path: "/contest", origin: ORIGIN }));
  assert.equal(links.get("canonical"), `${ORIGIN}/contest`);
  assert.equal(links.get("alternate:en"), `${ORIGIN}/contest`);
  assert.equal(links.get("alternate:zh-CN"), `${ORIGIN}/contest?lang=zh`);
  // x-default points at the English page, which is the site's primary language.
  assert.equal(links.get("alternate:x-default"), `${ORIGIN}/contest`);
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

test("no scripts block is emitted when there is no JSON-LD", () => {
  const head = seoHead({ page: "about", lang: "zh", path: "/about", origin: ORIGIN });
  assert.equal(head.scripts, undefined);
});

// --------------------------------------------------------------- JSON-LD

const noip = contests.find((c) => c.slug === "noip")!;

test("contestJsonLd keeps an explicit clock on the Shanghai offset", () => {
  const timed = {
    ...noip,
    season: [{ ...noip.season[0]!, end_time: "14:00" }, noip.season[1]!],
  };
  const graph = contestJsonLd(timed, "zh", "2026-11-08") as {
    "@graph": { endDate?: string; startDate?: string }[];
  };
  const events = graph["@graph"].filter((node) => node.endDate);
  assert.equal(events[0]?.endDate, `${noip.season[0]!.end}T14:00:00+08:00`);
  assert.equal(events[0]?.startDate, noip.season[0]!.start);
  assert.equal(events[1]?.startDate, noip.season[1]!.start);
  assert.equal(events[1]?.endDate, noip.season[1]!.end);
});

test("contestJsonLd emits a WebPage plus one Event per phase", () => {
  const graph = contestJsonLd(noip, "zh", "2026-10-01") as Record<string, unknown>;
  assert.equal(graph["@context"], "https://schema.org");
  const nodes = graph["@graph"] as { "@type": string }[];
  assert.equal(nodes.length, noip.season.length + 1, "one WebPage plus one Event per phase");
  assert.equal(nodes.filter((n) => n["@type"] === "WebPage").length, 1);
  assert.equal(nodes.filter((n) => n["@type"] === "Event").length, noip.season.length);
});

test("contestJsonLd falls back to the loud invalid host, never a plausible one", () => {
  // Without an origin it resolves through `site.ts`'s fallback. That is
  // deliberate: a guessed-but-wrong canonical is the failure mode that costs a
  // site its indexing, and an obviously invalid host is not.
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

test("contestJsonLd uses the provided origin for the page, events, and isPartOf", () => {
  const graph = contestJsonLd(noip, "zh", "2026-10-01", ORIGIN) as {
    "@graph": {
      "@type": string;
      "@id"?: string;
      url?: string;
      isPartOf?: { "@id"?: string };
    }[];
  };
  const pageUrl = `${ORIGIN}/contest/${noip.slug}`;
  const nodes = graph["@graph"];
  assert.equal(nodes[0]?.["@id"], pageUrl);
  assert.equal(nodes[0]?.url, pageUrl);
  assert.equal(nodes[0]?.isPartOf?.["@id"], `${ORIGIN}/contest`);
  assert.equal(nodes.filter((node) => node["@type"] === "Event").length, noip.season.length);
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
  // The WebPage node must be referenced by the events, or the graph is
  // disconnected and search engines may treat the events as unrelated.
  const page = graph["@graph"][0]!["@id"];
  assert.ok(ids.slice(1).every((id) => id?.startsWith(page!)), "an Event @id is not under the page @id");
});

test("JSON-LD is serialisable and survives the </ escape", () => {
  const head = seoHead({
    page: "contest",
    lang: "zh",
    path: "/contest/noip",
    jsonLd: contestJsonLd(noip, "zh", "2026-10-01"),
    origin: ORIGIN,
  });
  const script = head.scripts![0]!;
  assert.equal(script.type, "application/ld+json");
  // A raw "</" inside the JSON would close the script element early and dump
  // the rest of the document into a text node.
  assert.ok(!script.children.includes("</"), "raw </ present in JSON-LD");
  const parsed = JSON.parse(script.children.replaceAll("<\\/", "</"));
  assert.equal(parsed["@context"], "https://schema.org");
});

test("a description containing </script> is escaped, not emitted raw", () => {
  // Hostile-ish but possible: a season note copied from a site that uses
  // markup. The whole point of the escape is that this cannot break the page.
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
  assert.doesNotThrow(() => JSON.parse(children.replaceAll("<\\/", "</")));
});

test("contestJsonLd survives a contest with an empty season", () => {
  const bare = { ...noip, season: [] };
  const graph = contestJsonLd(bare, "en", "2026-10-01") as { "@graph": unknown[] };
  assert.equal(graph["@graph"].length, 1, "just the WebPage node");
});

test("contestJsonLd is language-aware", () => {
  const zh = JSON.stringify(contestJsonLd(noip, "zh", "2026-10-01"));
  const en = JSON.stringify(contestJsonLd(noip, "en", "2026-10-01"));
  assert.notEqual(zh, en, "the two languages produced identical JSON-LD");
  assert.ok(zh.includes(noip.name_zh));
  assert.ok(en.includes(noip.name_en));
});

test("collectionJsonLd emits a CollectionPage and an ItemList on the provided origin", () => {
  const langZh = collectionJsonLd({
    page: "ai",
    lang: "zh",
    path: "/ai",
    contests: [noip],
    origin: ORIGIN,
  }) as { "@context": string; "@graph": { "@type": string; "@id"?: string; url?: string; itemListElement?: { url: string; name: string }[] }[] };
  assert.equal(langZh["@context"], "https://schema.org");
  assert.deepEqual(
    langZh["@graph"].map((node) => node["@type"]),
    ["CollectionPage", "ItemList"],
  );
  assert.equal(langZh["@graph"][0]?.["@id"], `${ORIGIN}/ai`);
  assert.equal(langZh["@graph"][0]?.url, `${ORIGIN}/ai`);
  assert.equal(langZh["@graph"][1]?.["itemListElement"]?.[0]?.url, `${ORIGIN}/contest/${noip.slug}`);
  assert.equal(langZh["@graph"][1]?.["itemListElement"]?.[0]?.name, noip.name_zh);

  const langEn = collectionJsonLd({
    page: "ai",
    lang: "en",
    path: "/ai",
    contests: [noip],
    origin: ORIGIN,
  }) as { "@graph": { "@id"?: string; inLanguage?: string }[] };
  assert.equal(langEn["@graph"][0]?.inLanguage, "en");
  assert.equal(langEn["@graph"][0]?.["@id"], `${ORIGIN}/ai`);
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
  const parsed = JSON.parse(script.children.replaceAll("<\\/", "</"));
  assert.equal(parsed["@context"], "https://schema.org");
});

test("contestJsonLd declares the WebPage language", () => {
  const zh = contestJsonLd(noip, "zh", "2026-10-01") as { "@graph": { inLanguage?: string }[] };
  const en = contestJsonLd(noip, "en", "2026-10-01") as { "@graph": { inLanguage?: string }[] };
  assert.equal(zh["@graph"][0]?.inLanguage, "zh-CN");
  assert.equal(en["@graph"][0]?.inLanguage, "en");
});
