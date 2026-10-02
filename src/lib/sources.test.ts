import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  lacksFirstPartySource,
  groupSourcesByKind,
  parseSourceInput,
  SOURCE_KINDS,
  sortSourcesForDisplay,
  sourceCoverage,
  sourceAgeDaysSql,
  sourceDisplayLabel,
  sourceHost,
  SourceInputError,
  type PublicSource,
  sourceState,
  SOURCE_STALE_AFTER_DAYS,
  isFirstParty,
} from "./sources.ts";

const fieldOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    return err instanceof SourceInputError ? err.field : `unexpected:${(err as Error).name}`;
  }
  return "<did not throw>";
};

const base = { contestSlug: "noip", href: "https://www.noi.cn/" };

// --------------------------------------------------------------------------
// href is the security-relevant field: these render as anchors.
// --------------------------------------------------------------------------

test("a javascript: or data: href is refused, not stored", () => {
  // Stored XSS editable from the console. The season editor already refuses these
  // for extra_links; the rule moves with the links rather than being relaxed.
  for (const href of [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "  javascript:alert(1)  ",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
  ]) {
    assert.equal(fieldOf(() => parseSourceInput({ ...base, href })), "href", href);
  }
});

test("http and https are accepted and normalised", () => {
  assert.equal(parseSourceInput({ ...base, href: "https://www.noi.cn/" }).href, "https://www.noi.cn/");
  assert.equal(parseSourceInput({ ...base, href: "http://example.org/a" }).href, "http://example.org/a");
  // Trailing whitespace is trimmed before parsing, not after.
  assert.equal(parseSourceInput({ ...base, href: "  https://a.example/  " }).href, "https://a.example/");
});

test("a missing or unparseable href is refused", () => {
  assert.equal(fieldOf(() => parseSourceInput({ contestSlug: "noip" })), "href");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, href: "" })), "href");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, href: "not a url" })), "href");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, href: 42 })), "href");
  assert.equal(fieldOf(() => parseSourceInput(null)), "href");
});

test("a href is length-capped before it reaches the column", () => {
  const long = "https://a.example/" + "x".repeat(900);
  const out = parseSourceInput({ ...base, href: long });
  assert.ok(out.href.length <= 500, "href length " + out.href.length);
});

test("an unknown contest slug is refused, so a row cannot be attached to nothing", () => {
  assert.equal(fieldOf(() => parseSourceInput({ ...base, contestSlug: "../etc" })), "contestSlug");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, contestSlug: "" })), "contestSlug");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, contestSlug: "NOIP" })), "contestSlug");
});

// --------------------------------------------------------------------------
// An unclassified kind must not be read as an authoritative one.
// --------------------------------------------------------------------------

test("an unknown kind becomes `other`, never `official`", () => {
  // Trusting an unrecognised kind is the one failure this table exists to prevent.
  // Rejecting would 500 on a stale client; coercing to `other` says "not classified",
  // which is a fact the console can display.
  assert.equal(parseSourceInput({ ...base, kind: "totally-made-up" }).kind, "other");
  assert.equal(parseSourceInput({ ...base, kind: undefined }).kind, "other");
  assert.equal(parseSourceInput({ ...base, kind: "OFFICIAL" }).kind, "other", "case matters");
  for (const kind of SOURCE_KINDS) {
    assert.equal(parseSourceInput({ ...base, kind }).kind, kind);
  }
});

test("only first-party kinds count as authoritative", () => {
  for (const kind of ["official", "registration", "schedule", "rules", "results", "archive"]) {
    assert.equal(isFirstParty(kind), true, kind);
  }
  // The backfill marks every pre-existing extra link `other` rather than guessing
  // from its label, so the default has to land on the safe side.
  for (const kind of ["aggregator", "other", "nonsense", ""]) {
    assert.equal(isFirstParty(kind), false, kind);
  }
});

test("a contest whose only source is an aggregator has no authoritative source", () => {
  assert.equal(lacksFirstPartySource([{ kind: "aggregator" }]), true);
  assert.equal(lacksFirstPartySource([{ kind: "aggregator" }, { kind: "other" }]), true);
  assert.equal(lacksFirstPartySource([{ kind: "aggregator" }, { kind: "official" }]), false);
  assert.equal(lacksFirstPartySource([]), true);
});

test("booleans are only true when actually true", () => {
  // A checkbox sends "on", a JSON client may send 1 or "true". Anything that is not
  // strictly `true` must not be able to mark a link broken.
  assert.equal(parseSourceInput({ ...base, broken: true }).broken, true);
  for (const broken of ["true", 1, "yes", {}, []]) {
    assert.equal(parseSourceInput({ ...base, broken }).broken, false, JSON.stringify(broken));
  }
  assert.equal(parseSourceInput({ ...base, checked: true }).checked, true);
  assert.equal(parseSourceInput({ ...base }).checked, false, "unchecked by default");
});

test("sort order is clamped to a sane integer", () => {
  assert.equal(parseSourceInput({ ...base, sortOrder: -5 }).sortOrder, 0);
  assert.equal(parseSourceInput({ ...base, sortOrder: 9999 }).sortOrder, 999);
  assert.equal(parseSourceInput({ ...base, sortOrder: 3.6 }).sortOrder, 4);
  assert.equal(parseSourceInput({ ...base, sortOrder: "abc" }).sortOrder, 0);
  assert.equal(parseSourceInput({ ...base, sortOrder: null }).sortOrder, 0);
});

test("a bad id is refused rather than silently becoming a new row", () => {
  // `id: 0` is the shape a form sends for "no selection", and treating it as absent
  // would turn every edit of an existing row into a duplicate insert.
  assert.equal(fieldOf(() => parseSourceInput({ ...base, id: 0 })), "id");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, id: -1 })), "id");
  assert.equal(fieldOf(() => parseSourceInput({ ...base, id: 1.5 })), "id");
  assert.equal(parseSourceInput({ ...base, id: 7 }).id, 7);
  assert.equal(parseSourceInput({ ...base }).id, undefined, "absent id means insert");
});

// --------------------------------------------------------------------------
// State
// --------------------------------------------------------------------------

const TODAY = "2026-10-01";

test("a link nobody ever opened is `unchecked`, never `fresh`", () => {
  // The backfill leaves every pre-existing link unchecked, because nobody has
  // looked at it *in this system*. Rendering that as fresh would make the whole
  // signal decorative on day one.
  assert.equal(sourceState({ checkedAt: null }, TODAY), "unchecked");
  assert.equal(sourceState({ checkedAt: "" }, TODAY), "unchecked");
  assert.equal(sourceState({ checkedAt: "   " }, TODAY), "unchecked");
  assert.equal(sourceState({ checkedAt: "not-a-date" }, TODAY), "unchecked");
  assert.equal(sourceState({}, TODAY), "unchecked");
});

test("broken outranks everything", () => {
  // A moved site is not a link that needs re-checking; calling it "stale" keeps
  // inviting readers to click an address that no longer resolves.
  assert.equal(sourceState({ broken: true, checkedAt: null }, TODAY), "broken");
  assert.equal(sourceState({ broken: true, checkedAt: `${TODAY}T00:00:00Z` }, TODAY), "broken");
});

test("staleness is measured against the threshold, inclusively", () => {
  const at = (daysAgo: number) => {
    const d = new Date(Date.parse(`${TODAY}T00:00:00Z`) - daysAgo * 86_400_000).toISOString();
    return sourceState({ checkedAt: d }, TODAY);
  };
  assert.equal(at(0), "fresh");
  assert.equal(at(SOURCE_STALE_AFTER_DAYS), "fresh", "exactly at the threshold is still fresh");
  assert.equal(at(SOURCE_STALE_AFTER_DAYS + 1), "stale");
});

test("the threshold is a parameter so the boundary is reachable in a test", () => {
  const old = "2026-01-01T00:00:00Z";
  assert.equal(sourceState({ checkedAt: old }, TODAY, 100), "stale");
  assert.equal(sourceState({ checkedAt: old }, TODAY, 400), "fresh");
});

test("a future timestamp does not read as eternally fresh", () => {
  // Clock skew on a write, or a timezone mistake, can put `checked_at` ahead of
  // today. A negative age must not make the link permanently un-flagged.
  const future = "2027-01-01T00:00:00Z";
  const state = sourceState({ checkedAt: future }, TODAY);
  assert.ok(state === "fresh" || state === "stale", "got " + state);
});

// --------------------------------------------------------------------------
// Coverage
// --------------------------------------------------------------------------

test("an empty set is not reported as broken", () => {
  // A contest with no registered sources has not broken anything; the missing-source
  // case is `lacksFirstPartySource`, which asks a different question.
  const cover = sourceCoverage([], TODAY);
  assert.equal(cover.total, 0);
  assert.equal(cover.state, "fresh");
  assert.equal(cover.broken, 0);
});

test("coverage counts first-party and third-party separately", () => {
  const cover = sourceCoverage(
    [
      { kind: "official", checkedAt: `${TODAY}T00:00:00Z` },
      { kind: "aggregator", checkedAt: `${TODAY}T00:00:00Z` },
      { kind: "other", checkedAt: null },
    ],
    TODAY,
  );
  assert.equal(cover.total, 3);
  assert.equal(cover.firstParty, 1);
  assert.equal(cover.thirdParty, 2);
  assert.equal(cover.unchecked, 1);
});

test("the summary state is the worst state in the set", () => {
  const cases: [string, Record<string, unknown>[]][] = [
    ["fresh", [{ checkedAt: `${TODAY}T00:00:00Z` }]],
    ["stale", [{ checkedAt: `${TODAY}T00:00:00Z` }, { checkedAt: "2020-01-01T00:00:00Z", kind: "other" }]],
    ["unchecked", [{ checkedAt: null }]],
    ["broken", [{ checkedAt: null }, { broken: true }]],
  ];
  for (const [expected, sources] of cases) {
    assert.equal(sourceCoverage(sources as never, TODAY).state, expected, expected);
  }
});

test("one broken source outranks an unchecked one", () => {
  // Both are "needs a human", but a dead link is the one that sends a reader to a
  // 404, so it must not be averaged away by a merely-unlooked-at sibling.
  const cover = sourceCoverage([{ kind: "official", checkedAt: null }, { kind: "other", broken: true }], TODAY);
  assert.equal(cover.state, "broken");
  assert.equal(cover.unchecked, 1);
  assert.equal(cover.broken, 1);
});

// --------------------------------------------------------------------------
// Display order
// --------------------------------------------------------------------------

test("hand order wins, then kind, then id", () => {
  const sorted = sortSourcesForDisplay([
    { id: 1, kind: "aggregator", sortOrder: 1 },
    { id: 2, kind: "official", sortOrder: 0 },
    { id: 3, kind: "registration", sortOrder: 0 },
    { id: 4, kind: "nonsense", sortOrder: 0 },
  ]);
  assert.deepEqual(sorted.map((s) => s.id), [2, 3, 4, 1]);
});

test("sorting does not mutate its input", () => {
  const input = [
    { id: 2, kind: "official", sortOrder: 0 },
    { id: 1, kind: "other", sortOrder: 0 },
  ];
  const copy = [...input];
  sortSourcesForDisplay(input);
  assert.deepEqual(input, copy);
});

// --------------------------------------------------------------------------
// Grouping
// --------------------------------------------------------------------------

const pub = (id: number, kind: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    contestSlug: "noip",
    kind,
    labelZh: "",
    labelEn: "",
    href: `https://e${id}.example/`,
    checkedAt: null,
    broken: false,
    noteZh: "",
    noteEn: "",
    sortOrder: 0,
    state: "unchecked",
    firstParty: kind !== "aggregator",
    ...over,
  }) as never;

test("groups are ordered by kind, not by arrival", () => {
  const groups = groupSourcesByKind([
    pub(1, "aggregator"),
    pub(2, "other"),
    pub(3, "official"),
    pub(4, "registration"),
  ]);
  assert.deepEqual(
    groups.map((g) => g.kind),
    ["official", "registration", "aggregator", "other"],
  );
});

test("an empty group is not rendered as an empty heading", () => {
  const groups = groupSourcesByKind([pub(1, "official")]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].sources.length, 1);
});

test("an unrecognised kind still gets a group, at the end", () => {
  // A row written by a newer console than this one must still render rather than
  // vanish. `kindLabel` falls back to "Unclassified" for the heading.
  const groups = groupSourcesByKind([pub(1, "made-up"), pub(2, "official")]);
  assert.deepEqual(
    groups.map((g) => g.kind),
    ["official", "made-up"],
  );
});

test("grouping does not mutate its input, or reuse its arrays", () => {
  // A shared bucket would mean a later `.push` in the renderer writes into the
  // caller's array — the same shape of bug as sorting in place.
  const input = [pub(1, "official"), pub(2, "official")] as unknown as PublicSource[];
  const copy = [...input];
  const groups = groupSourcesByKind(input);
  groups[0].sources.push(pub(3, "official"));
  assert.deepEqual(input, copy, "input was mutated");
  assert.notEqual(groups[0].sources, input, "the group reuses the caller's array");
});

// --------------------------------------------------------------------------
// What a link is called
// --------------------------------------------------------------------------

test("a source with no label falls back to the host, never to nothing", () => {
  // An anchor with no text tells a reader nothing about what the page is, and the
  // backfill leaves labels empty for anything an editor has not touched.
  assert.equal(sourceDisplayLabel({ href: "https://www.noi.cn/" }, "zh"), "noi.cn");
  assert.equal(sourceDisplayLabel({ href: "https://noi.cn/x" }, "en"), "noi.cn");
  assert.equal(sourceDisplayLabel({ labelZh: "", labelEn: "", href: "https://a.example/p" }, "zh"), "a.example");
});

test("a label in the other language is better than a bare host", () => {
  assert.equal(sourceDisplayLabel({ labelZh: "报名站", labelEn: "Signup", href: "https://a.example" }, "en"), "Signup");
  assert.equal(sourceDisplayLabel({ labelZh: "报名站", labelEn: "Signup", href: "https://a.example" }, "zh"), "报名站");
  // One language filled in is enough; the other falls through to it.
  assert.equal(sourceDisplayLabel({ labelZh: "报名站", href: "https://a.example" }, "en"), "报名站");
});

test("whitespace-only labels count as no label", () => {
  assert.equal(sourceDisplayLabel({ labelZh: "   ", labelEn: "Signup", href: "https://a.example" }, "zh"), "Signup");
});

test("an unparseable href does not blank the row", () => {
  assert.equal(sourceHost("not a url"), "not a url");
  assert.equal(sourceDisplayLabel({ href: "not a url" }, "zh"), "not a url");
});

// --------------------------------------------------------------------------
// The SQL and the JS must be one definition of "old".
//
// The first version of the console's staleness filter read
// `(checked_at::date) - (now()::date) > 180` -- checked minus today, which is
// negative for everything in the past. Nothing errored: every age was below the
// threshold, so no source was ever stale, the filter always returned nothing, and
// `sourceState` in the same codebase kept saying something different. Both halves
// were green. The sign is pinned below.
// --------------------------------------------------------------------------

test("the SQL age counts forward from the link to today", () => {
  const sql = sourceAgeDaysSql("s");
  const nowAt = sql.indexOf("now()");
  const checkedAt = sql.indexOf("s.checked_at");
  assert.ok(nowAt !== -1 && checkedAt !== -1, "both operands present in " + sql);
  assert.ok(nowAt < checkedAt, "now() must be the minuend, or every age is negative");
  assert.match(sql, /Asia\/Shanghai/, "the day boundary is the site's, not UTC's");
});

test("the SQL fragment takes the table alias it is given", () => {
  // The console filters on `s.checked_at` and the health query on nothing at all;
  // a hardcoded alias would make one of them a syntax error.
  assert.match(sourceAgeDaysSql("src"), /src\.checked_at/);
  assert.match(sourceAgeDaysSql("s"), /s\.checked_at/);
});

test("the SQL threshold and the JS threshold are the same number", () => {
  // The console's stale filter is built from the same constant `sourceState` uses.
  // If these ever drift, the filter and the badge disagree on the same row.
  assert.equal(SOURCE_STALE_AFTER_DAYS, 180);
  assert.equal(sourceState({ checkedAt: "2026-10-01T00:00:00Z" }, "2026-10-01", SOURCE_STALE_AFTER_DAYS), "fresh");
});

// --------------------------------------------------------------------------
// The migration and this module have to agree on the kind set.
//
// This is not a style check. The first draft of 0008 backfilled `extra_links` as
// `community` — a value `SOURCE_KINDS` never had — and the check constraint rejected
// it. Migrations run inside a transaction, so the failure rolled the whole file
// back and left it unrecorded: every subsequent `getSql()` re-ran it and failed
// again, taking the entire site down rather than one row. The two lists are written
// by hand in two files, so nothing but a test keeps them in step.
// --------------------------------------------------------------------------

test("the kind check in migration 0008 lists exactly SOURCE_KINDS", () => {
  const migration = readFileSync(
    join(import.meta.dirname, "..", "..", "migrations", "0008_contest_sources.sql"),
    "utf8",
  );
  const match = /constraint contest_sources_kind_check\s+check \(kind in \(([^)]*)\)\)/.exec(migration);
  assert.ok(match, "contest_sources_kind_check not found in 0008_contest_sources.sql");

  const inDatabase = [...match[1].matchAll(/'([^']*)'/g)].map((found) => found[1]).sort();
  assert.deepEqual(inDatabase, [...SOURCE_KINDS].sort());
});

test("the kind the 0008 backfill writes is one the constraint accepts", () => {
  // Narrower than the check above on purpose: this is the assertion that would have
  // caught the original bug, and it names the row that broke.
  const migration = readFileSync(
    join(import.meta.dirname, "..", "..", "migrations", "0008_contest_sources.sql"),
    "utf8",
  );
  const written = [...migration.matchAll(/^\s*'(official|registration|schedule|rules|results|archive|aggregator|other|community)',\s*$/gm)].map(
    (found) => found[1],
  );
  assert.ok(written.length >= 2, "expected the backfill to write at least two kinds, got " + JSON.stringify(written));
  for (const kind of written) {
    assert.ok((SOURCE_KINDS as readonly string[]).includes(kind), `backfill writes unknown kind "${kind}"`);
  }
});

test("0008 has an href check, and its backfill skips links that would fail it", () => {
  // The two halves have to agree. A check constraint the backfill itself can trip
  // is a migration that cannot apply, and a migration that cannot apply takes down
  // every `getSql()` in the app rather than one row.
  const migration = readFileSync(
    join(import.meta.dirname, "..", "..", "migrations", "0008_contest_sources.sql"),
    "utf8",
  );
  assert.match(migration, /constraint contest_sources_href_check\s+check \(href ~\* '\^https\?:\/\/'\)/);
  const guarded = migration.match(/where\s+nullif\(btrim\([^)]*\), ''\)\s*~\*\s*'\^https\?:\/\/'/g) ?? [];
  assert.equal(guarded.length, 2, "both backfill selects must filter non-http links");
});

test("the backfill cannot mark anything as checked", () => {
  // Nobody has looked at these links *in this system*. A backfilled stamp would
  // make the "needs attention" view empty on day one, which is the opposite of what
  // an empty `checked_at` is for.
  const migration = readFileSync(
    join(import.meta.dirname, "..", "..", "migrations", "0008_contest_sources.sql"),
    "utf8",
  );
  const inserts = migration.slice(migration.indexOf("insert into contest_sources"));
  assert.doesNotMatch(inserts, /checked_at/i, "the backfill must not write checked_at");
});

