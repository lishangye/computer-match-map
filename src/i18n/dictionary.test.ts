import assert from "node:assert/strict";
import { test } from "node:test";
import { dictionary } from "./dictionary.ts";
import type { Category, PhaseKey } from "../data/types.ts";

/**
 * The zh/en dictionaries are typed as `Record<Lang, Dict>`, so TypeScript
 * already proves the top-level keys match. It proves nothing about the
 * *nested* records — `phase: Record<string, string>` and
 * `seo: Record<string, { title; desc }>` accept any subset, so a translation
 * added to one language and forgotten in the other compiles cleanly and shows
 * up as `undefined` at runtime. Those are the gaps this file closes.
 */

const LOCALES = ["zh", "en"] as const;

/** Every leaf path in an object, e.g. `seo.contest.title`, `weekdays.3`. */
function leafPaths(value: unknown, prefix = ""): string[] {
  if (value === null || value === undefined) return [prefix];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => leafPaths(item, `${prefix}.${index}`));
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) =>
      leafPaths(item, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [prefix];
}

function pathsOf(locale: (typeof LOCALES)[number]): Set<string> {
  return new Set(leafPaths(dictionary[locale]));
}

test("zh and en define exactly the same leaf paths", () => {
  const zh = pathsOf("zh");
  const en = pathsOf("en");
  const onlyZh = [...zh].filter((path) => !en.has(path));
  const onlyEn = [...en].filter((path) => !zh.has(path));
  assert.deepEqual(
    { onlyZh, onlyEn },
    { onlyZh: [], onlyEn: [] },
    `zh-only: ${onlyZh.join(", ")} | en-only: ${onlyEn.join(", ")}`,
  );
  assert.ok(zh.size > 200, `expected a substantial dictionary, saw ${zh.size} leaves`);
});

test("the nested seo block covers every page the routes can request", () => {
  // These are the SeoPage values the routes pass. A missing entry renders
  // `undefined` into <title> with no error anywhere.
  const PAGES = [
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
  ] as const;
  for (const locale of LOCALES) {
    const seo = dictionary[locale].seo;
    for (const page of PAGES) {
      const entry = seo[page];
      assert.ok(entry, `${locale}.seo.${page} is missing`);
      assert.ok(entry.title.trim().length > 0, `${locale}.seo.${page}.title is empty`);
      assert.ok(entry.desc.trim().length > 0, `${locale}.seo.${page}.desc is empty`);
    }
  }
});

test("the nested phase block covers every PhaseKey the data can contain", () => {
  const PHASES: PhaseKey[] = [
    "registration",
    "prelim",
    "regional",
    "final",
    "contest",
    "workshop",
  ];
  for (const locale of LOCALES) {
    for (const phase of PHASES) {
      const label = dictionary[locale].phase[phase];
      assert.ok(label, `${locale}.phase.${phase} is missing`);
      assert.ok(label.trim().length > 0, `${locale}.phase.${phase} is empty`);
    }
  }
});

test("no string value is empty or just whitespace", () => {
  const empties: string[] = [];
  for (const locale of LOCALES) {
    for (const path of pathsOf(locale)) {
      const value = path
        .split(".")
        .reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], dictionary[locale]);
      if (typeof value === "string" && value.trim() === "") empties.push(`${locale}.${path}`);
    }
  }
  assert.deepEqual(empties, [], `empty strings: ${empties.join(", ")}`);
});

test("English dictionary has no CJK leaks", () => {
  const leaks: string[] = [];
  for (const path of pathsOf("en")) {
    const value = path
      .split(".")
      .reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], dictionary.en);
    if (typeof value === "string" && /[\u4e00-\u9fff]/.test(value)) leaks.push(`en.${path} = ${value}`);
  }
  assert.deepEqual(leaks, [], leaks.join("\n"));
});

test("every interpolation token is a known one", () => {
  // `{n}` is the only token this app interpolates. A typo — `{count}`,
  // `{{n}}`, `{ n }` — does not throw; it renders literally in the UI, so the
  // check has to be on the token *name*, not on "is there a brace".
  const KNOWN = new Set(["{n}"]);
  const bad: string[] = [];
  for (const locale of LOCALES) {
    for (const path of pathsOf(locale)) {
      const value = path
        .split(".")
        .reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], dictionary[locale]);
      if (typeof value !== "string") continue;
      for (const token of value.match(/\{[^}]*\}/g) ?? []) {
        if (!KNOWN.has(token)) bad.push(`${locale}.${path} has ${token}`);
      }
    }
  }
  assert.deepEqual(bad, [], bad.join("\n"));
});

test("no value is left as a raw stub", () => {
  const suspicious: string[] = [];
  for (const locale of LOCALES) {
    for (const path of pathsOf(locale)) {
      const value = path
        .split(".")
        .reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], dictionary[locale]);
      if (typeof value !== "string") continue;
      if (/\bTODO\b|\bFIXME\b|待补|lorem ipsum/i.test(value)) {
        suspicious.push(`${locale}.${path} = ${JSON.stringify(value)}`);
      }
    }
  }
  assert.deepEqual(suspicious, [], suspicious.join("\n"));
});

test("placeholder tokens exist on both sides of the import feature", () => {
  // These interpolate live data, so a missing token is a visible bug in one
  // language only — exactly the class of defect the parity test cannot see.
  for (const token of ["{n}"]) {
    const zhKeys = Object.entries(dictionary.zh).filter(([, v]) => typeof v === "string" && (v as string).includes(token));
    const enKeys = Object.entries(dictionary.en).filter(([, v]) => typeof v === "string" && (v as string).includes(token));
    const zhSet = new Set(zhKeys.map(([k]) => k));
    const enSet = new Set(enKeys.map(([k]) => k));
    assert.deepEqual(
      [...enSet].filter((k) => !zhSet.has(k)),
      [],
      `en uses ${token} on keys zh does not`,
    );
  }
});

test("weekdays and months arrays are the same length in both locales", () => {
  for (const locale of LOCALES) {
    assert.equal(dictionary[locale].weekdays.length, 7, `${locale} weekdays`);
    assert.equal(dictionary[locale].months.length, 12, `${locale} months`);
  }
});

test("the site name is present and language-appropriate", () => {
  assert.ok(dictionary.zh.siteName.includes("赛图"), `zh.siteName=${dictionary.zh.siteName}`);
  assert.ok(dictionary.en.siteName.includes("Contest Atlas"), `en.siteName=${dictionary.en.siteName}`);
});

test("seo titles carry the site name so search results are branded", () => {
  for (const locale of LOCALES) {
    const brand = dictionary[locale].siteName;
    for (const [page, entry] of Object.entries(dictionary[locale].seo)) {
      assert.ok(
        entry.title.includes(brand),
        `${locale}.seo.${page}.title "${entry.title}" is missing the brand "${brand}"`,
      );
    }
  }
});

test("login copy no longer advertises removed Google or X sign-in", () => {
  for (const locale of LOCALES) {
    assert.doesNotMatch(dictionary[locale].loginLead, /Google|\bX\b/, `${locale}.loginLead`);
  }
});

test("home SEO copy describes current coverage without a hardcoded contest count", () => {
  const zh = dictionary.zh.seo.home.desc;
  const en = dictionary.en.seo.home.desc;
  assert.doesNotMatch(zh, /18\s*场|2026\s*全年/);
  assert.doesNotMatch(en, /18\s+computer contests|2026 schedules for 18/);
  for (const desc of [zh, en]) {
    assert.match(desc, /2026[–-]2027/);
    assert.match(desc, /AI/);
  }
});

test("categories referenced by the data have labels in both locales", () => {
  // Guards the filter panel rendering a raw enum value.
  const CATEGORIES: Record<Category, string> = {
    oi: "catOi",
    algorithm: "catAlgorithm",
    ctf: "catCtf",
    systems: "catSystems",
    dev: "catDev",
    online: "catOnline",
    ai: "catAi",
  };
  for (const locale of LOCALES) {
    for (const [category, key] of Object.entries(CATEGORIES)) {
      const label = (dictionary[locale] as unknown as Record<string, unknown>)[key];
      assert.ok(label, `${locale} has no label for category "${category}" (key ${key})`);
      assert.ok(String(label).trim().length > 0, `${locale}.${key} is empty`);
    }
  }
});
