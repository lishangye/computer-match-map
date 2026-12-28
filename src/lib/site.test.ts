import assert from "node:assert/strict";
import { test } from "node:test";
import { absoluteUrl, alternates, canonicalUrl, langSearch } from "./site.ts";
import { SLUG_RE, isValidSlug } from "./slug.ts";

/**
 * `site.ts` was refactored this session to stop importing a server-only module,
 * and had no tests either side of that change. These are the properties the
 * refactor had to preserve, plus the ones it could plausibly have broken.
 */

const ORIGIN = "https://atlas.example";

test("absoluteUrl produces an absolute URL on the supplied origin", () => {
  assert.equal(absoluteUrl("/", ORIGIN), `${ORIGIN}/`);
  assert.equal(absoluteUrl("/contest", ORIGIN), `${ORIGIN}/contest`);
  assert.equal(absoluteUrl("/contest/noip", ORIGIN), `${ORIGIN}/contest/noip`);
});

test("absoluteUrl strips the query and the hash", () => {
  // A canonical carrying `?category=ctf` would split one page's ranking across
  // every filter combination, so this is load-bearing, not cosmetic.
  assert.equal(absoluteUrl("/contest?category=ctf&sort=hot", ORIGIN), `${ORIGIN}/contest`);
  assert.equal(absoluteUrl("/contest#top", ORIGIN), `${ORIGIN}/contest`);
  assert.equal(absoluteUrl("/contest?a=1#b", ORIGIN), `${ORIGIN}/contest`);
});

test("absoluteUrl cannot be walked off the origin by a crafted path", () => {
  // Both of these escaped before the fix: `new URL("//evil.example", base)` is
  // protocol-relative, and a full URL in `path` wins outright. The detail page
  // builds `path` from a route param, so this was reachable as
  // /contest/..%2F..%2F%2Fevil.example and put the canonical — plus the whole
  // hreflang set — on an attacker's host.
  assert.equal(absoluteUrl("//evil.example/x", ORIGIN), `${ORIGIN}/evil.example/x`);
  // A full URL in `path` has its scheme stripped rather than preserved as a
  // path segment; what matters is that the host never changes.
  assert.equal(absoluteUrl("https://evil.example/x", ORIGIN), `${ORIGIN}/evil.example/x`);
  assert.equal(absoluteUrl("http://evil.example", ORIGIN), `${ORIGIN}/evil.example`);
  assert.equal(absoluteUrl("////evil.example/x", ORIGIN), `${ORIGIN}/evil.example/x`);
  // The traversal still leaves a harmless path on this origin; it cannot hop
  // hosts, which is the property that matters. This is the exact live case:
  // `..` normalization used to move the interior `//` to the front, where it
  // read as an authority again. The router hands `seoHead` an *already decoded*
  // slug, so the decoded form is what arrives here; the percent-encoded request
  // that produces it is covered by the e2e suite.
  assert.equal(absoluteUrl("/contest/..//..//evil.example", ORIGIN), `${ORIGIN}/evil.example`);
  assert.equal(absoluteUrl("/contest/../..//evil.example", ORIGIN), `${ORIGIN}/evil.example`);
  assert.equal(absoluteUrl("/a/../../..//evil.example", ORIGIN), `${ORIGIN}/evil.example`);
  // A still-encoded `%2F` is not a path separator, so it survives as a literal
  // segment — harmless, and the host is unchanged either way.
  assert.equal(
    absoluteUrl("/contest/..%2F..%2F%2Fevil.example", ORIGIN),
    `${ORIGIN}/contest/..%2F..%2F%2Fevil.example`,
  );

  // Whatever the input, the host is byte-identical to the origin.
  for (const attack of [
    "//evil.example",
    "https://evil.example",
    "/contest/../../..//evil.example",
    "..//..//evil.example",
    "/////evil.example",
    "/contest/%2e%2e%2f%2f%2fevil.example",
  ]) {
    const url = new URL(absoluteUrl(attack, ORIGIN));
    assert.equal(url.origin, ORIGIN, `${attack} -> ${url.href}`);
    assert.ok(!url.host.includes("evil"), `${attack} -> ${url.href}`);
  }
});

test("alternates cannot be walked off the origin either", () => {
  const { zh, en } = alternates("//evil.example", ORIGIN);
  assert.ok(zh.startsWith(`${ORIGIN}/`), zh);
  assert.ok(en.startsWith(`${ORIGIN}/`), en);
});

test("absoluteUrl falls back to an obviously invalid host rather than a wrong one", () => {
  // No origin, no browser: emitting a plausible-but-wrong canonical is worse
  // than emitting one that is visibly unusable.
  const result = absoluteUrl("/contest");
  assert.match(result, /^https:\/\/contest-atlas\.invalid\//, result);
});

test("alternates keep ?lang=zh while en is the bare default", () => {
  const { zh, en } = alternates("/contest/noip", ORIGIN);
  assert.equal(zh, `${ORIGIN}/contest/noip?lang=zh`);
  assert.equal(en, `${ORIGIN}/contest/noip`);
});

test("alternates strip filters and tracking parameters from both languages", () => {
  const { zh, en } = alternates("/contest?category=ctf&utm_source=x", ORIGIN);
  // Filters and tracking parameters describe a view, not a new page; both
  // canonical alternates drop them and only the meaningful lang stays on zh.
  assert.equal(zh, `${ORIGIN}/contest?lang=zh`);
  assert.equal(en, `${ORIGIN}/contest`);
});

test("canonicalUrl is self-referencing for each language", () => {
  assert.equal(canonicalUrl("/contest", "en", ORIGIN), `${ORIGIN}/contest`);
  assert.equal(canonicalUrl("/contest", "zh", ORIGIN), `${ORIGIN}/contest?lang=zh`);
  assert.equal(canonicalUrl("/", "zh", ORIGIN), `${ORIGIN}/?lang=zh`);
  assert.equal(canonicalUrl("/contest/?utm_source=x", "en", ORIGIN), `${ORIGIN}/contest`);
  // ?lang=en is normalized to the bare English canon.
  assert.equal(canonicalUrl("/contest?lang=en", "en", ORIGIN), `${ORIGIN}/contest`);
});

test("langSearch keeps English links bare and only adds lang=zh for Chinese", () => {
  assert.deepEqual(langSearch("en"), {});
  assert.deepEqual(langSearch("zh"), { lang: "zh" });
});

test("alternates and canonical agree on the en URL", () => {
  // A sitemap that disagreed with the page head is a signal to distrust both.
  for (const path of ["/", "/contest", "/calendar", "/contest/noip", "/saved"]) {
    assert.equal(alternates(path, ORIGIN).en, absoluteUrl(path, ORIGIN), path);
  }
});

test("the root path alternates to ?lang=zh without a double slash", () => {
  const { zh, en } = alternates("/", ORIGIN);
  assert.equal(zh, `${ORIGIN}/?lang=zh`);
  assert.equal(en, `${ORIGIN}/`);
});

test("SLUG_RE accepts the shape the seed catalog and the agent API both use", () => {
  for (const slug of ["noip", "icpc-asia-east", "luogu", "a1", "c4", "lanqiao"]) {
    assert.ok(SLUG_RE.test(slug), slug);
  }
});

test("SLUG_RE rejects anything that could escape a route or a URL path", () => {
  for (const slug of [
    "../../admin",
    "a/b",
    "a b",
    "UPPER",
    "double--dash",
    "-leading",
    "trailing-",
    "",
    "a?b",
    "a#b",
    "a%2fb",
    "a.b",
    "a_b",
  ]) {
    assert.equal(SLUG_RE.test(slug), false, JSON.stringify(slug));
  }
});

test("isValidSlug narrows the type and rejects non-strings", () => {
  assert.equal(isValidSlug("noip"), true);
  assert.equal(isValidSlug(42), false);
  assert.equal(isValidSlug(null), false);
  assert.equal(isValidSlug(undefined), false);
  assert.equal(isValidSlug({}), false);
});
