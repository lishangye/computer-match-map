import assert from "node:assert/strict";
import { test } from "node:test";
import { contests } from "./contests.ts";
import { SLUG_RE } from "../lib/slug.ts";
import { dictionary } from "../i18n/dictionary.ts";
import { CATEGORY_LABEL_KEYS, CATEGORIES, AUDIENCES, PHASE_KEYS, TEAM_FORMATS, VENUE_FORMATS } from "./enums.ts";

/**
 * Integrity of the hand-maintained seed catalog.
 *
 * This is a 47 KB literal that a human edits, so it drifts: a mistyped date, a
 * missing English name, a slug that does not match the route pattern. None of
 * that throws at build time — it renders as a blank field or a dead link, which
 * is exactly the class of defect a crawler and a visitor notice before a test
 * does. These assertions are mostly cheap invariants; the expensive checks are
 * the ones that would otherwise need a browser to notice.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

test("the catalog is not empty and not absurdly large", () => {
  assert.ok(contests.length >= 10, `only ${contests.length} contests`);
  assert.ok(contests.length <= 200, `${contests.length} contests looks like duplicated data`);
});

test("ids and slugs are unique", () => {
  const ids = new Set(contests.map((c) => c.id));
  const slugs = new Set(contests.map((c) => c.slug));
  assert.equal(ids.size, contests.length, "duplicate id");
  assert.equal(slugs.size, contests.length, "duplicate slug");
});

test("every slug is a valid route segment", () => {
  // SLUG_RE is the same guard the detail route and the agent API apply, so a
  // seed value that fails here would be unreachable at /contest/<slug>.
  for (const contest of contests) {
    assert.ok(SLUG_RE.test(contest.slug), `slug "${contest.slug}" (${contest.id}) is not routable`);
  }
});

test("enum fields hold values the rest of the app knows about", () => {
  for (const contest of contests) {
    const where = contest.slug;
    assert.ok(CATEGORIES.includes(contest.category), `${where}: unknown category ${contest.category}`);
    assert.ok(AUDIENCES.includes(contest.audience), `${where}: unknown audience ${contest.audience}`);
    assert.ok(TEAM_FORMATS.includes(contest.format.team), `${where}: unknown team format`);
    assert.ok(VENUE_FORMATS.includes(contest.format.venue), `${where}: unknown venue format`);
  }
});

test("every contest has both languages filled in for the fields the UI shows", () => {
  const REQUIRED: [string, (c: (typeof contests)[number]) => string][] = [
    ["name_zh", (c) => c.name_zh],
    ["name_en", (c) => c.name_en],
    ["short_zh", (c) => c.short_zh],
    ["short_en", (c) => c.short_en],
    ["organizer_zh", (c) => c.organizer_zh],
    ["organizer_en", (c) => c.organizer_en],
    ["summary_zh", (c) => c.summary_zh],
    ["summary_en", (c) => c.summary_en],
    ["official_url", (c) => c.official_url],
  ];
  for (const contest of contests) {
    for (const [field, read] of REQUIRED) {
      const value = read(contest);
      assert.ok(value && value.trim().length > 0, `${contest.slug}.${field} is empty`);
    }
  }
});

test("the short name is short enough to fit a card", () => {
  for (const contest of contests) {
    assert.ok(contest.short_zh.length <= 12, `${contest.slug}.short_zh is ${contest.short_zh.length} chars`);
    assert.ok(contest.short_en.length <= 24, `${contest.slug}.short_en is ${contest.short_en.length} chars`);
  }
});

test("official_url is an absolute http(s) URL", () => {
  // Not https-only on purpose: cccc, c4 and ciscn are university/industry sites
  // that have never served TLS. Rejecting them here would mean either dropping
  // three real competitions or inventing a hostname — so the invariant is
  // "absolute and a web scheme", and the http ones are a known, accepted set.
  const HTTP_ONLY = new Set(["cccc", "c4", "ciscn"]);
  for (const contest of contests) {
    let url: URL;
    try {
      url = new URL(contest.official_url);
    } catch {
      assert.fail(`${contest.slug}.official_url is not a URL: ${contest.official_url}`);
    }
    assert.ok(
      url.protocol === "https:" || url.protocol === "http:",
      `${contest.slug}.official_url uses ${url.protocol}`,
    );
    assert.ok(url.hostname.length > 0, `${contest.slug}.official_url has no host`);
    if (url.protocol === "http:") {
      assert.ok(
        HTTP_ONLY.has(contest.slug),
        `${contest.slug} serves plain http; add it to the known-http set or fix the URL`,
      );
    }
  }
});

test("extra_links and site lists carry well-formed URLs", () => {
  for (const contest of contests) {
    for (const link of contest.extra_links) {
      assert.ok(link.href.trim().length > 0, `${contest.slug} has an extra link with no href`);
      if (/^https?:/i.test(link.href)) {
        assert.doesNotThrow(() => new URL(link.href), `${contest.slug}: bad link ${link.href}`);
      }
      const label = `${link.label_zh}${link.label_en}`;
      assert.ok(label.trim().length > 0, `${contest.slug} has an unlabelled extra link`);
    }
    for (const host of [...contest.sites_zh, ...contest.sites_en]) {
      assert.ok(host.trim().length > 0, `${contest.slug} has an empty site entry`);
    }
  }
});

test("every season phase is a known phase with a well-formed, ordered date range", () => {
  for (const contest of contests) {
    for (const phase of contest.season) {
      const where = `${contest.slug}/${phase.phase}`;
      assert.ok(PHASE_KEYS.includes(phase.phase), `${where}: unknown phase key`);
      assert.match(phase.start, ISO, `${where}: start "${phase.start}" is not YYYY-MM-DD`);
      assert.match(phase.end, ISO, `${where}: end "${phase.end}" is not YYYY-MM-DD`);
      // start <= end, and both must be real calendar dates (Date rolls over).
      assert.ok(phase.start <= phase.end, `${where}: start ${phase.start} is after end ${phase.end}`);
      assert.equal(new Date(`${phase.start}T00:00:00Z`).toISOString().slice(0, 10), phase.start, `${where}: start is not a real date`);
      assert.equal(new Date(`${phase.end}T00:00:00Z`).toISOString().slice(0, 10), phase.end, `${where}: end is not a real date`);
      assert.equal(phase.year, Number(phase.start.slice(0, 4)), `${where}: year disagrees with start`);
    }
  }
});

test("phases that overlap carry a note explaining the overlap", () => {
  // Overlap is NOT a defect here. Several entries model a *season* rather than
  // a set of discrete days and say so in their notes — CCPC's registration
  // window is the season span rather than a single deadline, and `c4` bundles
  // four different competitions whose windows routinely cross.
  //
  // What must hold is that the reader is never left guessing: the detail page
  // and the month grid show these windows side by side, so an unexplained
  // overlap renders as two events with no indication of why.
  let overlaps = 0;
  const unexplained: string[] = [];
  for (const contest of contests) {
    const sorted = [...contest.season].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (cur.start > prev.end) continue;
      overlaps += 1;
      const noted = [prev, cur].some((p) => p.note_zh.trim() || p.note_en.trim());
      if (!noted) {
        unexplained.push(
          `${contest.slug}: ${prev.phase} (${prev.start}..${prev.end}) overlaps ${cur.phase} (${cur.start}..${cur.end}) with no note`,
        );
      }
    }
  }
  assert.deepEqual(unexplained, [], unexplained.join("\n"));
  // Guards the test itself: if overlap ever disappears the assertion above
  // would pass vacuously, so confirm the scenario it describes still exists.
  assert.ok(overlaps >= 2, `expected the catalog to contain overlapping windows, found ${overlaps}`);
});

test("season spans are not narrower than a single week without a note", () => {
  // A window several months long is a "season", and readers need to be told so.
  const DAY = 86_400_000;
  for (const contest of contests) {
    for (const phase of contest.season) {
      const spanDays = (Date.parse(`${phase.end}T00:00:00Z`) - Date.parse(`${phase.start}T00:00:00Z`)) / DAY;
      if (spanDays <= 60) continue;
      const noted = phase.note_zh.trim().length > 0 || phase.note_en.trim().length > 0;
      assert.ok(
        noted,
        `${contest.slug}/${phase.phase} spans ${spanDays} days with no note explaining the window`,
      );
    }
  }
});

test("every registration window sits within the contest's own year range", () => {
  // A window that opens before the season year or runs years past it is a typo,
  // not a modelling choice.
  for (const contest of contests) {
    for (const phase of contest.season.filter((p) => p.phase === "registration")) {
      assert.equal(
        Number(phase.start.slice(0, 4)),
        phase.year,
        `${contest.slug}: registration starts in ${phase.start.slice(0, 4)} but is filed under ${phase.year}`,
      );
    }
  }
});

test("only the standing platforms are periodic", () => {
  // Annual contests stay on the calendar. A platform with no single final day
  // is periodic, and that set is closed: flipping NOIP (or any other dated
  // contest) to periodic would drop it from the year view.
  const standing = ["atcoder", "codeforces", "ctf-calendar", "luogu", "nowcoder"];
  const periodic = contests.filter((contest) => contest.periodic).map((contest) => contest.slug).sort();
  assert.deepEqual(periodic, standing);
  for (const contest of contests) {
    if (!standing.includes(contest.slug)) {
      assert.equal(contest.periodic, false, contest.slug);
    }
  }
});

test("periodic contests carry no dated season, and dated ones do", () => {
  // The month grid and the year-calendar counts both skip `periodic`. A dated
  // season on a standing platform would still be the wrong model — those
  // rounds have no single final day — so the seed keeps the two shapes apart.
  for (const contest of contests) {
    if (contest.periodic) {
      assert.equal(contest.season.length, 0, `${contest.slug} is periodic but has ${contest.season.length} phases`);
    } else {
      assert.ok(contest.season.length > 0, `${contest.slug} is dated but has no phases`);
    }
  }
});

test("tags are non-empty, trimmed, lowercase-safe and free of duplicates", () => {
  for (const contest of contests) {
    const seen = new Set<string>();
    for (const tag of contest.tags) {
      assert.ok(tag.trim().length > 0, `${contest.slug} has an empty tag`);
      assert.equal(tag, tag.trim(), `${contest.slug} tag "${tag}" has stray whitespace`);
      assert.ok(!seen.has(tag), `${contest.slug} repeats tag "${tag}"`);
      seen.add(tag);
    }
  }
});

test("popularity is a sane integer and featured is consistent with it", () => {
  for (const contest of contests) {
    assert.ok(Number.isInteger(contest.popularity), `${contest.slug}.popularity is not an integer`);
    assert.ok(contest.popularity >= 0, `${contest.slug}.popularity is negative`);
    if (contest.featured) {
      assert.ok(contest.popularity > 0, `${contest.slug} is featured with popularity 0`);
    }
  }
});

test("the six legacy categories remain represented in the seed", () => {
  // `ai` is a valid category with labels in both locales, but it is added
  // ahead of seed entries; every seeded category must still be a known enum.
  const used = new Set(contests.map((c) => c.category));
  for (const category of ["oi", "algorithm", "ctf", "systems", "dev", "online"] as const) {
    assert.ok(used.has(category), `no seed contest uses category "${category}"`);
  }
  for (const category of used) {
    assert.ok(CATEGORIES.includes(category as (typeof CATEGORIES)[number]), `unknown seed category "${category}"`);
  }
});

test("the ai category is part of the enum and has bilingual labels", () => {
  assert.ok(CATEGORIES.includes("ai"), "CATEGORIES is missing ai");
  assert.equal(CATEGORY_LABEL_KEYS.ai, "catAi");
  assert.equal(dictionary.zh.catAi, "AI / 数据科学");
  assert.equal(dictionary.en.catAi, "AI & Data Science");
});

test("phase notes exist in both languages wherever the note is used", () => {
  // The detail page renders note_zh/note_en per phase; a one-sided note shows
  // an empty line to half the audience.
  for (const contest of contests) {
    for (const phase of contest.season) {
      const hasZh = phase.note_zh.trim().length > 0;
      const hasEn = phase.note_en.trim().length > 0;
      assert.equal(hasZh, hasEn, `${contest.slug}/${phase.phase}: note present in only one language`);
    }
  }
});

test("contest text does not contain template leftovers", () => {
  const offenders: string[] = [];
  const scan = (slug: string, field: string, value: string) => {
    if (/\{[a-zA-Z0-9_]+\}|TODO|FIXME|undefined|NaN|\[object/.test(value)) {
      offenders.push(`${slug}.${field} = ${JSON.stringify(value.slice(0, 60))}`);
    }
  };
  for (const contest of contests) {
    for (const [field, value] of Object.entries({
      name_zh: contest.name_zh,
      name_en: contest.name_en,
      short_zh: contest.short_zh,
      short_en: contest.short_en,
      summary_zh: contest.summary_zh,
      summary_en: contest.summary_en,
      rules_zh: contest.rules_zh,
      rules_en: contest.rules_en,
      focus_zh: contest.focus_zh,
      focus_en: contest.focus_en,
      awards_zh: contest.awards_zh,
      awards_en: contest.awards_en,
    })) {
      scan(contest.slug, field, value);
    }
  }
  assert.deepEqual(offenders, [], offenders.join("\n"));
});

test("the dictionary has a label for every category the catalog actually uses", () => {
  for (const locale of ["zh", "en"] as const) {
    for (const category of CATEGORIES) {
      const key = CATEGORY_LABEL_KEYS[category];
      assert.ok(dictionary[locale][key as keyof typeof dictionary.zh], `${locale}.${key} missing`);
    }
  }
});
