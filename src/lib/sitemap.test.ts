import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sitemapPaths } from "./sitemap.ts";

describe("sitemap paths", () => {
  it("includes the archive index and every public contest detail", () => {
    const paths = sitemapPaths([{ slug: "lanqiao" }, { slug: "icpc-asia-east" }]);
    assert.deepEqual(paths, [
      "/",
      "/contest",
      "/calendar",
      "/archive",
      "/about",
      "/contest/lanqiao",
      "/contest/icpc-asia-east",
    ]);
  });

  it("never adds a duplicate path when the input has no contests", () => {
    const paths = sitemapPaths([]);
    assert.equal(new Set(paths).size, paths.length);
    assert.ok(paths.includes("/archive"));
  });
});
