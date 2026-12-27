import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sitemapPaths } from "./sitemap.ts";

describe("sitemap paths", () => {
  it("includes static pages, SEO collections, sources and every public contest detail", () => {
    const paths = sitemapPaths([{ slug: "lanqiao" }, { slug: "icpc-asia-east" }]);
    assert.deepEqual(paths, [
      "/",
      "/contest",
      "/calendar",
      "/archive",
      "/about",
      "/closing-soon",
      "/teams",
      "/ai",
      "/cash-prizes",
      "/online",
      "/open-to-all",
      "/sources",
      "/contest/lanqiao",
      "/contest/icpc-asia-east",
    ]);
  });

  it("never adds a duplicate path when the input has no contests", () => {
    const paths = sitemapPaths([]);
    assert.equal(new Set(paths).size, paths.length);
    for (const path of [
      "/archive",
      "/closing-soon",
      "/teams",
      "/ai",
      "/cash-prizes",
      "/online",
      "/open-to-all",
      "/sources",
    ]) {
      assert.ok(paths.includes(path), `${path} missing from sitemap`);
    }
  });
});
