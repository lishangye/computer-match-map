import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contest } from "@/data/types";
import { contests } from "../data/contests.ts";
import { matchesQuery, relevance, searchScore, tokenize } from "./search.ts";

function contest(over: Partial<Contest> = {}): Contest {
  return {
    id: "x",
    slug: "x",
    name_zh: "",
    name_en: "",
    short_zh: "",
    short_en: "",
    category: "algorithm",
    audience: "college",
    format: { team: "team", venue: "online" },
    organizer_zh: "",
    organizer_en: "",
    summary_zh: "",
    summary_en: "",
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: "",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [],
    periodic: false,
    featured: false,
    popularity: 0,
    tags: [],
    ...over,
  };
}

/** "北京" and "大学生" sit in the name, "算法" only in a tag, "北京" also in a tag. */
const beijing = contest({
  id: "beijing-cup",
  slug: "beijing-cup",
  name_zh: "北京市大学生程序设计竞赛",
  name_en: "Beijing Collegiate Programming Contest",
  short_zh: "京赛",
  short_en: "BCCPC",
  summary_zh: "面向在校大学生的算法竞赛，冬季举办。",
  tags: ["算法", "北京"],
  popularity: 50,
});

/** The same two words, but only down in the summary — nothing in any name. */
const buried = contest({
  id: "some-cup",
  slug: "some-cup",
  name_zh: "某某杯",
  name_en: "Some Cup",
  summary_zh: "这是一场在北京举办的面向大学生的比赛。",
  popularity: 90,
});

/** The exact field set the old filter used, so a test can assert what it misses. */
function legacyBlob(c: Contest): string {
  return [
    c.name_zh,
    c.name_en,
    c.short_zh,
    c.short_en,
    c.organizer_zh,
    c.organizer_en,
    c.summary_zh,
    c.summary_en,
    ...c.tags,
  ]
    .join(" ")
    .toLowerCase();
}

test("tokenize splits on whitespace and CJK punctuation", () => {
  assert.deepEqual(tokenize("noip 2026"), ["noip", "2026"]);
  assert.deepEqual(tokenize("北京， 大学生；算法"), ["北京", "大学生", "算法"]);
  assert.deepEqual(tokenize("ACM/ICPC 2024"), ["acm", "icpc", "2024"]);
  assert.deepEqual(tokenize("  - CCPC   "), ["ccpc"]);
});

test("a punctuation-only query becomes one token rather than an empty list", () => {
  // An empty token list means "match everything". Falling back to the raw string
  // keeps a junk query *filtering* instead of silently dumping the catalog.
  assert.deepEqual(tokenize("（）"), ["（）"]);
  assert.equal(tokenize("   ").length, 0);
  assert.equal(tokenize("").length, 0);
  assert.equal(searchScore(beijing, "（"), 0);
});

test("multi-word queries are AND, not an adjacency phrase match", () => {
  const tokens = tokenize("北京 大学生");
  assert.deepEqual(tokens, ["北京", "大学生"]);
  // The old filter needed the literal bytes "北京 大学生" with one space. These
  // two words live inside one Chinese name with nothing between them, so the
  // phrase match missed it while AND finds it.
  assert.equal(legacyBlob(beijing).includes("北京 大学生"), false);
  assert.ok(relevance(beijing, tokens) > 0, "name hit");
  assert.ok(relevance(buried, tokens) > 0, "summary hit");
});

test("a term that matches nothing removes the contest", () => {
  assert.equal(relevance(beijing, tokenize("北京 完全不存在的词")), 0);
  assert.equal(matchesQuery(beijing, tokenize("北京 不存在")), false);
});

test("a name match outranks a summary-only match, and popularity cannot flip it", () => {
  // `buried` has popularity 90 vs 50, so an ordering that leans on popularity
  // would put it first. Relevance is what has to decide this.
  assert.ok(searchScore(beijing, "北京") > 0);
  assert.ok(searchScore(buried, "北京") > 0);
  assert.ok(
    searchScore(beijing, "北京") > searchScore(buried, "北京"),
    "name field must outweigh a higher-popularity summary hit",
  );
});

test("a query opening the name beats the same word mid-name", () => {
  assert.ok(relevance(beijing, tokenize("北京")) > relevance(beijing, tokenize("市大学生")));
});

test("matching a whole short-name word beats matching a fragment of it", () => {
  assert.ok(searchScore(beijing, "bccpc") > searchScore(beijing, "bcc"));
});

test("every term fitting in the name beats one term reaching into the summary", () => {
  const bothInName = searchScore(beijing, "程序设计 竞赛");
  const oneBuried = searchScore(buried, "北京 大学生");
  assert.ok(bothInName > 0 && oneBuried > 0);
  assert.ok(bothInName > oneBuried, `expected ${bothInName} > ${oneBuried}`);
});

test("search reaches tags, organizer, category and slug", () => {
  assert.ok(relevance(beijing, tokenize("算法")) > 0, "tag");
  assert.ok(relevance(contest({ name_zh: "测试", organizer_zh: "教育部" }), tokenize("教育部")) > 0, "organizer");
  assert.ok(relevance(contest({ name_zh: "测试", category: "ctf" }), tokenize("ctf")) > 0, "category");
  assert.ok(relevance(contest({ name_zh: "测试", slug: "blue-bridge-cup" }), tokenize("blue-bridge")) > 0, "slug");
});

test("search is case-insensitive", () => {
  assert.equal(searchScore(beijing, "BCCPC"), searchScore(beijing, "bccpc"));
  assert.ok(searchScore(beijing, "BCCPC") > 0);
});

test("an empty query is a no-op, not a filter", () => {
  assert.equal(relevance(beijing, []), 0);
  assert.equal(matchesQuery(beijing, []), true);
});

test("scoring the real catalog", () => {
  const infoOlympiad = tokenize("信息学 奥林匹克");
  const family = contests.filter((c) => relevance(c, infoOlympiad) > 0);
  assert.ok(family.length > 0, "expected at least one NOIP-family match");

  // "noip" must rank NOIP itself first, not just every contest that mentions it
  // somewhere in a summary.
  const ranked = contests
    .map((c) => ({ c, score: searchScore(c, "noip") }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  assert.ok(ranked.length > 0, "expected the seed catalog to contain NOIP");
  assert.match(ranked[0]!.c.slug, /noip/i);

  // Pinyin is deliberately unsupported. A pinyin query must return nothing
  // rather than pretending to understand it.
  assert.equal(contests.filter((c) => searchScore(c, "xinxi") > 0).length, 0);
});
