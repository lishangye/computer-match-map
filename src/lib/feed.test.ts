import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ATOM_CONTENT_TYPE,
  buildAtomFeed,
  buildRssFeed,
  feedDescription,
  RSS_CONTENT_TYPE,
  type FeedItem,
  type FeedMeta,
} from "./feed.ts";

const meta: FeedMeta = {
  title: "赛图公告",
  description: "站点更新",
  siteUrl: "https://atlas.example",
  feedUrl: "https://atlas.example/feed.xml",
  lang: "zh",
  updated: new Date("2026-10-01T08:00:00Z"),
};

const item: FeedItem = {
  id: "notice-7",
  title: "2027 赛程开始更新",
  summary: "已补充 CCPC 与 ICPC 的分区赛程。",
  link: "https://atlas.example/#notice-7",
  date: new Date("2026-09-30T02:00:00Z"),
};

/**
 * A structurally broken document is worse than no feed at all.
 *
 * Node ships no XML parser, so this checks the two things that actually go
 * wrong here rather than pretending to validate: tag balance, and the presence
 * of characters XML 1.0 cannot represent at all. CDATA bodies and the XML
 * declaration are removed first — their contents are opaque text, and scanning
 * them for tags is exactly how a naive checker reports a false failure on
 * perfectly good output.
 */
function assertParses(xml: string): void {
  // The whole point of this check is to catch control characters, so the rule
  // that forbids them in patterns has to be switched off here deliberately.
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/, "control character in output");
  const scannable = xml
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");

  const stack: string[] = [];
  for (const match of scannable.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const [, closing, name, , selfClose] = match;
    if (closing === "/") {
      assert.equal(stack.pop(), name, `unbalanced close: </${name}>`);
    } else if (selfClose !== "/") {
      stack.push(name!);
    }
  }
  assert.deepEqual(stack, [], "unclosed tags");
}

describe("buildRssFeed", () => {
  it("produces a balanced document with the channel metadata", () => {
    const xml = buildRssFeed(meta, [item]);
    assertParses(xml);
    assert.match(xml, /<rss version="2\.0"/);
    assert.match(xml, /<language>zh-CN<\/language>/);
    assert.match(xml, /<lastBuildDate>Thu, 01 Oct 2026 08:00:00 GMT<\/lastBuildDate>/);
  });

  it("writes RFC 822 dates, which is what RSS 2.0 requires", () => {
    const xml = buildRssFeed(meta, [item]);
    assert.match(xml, /<pubDate>Wed, 30 Sep 2026 02:00:00 GMT<\/pubDate>/);
    assert.doesNotMatch(xml, /<pubDate>2026-/, "ISO dates are Atom, not RSS");
  });

  it("escapes markup in titles rather than emitting broken XML", () => {
    const xml = buildRssFeed(meta, [{ ...item, title: 'A & B <script>alert("x")</script>' }]);
    assertParses(xml);
    assert.match(xml, /A &amp; B &lt;script&gt;/);
    assert.doesNotMatch(xml, /<script>/);
  });

  it("keeps CDATA intact but splits a literal CDATA terminator", () => {
    const xml = buildRssFeed(meta, [{ ...item, summary: "before ]]> after" }]);
    assertParses(xml);
    assert.match(xml, /\]\]\]\]><!\[CDATA\[>/);
    assert.match(xml, /before/);
    assert.match(xml, /after/);
  });

  it("strips control characters that XML 1.0 cannot represent at all", () => {
    // Escaping these would produce a document that looks well-formed and is
    // still rejected by strict parsers, so they are removed rather than encoded.
    const nasty = `a\u0000b\u0007c\u001Fd`;
    const xml = buildRssFeed(meta, [{ ...item, title: nasty }]);
    assertParses(xml);
    // eslint-disable-next-line no-control-regex
    assert.doesNotMatch(xml, /[\u0000-\u0008\u000E-\u001F]/);
    assert.match(xml, /abcd/);
  });

  it("keeps a tab and a newline, which XML does allow", () => {
    // The strip range is \u0000-\u0008, \u000B, \u000C, \u000E-\u001F. \u0009
    // (tab) and \u000A (LF) are legal and must survive — dropping them would
    // silently reflow multi-line notice bodies.
    const xml = buildRssFeed(meta, [{ ...item, title: "a\tb\nc" }]);
    assert.match(xml, /a\tb\nc/);
  });

  it("marks the item guid as not a permalink and keeps it stable", () => {
    const xml = buildRssFeed(meta, [item]);
    assert.match(xml, /<guid isPermaLink="false">notice-7<\/guid>/);
  });

  it("advertises itself with an atom:link rel=self", () => {
    assert.match(
      buildRssFeed(meta, []),
      /<atom:link href="https:\/\/atlas\.example\/feed\.xml" rel="self"/,
    );
  });

  it("emits a valid empty channel", () => {
    const xml = buildRssFeed(meta, []);
    assertParses(xml);
    assert.doesNotMatch(xml, /<item>/);
  });

  it("declares a charset on the content type", () => {
    assert.match(RSS_CONTENT_TYPE, /charset="utf-8"/);
    assert.match(ATOM_CONTENT_TYPE, /charset="utf-8"/);
  });

  it("writes en as the language tag for an English feed", () => {
    const xml = buildRssFeed({ ...meta, lang: "en" }, [item]);
    assert.match(xml, /<language>en<\/language>/);
  });
});

describe("buildAtomFeed", () => {
  it("produces a balanced Atom document", () => {
    const xml = buildAtomFeed(meta, [item]);
    assertParses(xml);
    assert.match(xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
    assert.match(xml, /xml:lang="zh-CN"/);
  });

  it("writes ISO 8601 dates, which is what Atom requires", () => {
    const xml = buildAtomFeed(meta, [item]);
    assert.match(xml, /<published>2026-09-30T02:00:00\.000Z<\/published>/);
    assert.doesNotMatch(xml, /GMT<\/published>/);
  });

  it("gives every entry a stable unique id derived from the item", () => {
    const a = buildAtomFeed(meta, [item]);
    const b = buildAtomFeed(meta, [item]);
    assert.match(a, /<id>urn:contest-atlas:notice:notice-7<\/id>/);
    assert.equal(a, b, "the same item must produce a byte-identical document");
  });

  it("points rel=self at the atom document, not the rss one", () => {
    assert.match(
      buildAtomFeed(meta, []),
      /rel="self" type="application\/atom\+xml" href="https:\/\/atlas\.example\/atom\.xml"/,
    );
  });

  it("escapes the title rather than emitting raw markup", () => {
    const xml = buildAtomFeed(meta, [{ ...item, title: "5 < 6 & 7 > 6" }]);
    assertParses(xml);
    assert.match(xml, /5 &lt; 6 &amp; 7 &gt; 6/);
  });

  it("emits a valid empty feed", () => {
    const xml = buildAtomFeed(meta, []);
    assertParses(xml);
    assert.doesNotMatch(xml, /<entry>/);
  });

  it("uses xml:lang en for an English feed", () => {
    const xml = buildAtomFeed({ ...meta, lang: "en" }, [item]);
    assertParses(xml);
    assert.match(xml, /xml:lang="en"/);
  });
});

describe("feed description", () => {
  it("shares the current home-page SEO coverage copy in both languages", () => {
    for (const lang of ["zh", "en"] as const) {
      const desc = feedDescription(lang);
      assert.match(desc, /2026[–-]2027/);
      assert.match(desc, /AI/);
      assert.doesNotMatch(desc, /18\s*场|18 computer|2026 全年/);
    }
  });
});

describe("the two feeds agree", () => {
  it("cover the same items in the same order", () => {
    const items: FeedItem[] = [
      item,
      { ...item, id: "notice-6", title: "第二条", date: new Date("2026-09-28T02:00:00Z") },
    ];
    const rss = buildRssFeed(meta, items);
    const atom = buildAtomFeed(meta, items);
    for (const row of items) {
      assert.ok(rss.includes(row.id), `rss missing ${row.id}`);
      assert.ok(atom.includes(row.id), `atom missing ${row.id}`);
    }
    assert.equal(rss.indexOf("notice-7") < rss.indexOf("notice-6"), true);
    assert.equal(atom.indexOf("notice-7") < atom.indexOf("notice-6"), true);
  });
});
