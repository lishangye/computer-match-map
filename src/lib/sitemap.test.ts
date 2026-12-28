import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { create as createXml } from "xmlbuilder2";
import { contests as seedContests } from "../data/contests.ts";
import type { Contest } from "../data/types.ts";
import { buildSitemapXml, escapeXml, sitemapPages, sitemapPaths, sitemapUrls } from "./sitemap.ts";

const ORIGIN = "https://atlas.example";
const TODAY = "2026-12-28";

function withStamp(contest: Contest, stamp: Partial<Pick<Contest, "updatedAt" | "verifiedAt">>): Contest {
  return { ...contest, ...stamp };
}

describe("sitemap page selection", () => {
  it("lists public static/topic/detail pages and drops empty/ended/hidden entries", () => {
    const publicPages = sitemapPages(seedContests, TODAY);
    const paths = publicPages.map((page) => page.path);
    assert.equal(new Set(paths).size, paths.length, "duplicate sitemap path");
    for (const path of ["/", "/contest", "/calendar", "/archive", "/about", "/submit", "/teams", "/sources"]) {
      assert.ok(paths.includes(path), `${path} missing from sitemap`);
    }
    assert.ok(paths.includes("/contest/lanqiao"), "active contest detail missing");
    for (const ended of ["noi", "csp", "noip", "c4", "nscscc", "ciscn", "cnsoftbei", "baidu-star"]) {
      assert.equal(paths.includes(`/contest/${ended}`), false, `ended ${ended} leaked into sitemap`);
    }
    // The local seed has no public AI contest, so the existing /ai collection is
    // an honest empty page: reachable, noindex, but never listed here.
    assert.equal(paths.includes("/ai"), false, "empty collection listed");
    // New category topics only exist for categories with public data.
    for (const category of ["algorithm", "dev", "ctf", "online"]) {
      assert.ok(paths.includes(`/category/${category}`), `missing category topic ${category}`);
    }
    for (const category of ["oi", "systems", "ai"]) {
      assert.equal(paths.includes(`/category/${category}`), false, `empty category topic ${category} listed`);
    }
    // Only observed calendar years become year topics (no infinite calendar).
    assert.ok(paths.includes("/year/2026"));
    assert.ok(paths.includes("/year/2027"));
    assert.equal(paths.includes("/year/2025"), false);
    assert.equal(paths.includes("/category/../year/2026"), false);
    for (const excluded of ["/saved", "/account", "/login", "/forgot-password", "/reset-password", "/admin", "/admin-console"]) {
      assert.equal(paths.includes(excluded), false, `${excluded} must not be in sitemap`);
    }
  });

  it("excludes a hidden contest even when it is otherwise public", () => {
    const active = seedContests.find((contest) => contest.slug === "lanqiao")!;
    const hidden = { ...active, hidden: true } as Contest & { hidden: boolean };
    const paths = sitemapPages([hidden], TODAY).map((page) => page.path);
    assert.equal(paths.includes("/contest/lanqiao"), false);
  });

  it("uses only reliable record timestamps for lastmod and omits it when absent", () => {
    const active = seedContests.find((contest) => contest.slug === "lanqiao")!;
    const stamped = withStamp(active, { updatedAt: "2026-10-02 04:34:56.789+00" });
    const undated = { ...active, slug: "undated-probe", id: "undated-probe", name_zh: "无时间", name_en: "Undated" };
    const pages = sitemapPages([stamped, undated], TODAY);
    const detail = pages.find((page) => page.path === "/contest/lanqiao");
    assert.equal(detail?.lastmod, "2026-10-02");
    const noStamp = pages.find((page) => page.path === "/contest/undated-probe");
    assert.equal(noStamp?.lastmod, undefined);
  });

  it("sitemapPaths keeps one canonical path per page", () => {
    const paths = sitemapPaths(seedContests, TODAY);
    assert.equal(new Set(paths).size, paths.length);
    assert.ok(paths.includes("/archive"));
    assert.ok(paths.includes("/closing-soon"));
  });
});

describe("sitemap XML", () => {
  it("emits one URL per language with complete alternates including self and x-default", () => {
    const pages = sitemapPages(seedContests, TODAY);
    const urls = sitemapUrls(pages, ORIGIN);
    assert.equal(urls.length, pages.length * 2);
    assert.equal(new Set(urls.map((url) => url.loc)).size, urls.length, "duplicate loc");
    for (const page of pages) {
      const en = urls.find((url) => url.loc === `${ORIGIN}${page.path === "/" ? "/" : page.path}`.replace(/([^:])\/\//g, "$1/"));
      const zhPath = page.path === "/" ? "/?lang=zh" : `${page.path}?lang=zh`;
      const zh = urls.find((url) => url.loc === `${ORIGIN}${zhPath}`);
      assert.ok(en, `missing en URL for ${page.path}`);
      assert.ok(zh, `missing zh URL for ${page.path}`);
      for (const entry of [en, zh]) {
        assert.deepEqual(
          entry.alternates.map((alt) => alt.hreflang),
          ["zh-CN", "en", "x-default"],
        );
        const self = entry.alternates.find((alt) => alt.href === entry.loc);
        assert.ok(self, `no self hreflang for ${entry.loc}`);
        assert.equal(entry.alternates.find((alt) => alt.hreflang === "zh-CN")?.href, `${ORIGIN}${zhPath}`);
        assert.equal(entry.alternates.find((alt) => alt.hreflang === "en")?.href, `${ORIGIN}${page.path === "/" ? "/" : page.path}`);
        assert.equal(entry.alternates.find((alt) => alt.hreflang === "x-default")?.href, `${ORIGIN}${page.path === "/" ? "/" : page.path}`);
      }
    }
  });

  it("produces well-formed XML that a parser accepts and escapes XML-special text", () => {
    const pages = sitemapPages(seedContests, TODAY);
    const xml = buildSitemapXml(sitemapUrls(pages, ORIGIN));
    const doc = createXml(xml);
    assert.equal(doc.root().node.nodeName, "urlset");
    assert.equal([...xml.matchAll(/<url>/g)].length, pages.length * 2);
    assert.ok(xml.includes("xmlns:xhtml=\"http://www.w3.org/1999/xhtml\""));
    assert.equal(escapeXml(`a&b<c>"d"'e'`), "a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;");

    // An ampersand in an alternate query must be escaped, not break parsing.
    const escapedXml = buildSitemapXml([
      {
        loc: `${ORIGIN}/contest?a=1&b=2`,
        lastmod: "2026-10-02",
        alternates: [
          { hreflang: "en", href: `${ORIGIN}/contest?a=1&b=2` },
          { hreflang: "zh-CN", href: `${ORIGIN}/contest?a=1&b=2&lang=zh` },
        ],
      },
    ]);
    assert.ok(escapedXml.includes("&amp;b=2"));
    assert.doesNotThrow(() => createXml(escapedXml));
  });

  it("keeps query parameters out of sitemap locations except ?lang=zh", () => {
    const pages = sitemapPages(seedContests, TODAY);
    const xml = buildSitemapXml(sitemapUrls(pages, ORIGIN));
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!);
    for (const loc of locs) {
      const qs = loc.includes("?") ? loc.slice(loc.indexOf("?") + 1) : "";
      assert.ok(qs === "" || qs === "lang=zh", `unexpected query in loc: ${loc}`);
      assert.ok(!loc.includes("utm_") && !loc.includes("lang=en"), loc);
    }
  });
});
