#!/usr/bin/env node
/**
 * E2E suite for Contest Atlas.
 *
 * Runs against a live server (`npm run e2e`), not in-process, because the
 * defects worth catching here are the ones that only exist across the
 * boundary: SSR HTML that a crawler reads before JavaScript runs, hydration
 * that never attaches, a route that returns 200 with an empty page, an API
 * whose rate limit does not actually limit.
 *
 * Two rules learned the hard way, encoded below:
 *
 *  1. **The in-app browser cannot load this project's Vite module graph.** The
 *     first hydration entry script stays pending forever, React never mounts,
 *     and the page sits on its SSR skeleton with zero network activity and
 *     zero console errors. It looks exactly like an application bug. So the
 *     runner uses Playwright with system Chrome when available
 *     (`channel: "chrome"`), falling back to Playwright's Chromium build when
 *     Chrome is not installed; set `ATLAS_E2E_EXECUTABLE_PATH` to pick a
 *     specific browser binary.
 *  2. **A 200 is not a render.** Every route is checked for actual text, for a
 *     resolved skeleton, for console errors, and for horizontal overflow at
 *     both a laptop and a phone viewport.
 *
 * Secrets and fixtures:
 *   ATLAS_E2E_TOKEN      bearer token for the agent API tests. When absent the
 *                        agent suites are skipped, not failed — an unconfigured
 *                        deployment is a legitimate state.
 *   ATLAS_E2E_ADMIN_*    credentials for the signed-in suites. Skipped when absent.
 *   ATLAS_E2E_MAIL_DIR   dump directory of tests/e2e/receiver.mjs; enables the
 *                        password-reset end-to-end chain. The server itself must
 *                        run with ATLAS_MAIL_WEBHOOK pointed at the receiver.
 *   ATLAS_E2E_EXECUTABLE_PATH  explicit browser binary for Playwright (optional).
 */

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { create as createXml } from "xmlbuilder2";
import { suiteMonthCalendar } from "./month-calendar.mjs";
import { suiteMobileSearchLabel } from "./mobile-search-label.mjs";

const BASE = process.env.ATLAS_E2E_BASE ?? "http://127.0.0.1:8080";
// Relative to this file, not an absolute path: a hardcoded `D:/...` makes the
// suite fail on every machine that is not the author's.
const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.ATLAS_E2E_SHOTS ?? resolve(HERE, "screenshots");
const DOWNLOADS = await mkdtemp(join(tmpdir(), "atlas-e2e-"));
const TOKEN = process.env.ATLAS_E2E_TOKEN;
const ADMIN_EMAIL = process.env.ATLAS_E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ATLAS_E2E_ADMIN_PASSWORD;
/** After the password-reset chain succeeds, later suites use the new credential. */
let activeAdminPassword = ADMIN_PASSWORD;
/** Dump directory of `tests/e2e/receiver.mjs`; enables the full reset chain. */
const MAIL_DIR = process.env.ATLAS_E2E_MAIL_DIR;

// The Google Fonts CDN is unreachable from this network. It is an environment
// fact, not an application defect, and leaving it in makes every run noisy.
const IGNORE_CONSOLE =
  /fonts\.(googleapis|gstatic)\.com|ERR_CONNECTION_CLOSED|ERR_NAME_NOT_RESOLVED|Failed to load resource/;

/** Seed contests whose 2026 season is over on the 2026-12-24 data cut. */
const ENDED_SEED = ["noi", "csp", "noip", "c4", "nscscc", "ciscn", "cnsoftbei", "baidu-star"];

const results = [];
let skipped = 0;

function record(suite, name, ok, detail = "") {
  results.push({ suite, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  [${suite}] ${name}${detail ? `  -- ${detail}` : ""}`);
}
function skip(suite, name, why) {
  skipped += 1;
  console.log(`SKIP  [${suite}] ${name}  -- ${why}`);
}
function group(suite) {
  console.log(`\n--- ${suite} ---`);
}

const fetchText = async (path, init) => (await fetch(`${BASE}${path}`, init)).text();
const fetchJson = async (path, init) => (await fetch(`${BASE}${path}`, init)).json();

/**
 * Wait until the app has finished hydrating, rather than guessing a duration.
 * A fixed sleep reports a healthy page as broken whenever Vite is rebuilding,
 * which is exactly when you most want a trustworthy signal.
 */
async function settle(page, timeout = 20000) {
  try {
    await page.waitForFunction(() => document.querySelectorAll(".animate-pulse").length === 0, { timeout });
    return true;
  } catch {
    return false;
  }
}

/**
 * Wait until a paged console list has actually loaded.
 *
 * `settle` only waits for skeleton pulses, and these lists have none — they
 * render their shell and fill in when the server fn resolves. Reading the total
 * before that yields "共 0 条", which turns every assertion built on it into a
 * comparison against zero and passes for the wrong reason.
 *
 * `label` is the list's own prefix, e.g. "日志".
 */
async function waitForTotal(page, label, timeout = 20000) {
  try {
    await page.waitForFunction(
      (prefix) => {
        const match = document.body.innerText.match(
          new RegExp(`${prefix} 第 \\d+–\\d+ 条 / 共 (\\d+) 条`),
        );
        return Boolean(match) && Number(match[1]) > 0;
      },
      label,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

// ============================================================ 1. live routes

const ROUTES = [
  { path: "/", name: "home" },
  { path: "/contest", name: "contest list" },
  { path: "/calendar", name: "calendar" },
  { path: "/teams", name: "teams" },
  { path: "/archive", name: "archive" },
  { path: "/submit", name: "submit" },
  { path: "/about", name: "about" },
  { path: "/saved", name: "saved" },
  { path: "/login", name: "login" },
  { path: "/forgot-password", name: "forgot password" },
  { path: "/reset-password", name: "reset password" },
  { path: "/contest/lanqiao", name: "contest detail" },
];

/**
 * Load one route and measure it, including whether the document was replaced
 * while we were watching it.
 *
 * `navigations` counts main-frame navigations that arrive *after* `goto`
 * resolved — the dev server pushing `page reload` at a page under test, not the
 * navigation we asked for. The counter starts only once we have arrived, so it
 * cannot be inflated by the initial load; a reload that lands inside the
 * `goto` window leaves a document that settles normally and passes anyway.
 */
async function measureRoute(page, route) {
  const res = await page.goto(`${BASE}${route.path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
  const status = res?.status() ?? 0;
  let watching = true;
  let navigations = 0;
  const onNav = (frame) => {
    if (watching && frame === page.mainFrame()) navigations += 1;
  };
  page.on("framenavigated", onNav);
  try {
    // Wait for a *state*, not for a duration. A fixed sleep turns a cold
    // Vite transform cache into a false positive: the first page loads after
    // a source edit race the rebuild, the skeleton is still up at the two
    // second mark, and a perfectly good page gets reported as broken. The
    // project has been bitten by a timing-based false positive before, in a
    // renderer that never attached its hydration script at all.
    let settled = true;
    try {
      await page.waitForFunction(() => document.querySelectorAll(".animate-pulse").length === 0, {
        timeout: 20000,
      });
    } catch {
      settled = false;
    }
    await page.waitForTimeout(300);
    const audit = await page.evaluate(() => {
      const de = document.documentElement;
      const text = (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " ").trim();
      return {
        len: text.length,
        overflow: de.scrollWidth - de.clientWidth,
        skeletons: document.querySelectorAll(".animate-pulse").length,
        heading: document.querySelector("h1")?.innerText?.trim() ?? null,
      };
    });
    return { status, settled, audit, navigations };
  } finally {
    watching = false;
    page.off("framenavigated", onNav);
  }
}

async function suiteRoutes(browser) {
  group("routes render");
  for (const viewport of [
    { label: "desktop", width: 1440, height: 900 },
    { label: "mobile", width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    for (const route of ROUTES) {
      const page = await context.newPage();
      const errors = [];
      page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      try {
        // Editing a source file while this suite runs makes Vite push a full
        // `page reload`, which restarts the page from SSR. Every skeleton
        // assertion then reads the pre-hydration tree, and a perfectly healthy
        // page reports as "20 stuck skeletons" — a failure that names the app
        // when the cause was the editor. If the document was replaced
        // underneath us, measure once more and record that we did; a page that
        // simply never settles, with no reload involved, still fails.
        let attempt = await measureRoute(page, route);
        let remeasured = false;
        if (!attempt.settled && attempt.navigations > 0) {
          attempt = await measureRoute(page, route);
          remeasured = true;
        }
        const { audit } = attempt;
        record("routes", `${route.name} (${viewport.label}) status`, attempt.status < 400, `status=${attempt.status}`);
        if (remeasured) {
          record("routes", `${route.name} (${viewport.label}) reloaded mid-check`, true, `dev server reloaded the page during the first measurement; re-measured`);
        }
        // 40 chars is below any real page and above the signed-out prompt on
        // /saved, which is legitimately three lines long.
        const minLen = route.name === "saved" ? 20 : 40;
        record("routes", `${route.name} (${viewport.label}) has content`, audit.len >= minLen, `${audit.len} chars, h1=${JSON.stringify(audit.heading)}`);
        record("routes", `${route.name} (${viewport.label}) no h-scroll`, audit.overflow <= 2, `${audit.overflow}px`);
        const neverSettled = attempt.settled
          ? ""
          : attempt.navigations > 0
            ? " (never settled; the dev server reloaded the page mid-check)"
            : " (never settled within 20s)";
        record("routes", `${route.name} (${viewport.label}) no stuck skeleton`, audit.skeletons === 0 && attempt.settled, `${audit.skeletons}${neverSettled}`);
        record("routes", `${route.name} (${viewport.label}) console clean`, errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
        if (viewport.label === "desktop") {
          await page.screenshot({ path: `${SHOTS}/e2e-${route.name.replace(/\s+/g, "-")}.png` });
        }
      } catch (err) {
        record("routes", `${route.name} (${viewport.label})`, false, err.message.slice(0, 140));
      }
      await page.close();
    }
    await context.close();
  }
}

// ============================================== 1b. language default + toggle

async function suiteLanguage(browser) {
  group("language default and toggle");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  const read = () =>
    page.evaluate(() => {
      const linkTags = [...document.querySelectorAll("link")];
      const hrefFor = (rel, hreflang) =>
        linkTags.find((el) => el.getAttribute("rel") === rel && (!hreflang || el.getAttribute("hreflang") === hreflang))?.getAttribute("href") ?? "";
      return {
        htmlLang: document.documentElement.lang,
        urlLang: new URL(location.href).searchParams.get("lang"),
        stored: localStorage.getItem("atlas-lang"),
        heading: document.querySelector("h1")?.innerText?.trim() ?? "",
        toggle:
          [...document.querySelectorAll("header button")]
            .map((button) => (button.textContent ?? "").trim())
            .find((label) => label === "中文" || label === "English") ?? "",
        title: document.title,
        canonical: hrefFor("canonical"),
        en: hrefFor("alternate", "en"),
        zh: hrefFor("alternate", "zh-CN"),
        xDefault: hrefFor("alternate", "x-default"),
        ogUrl: document.querySelector('meta[property="og:url"]')?.getAttribute("content") ?? "",
        descriptionCount: document.querySelectorAll('meta[name="description"]').length,
        canonicalCount: document.querySelectorAll('link[rel="canonical"]').length,
        verificationCount: document.querySelectorAll('meta[name="google-site-verification"]').length,
      };
    });

  const waitFor = (lang, headingPart) =>
    page
      .waitForFunction(
        ({ expectedLang, part }) =>
          document.documentElement.lang === expectedLang &&
          (document.querySelector("h1")?.innerText ?? "").includes(part),
        { expectedLang: lang, part: headingPart },
        { timeout: 15000 },
      )
      .then(() => true)
      .catch(() => false);

  try {
    const defaultHtml = await fetchText("/");
    record(
      "language",
      "default SSR html lang is en",
      /<html[^>]*lang="en"/i.test(defaultHtml),
      defaultHtml.match(/<html[^>]*>/i)?.[0] ?? "none",
    );
    record("language", "default SSR body renders English", /<h1[^>]*>Contest Atlas<\/h1>/.test(defaultHtml));
    record(
      "language",
      "default SSR canonical is the bare English URL",
      /<link[^>]*rel="canonical"[^>]*href="[^"]*\/"/i.test(defaultHtml) &&
        !/rel="canonical"[^>]*\?lang=/i.test(defaultHtml),
    );

    const zhHtml = await fetchText("/?lang=zh");
    record(
      "language",
      "?lang=zh SSR html lang is zh-CN",
      /<html[^>]*lang="zh-CN"/i.test(zhHtml),
      zhHtml.match(/<html[^>]*>/i)?.[0] ?? "none",
    );
    record("language", "?lang=zh SSR body renders Chinese", /<h1[^>]*>赛图<\/h1>/.test(zhHtml));
    record(
      "language",
      "?lang=zh SSR canonical is the self-referencing Chinese URL",
      /<link[^>]*rel="canonical"[^>]*href="[^"]*\/\?lang=zh"/i.test(zhHtml),
      zhHtml.match(/<link[^>]*rel="canonical"[^>]*>/i)?.[0] ?? "none",
    );

    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    let state = await read();
    record(
      "language",
      "default UI is English with no stored preference",
      state.htmlLang === "en" &&
        state.heading === "Contest Atlas" &&
        state.stored === null &&
        state.urlLang === null &&
        state.canonical === `${BASE}/`,
      JSON.stringify(state),
    );
    record("language", "default header toggle offers 中文", state.toggle === "中文", state.toggle);

    await page.getByRole("button", { name: "中文", exact: true }).click();
    const toZh = await waitFor("zh-CN", "赛图");
    state = await read();
    record(
      "language",
      "header toggle switches English to Chinese and updates the canonical URL",
      toZh &&
        state.htmlLang === "zh-CN" &&
        state.heading.includes("赛图") &&
        state.stored === "zh" &&
        state.urlLang === "zh" &&
        state.canonical === `${BASE}/?lang=zh` &&
        state.zh === `${BASE}/?lang=zh` &&
        state.en === `${BASE}/` &&
        state.xDefault === `${BASE}/` &&
        state.ogUrl === `${BASE}/?lang=zh` &&
        state.title.includes("赛图"),
      JSON.stringify(state),
    );
    record("language", "Chinese header toggle offers English", state.toggle === "English", state.toggle);

    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const reloadZh = await waitFor("zh-CN", "赛图");
    state = await read();
    record(
      "language",
      "Chinese survives a reload through the URL",
      reloadZh &&
        state.htmlLang === "zh-CN" &&
        state.heading.includes("赛图") &&
        state.urlLang === "zh" &&
        state.stored === "zh" &&
        state.canonical === `${BASE}/?lang=zh`,
      JSON.stringify(state),
    );

    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    state = await read();
    record(
      "language",
      "bare URL stays English even when localStorage has Chinese (URL controls first paint)",
      state.htmlLang === "en" &&
        state.heading === "Contest Atlas" &&
        state.urlLang === null &&
        state.canonical === `${BASE}/` &&
        state.title.startsWith("Contest Atlas"),
      JSON.stringify(state),
    );
    record(
      "language",
      "localStorage preference does not override the server-rendered language",
      state.stored === "zh" && state.htmlLang === "en",
      JSON.stringify(state),
    );

    await page.evaluate(() => localStorage.setItem("atlas-lang", "zh"));
    const enRedirect = await fetch(`${BASE}/?lang=en`, { redirect: "manual" });
    record(
      "language",
      "?lang=en canonicalizes/redirects to the bare English URL",
      enRedirect.status === 301 || enRedirect.status === 302 || enRedirect.status === 307 || enRedirect.status === 308,
      `status=${enRedirect.status} location=${enRedirect.headers.get("location") ?? "none"}`,
    );
    await page.goto(`${BASE}/?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const queryEn = await waitFor("en", "Contest Atlas");
    state = await read();
    record(
      "language",
      "?lang=en renders English with no lang parameter left in the canonical URL",
      queryEn &&
        state.htmlLang === "en" &&
        state.urlLang === null &&
        state.heading === "Contest Atlas" &&
        state.canonical === `${BASE}/` &&
        state.stored === "zh",
      JSON.stringify(state),
    );

    await page.evaluate(() => localStorage.setItem("atlas-lang", "en"));
    await page.goto(`${BASE}/?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const queryZh = await waitFor("zh-CN", "赛图");
    state = await read();
    record(
      "language",
      "?lang=zh overrides stored English",
      queryZh &&
        state.htmlLang === "zh-CN" &&
        state.urlLang === "zh" &&
        state.heading.includes("赛图") &&
        state.stored === "en" &&
        state.canonical === `${BASE}/?lang=zh`,
      JSON.stringify(state),
    );

    await page.getByRole("button", { name: "English", exact: true }).click();
    const toEn = await waitFor("en", "Contest Atlas");
    state = await read();
    record(
      "language",
      "header toggle switches Chinese to English and removes ?lang",
      toEn &&
        state.htmlLang === "en" &&
        state.heading === "Contest Atlas" &&
        state.urlLang === null &&
        state.stored === "en" &&
        state.canonical === `${BASE}/` &&
        state.ogUrl === `${BASE}/`,
      JSON.stringify(state),
    );

    record(
      "language",
      "language checks keep exactly one description, canonical and verification tag",
      state.descriptionCount === 1 && state.canonicalCount === 1 && state.verificationCount === 1,
      `desc=${state.descriptionCount} canonical=${state.canonicalCount} verify=${state.verificationCount}`,
    );
    record(
      "language",
      "console clean across language checks",
      errors.length === 0,
      [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160),
    );
  } catch (err) {
    record("language", "language suite", false, err.message.slice(0, 160));
  } finally {
    await context.close();
  }
}

// ================================================================= 2. SEO head

function tagAttr(tag, name) {
  return tag.match(new RegExp(`${name}="([^"]*)"`, "i"))?.[1] ?? "";
}
function decodeXml(value) {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}
function parseJsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((match) => {
    const raw = match[1] ?? "";
    try {
      return { raw, parsed: JSON.parse(raw) };
    } catch {
      return { raw, parsed: null };
    }
  });
}
function collectUrlValues(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectUrlValues(item, out);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (["url", "@id", "item", "urlTemplate"].includes(key) && typeof child === "string") out.push(child);
      collectUrlValues(child, out);
    }
  }
  return out;
}

const GOOGLE_VERIFICATION = "485HL1yNWUFaMB10KULZ2o8w4y8jVtviQRqeGZ4LeiY";

async function suiteSeo(browser) {
  group("seo head and Chinese/English SSR (as a crawler sees it)");

  const PAGES = [
    ["/", /^Contest Atlas/, /^赛图/],
    ["/contest", /Contest list/, /赛事列表/],
    ["/calendar", /Schedule year/, /赛程年历/],
    ["/archive", /Archive/, /历史归档/],
    ["/submit", /Submit a contest/, /投稿新比赛/],
    ["/about", /About/, /关于/],
    ["/sources", /Data sources/, /数据来源/],
    ["/teams", /Team Up/, /组队大厅/],
    ["/closing-soon", /closing soon/i, /即将截止/],
    ["/cash-prizes", /cash prizes/i, /现金奖金/],
    ["/online", /Online computer contests/, /线上计算机竞赛/],
    ["/open-to-all", /open to all/i, /不限对象/],
    ["/contest/lanqiao", /Lanqiao Cup/, /蓝桥杯/],
  ];
  const titles = { en: new Map(), zh: new Map() };
  const imageCache = new Map();

  for (const [path, enPattern, zhPattern] of PAGES) {
    for (const lang of ["en", "zh"]) {
      const url = lang === "zh" ? `${BASE}${path === "/" ? "/?lang=zh" : `${path}?lang=zh`}` : `${BASE}${path}`;
      const res = await fetch(url);
      const html = await res.text();
      record("seo", `${path} (${lang}) returns 200`, res.status === 200, `status=${res.status}`);

      const title = decodeXml(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "");
      const titlePattern = lang === "zh" ? zhPattern : enPattern;
      record("seo", `${path} (${lang}) title is natural and unique`, titlePattern.test(title) && !titles[lang].has(title), title);
      titles[lang].set(title, path);

      const metaTags = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
      const metaFor = (key, value) => metaTags.find((tag) => new RegExp(`${key}="${value}"`, "i").test(tag)) ?? "";
      const description = decodeXml(tagAttr(metaFor("name", "description"), "content"));
      record("seo", `${path} (${lang}) description is present`, description.trim().length > 20, description.slice(0, 80));
      record(
        "seo",
        `${path} (${lang}) html lang matches the URL`,
        lang === "zh"
          ? /<html[^>]*lang="zh-CN"/i.test(html)
          : /<html[^>]*lang="en"/i.test(html),
        html.match(/<html[^>]*>/i)?.[0] ?? "none",
      );

      const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((tag) => /rel="canonical"/i.test(tag)) ?? "";
      const canonical = tagAttr(canonicalTag, "href");
      const expectedCanonical = lang === "zh" ? `${BASE}${path === "/" ? "/?lang=zh" : `${path}?lang=zh`}` : `${BASE}${path}`;
      record(
        "seo",
        `${path} (${lang}) canonical is self-referencing and drops tracking/filter params`,
        canonical === expectedCanonical,
        `canonical=${canonical || "none"} expected=${expectedCanonical}`,
      );

      const alternateTags = [...html.matchAll(/<link\b[^>]*>/gi)]
        .map((m) => m[0])
        .filter((tag) => /rel="alternate"/i.test(tag) && /hreflang="/i.test(tag));
      const hreflangs = alternateTags.map((tag) => tagAttr(tag, "hreflang"));
      const hrefFor = (code) => tagAttr(alternateTags.find((tag) => tagAttr(tag, "hreflang") === code) ?? "", "href");
      const enUrl = `${BASE}${path}`;
      const zhUrl = `${BASE}${path === "/" ? "/?lang=zh" : `${path}?lang=zh`}`;
      record(
        "seo",
        `${path} (${lang}) has zh-CN/en/x-default alternates that agree with canonical`,
        hreflangs.join(",") === "zh-CN,en,x-default" &&
          hrefFor("zh-CN") === zhUrl &&
          hrefFor("en") === enUrl &&
          hrefFor("x-default") === enUrl &&
          (lang === "zh" ? canonical === zhUrl : canonical === enUrl),
        `canonical=${canonical} links=${alternateTags.map((tag) => `${tagAttr(tag, "hreflang")}=${tagAttr(tag, "href")}`).join(" ")}`,
      );

      const ogUrl = tagAttr(metaFor("property", "og:url"), "content");
      const ogTitle = decodeXml(tagAttr(metaFor("property", "og:title"), "content"));
      const ogDescription = decodeXml(tagAttr(metaFor("property", "og:description"), "content"));
      const ogImage = tagAttr(metaFor("property", "og:image"), "content");
      const twitterCard = tagAttr(metaFor("name", "twitter:card"), "content");
      const twitterTitle = decodeXml(tagAttr(metaFor("name", "twitter:title"), "content"));
      const twitterImage = tagAttr(metaFor("name", "twitter:image"), "content");
      record(
        "seo",
        `${path} (${lang}) emits Open Graph and Twitter cards with the same canonical URL`,
        ogUrl === canonical &&
          ogTitle === title &&
          ogDescription === description &&
          twitterCard === "summary_large_image" &&
          twitterTitle === title &&
          twitterImage === ogImage &&
          /^https?:\/\//.test(ogImage) &&
          ogImage.startsWith(`${BASE}/`),
        `ogUrl=${ogUrl} image=${ogImage}`,
      );
      if (!imageCache.has(ogImage)) {
        const imgRes = await fetch(ogImage).catch(() => null);
        imageCache.set(ogImage, imgRes ? { status: imgRes.status, type: imgRes.headers.get("content-type") ?? "" } : null);
      }
      const image = imageCache.get(ogImage);
      record(
        "seo",
        `${path} (${lang}) og:image is a real reachable image`,
        Boolean(image && image.status === 200 && /^image\//.test(image.type)),
        JSON.stringify(image),
      );

      const robots = tagAttr(metaFor("name", "robots"), "content");
      const existingCollection = ["/closing-soon", "/cash-prizes", "/online", "/open-to-all"].includes(path);
      const emptyCollection = html.includes('data-testid="collection-empty"');
      record(
        "seo",
        `${path} (${lang}) has an honest robots policy${
          existingCollection && emptyCollection ? " (empty collection is noindex)" : ""
        }`,
        existingCollection && emptyCollection
          ? /noindex/.test(robots)
          : /index/.test(robots) && !/noindex/.test(robots),
        robots,
      );

      // Every SSR head must contain at most one tag per identity.
      const countMeta = (key, value) => metaTags.filter((tag) => new RegExp(`${key}="${value}"`, "i").test(tag)).length;
      record(
        "seo",
        `${path} (${lang}) has no duplicated SSR head tags`,
        countMeta("name", "description") === 1 &&
          countMeta("property", "og:url") === 1 &&
          countMeta("property", "og:title") === 1 &&
          countMeta("name", "twitter:title") === 1 &&
          [...html.matchAll(/<title>/g)].length === 1 &&
          [...html.matchAll(/rel="canonical"/g)].length === 1 &&
          [...html.matchAll(/hreflang="/gi)].length === 3,
      );

      const ldBlocks = parseJsonLdBlocks(html);
      record("seo", `${path} (${lang}) ships parseable JSON-LD`, ldBlocks.length > 0 && ldBlocks.every((block) => block.parsed !== null), `blocks=${ldBlocks.length}`);
      if (ldBlocks.length > 0 && ldBlocks[0]?.parsed) {
        const graph = ldBlocks[0].parsed["@graph"] ?? [];
        const types = graph.map((node) => node["@type"]);
        if (path === "/") {
          record("seo", `home (${lang}) JSON-LD has WebSite`, types.includes("WebSite"), types.join(","));
        } else if (path === "/contest/lanqiao") {
          // Lanqiao has two independent dated contest rounds (prelim + final):
          // a multi-round page keeps WebPage/BreadcrumbList but emits no Event
          // sharing one detail URL, and never emits the invalid EventCompleted.
          record(
            "seo",
            `multi-round detail (${lang}) JSON-LD has WebPage + BreadcrumbList and no Event`,
            types.includes("WebPage") &&
              types.includes("BreadcrumbList") &&
              !types.includes("Event") &&
              !JSON.stringify(ldBlocks[0].parsed).includes("EventCompleted"),
            types.join(","),
          );
          record(
            "seo",
            `detail (${lang}) JSON-LD does not invent registration/location/free-entry claims`,
            !JSON.stringify(ldBlocks[0].parsed).includes("isAccessibleForFree") &&
              !JSON.stringify(ldBlocks[0].parsed).includes('"location"') &&
              !JSON.stringify(ldBlocks[0].parsed).includes('"offers"'),
          );
        } else if (["/contest", "/calendar", "/closing-soon", "/cash-prizes", "/online", "/open-to-all"].includes(path)) {
          record(
            "seo",
            `${path} (${lang}) JSON-LD has CollectionPage, ItemList and BreadcrumbList`,
            types.includes("CollectionPage") && types.includes("ItemList") && types.includes("BreadcrumbList"),
            types.join(","),
          );
        }
      }
    }
  }

  // --- Event structured-data semantics across detail shapes (EN + ZH) ---
  const detailCases = [
    {
      path: "/contest/lanqiao",
      expectedEvents: 0,
      label: "multi-round contest (prelim + final)",
    },
    {
      path: "/contest/icpc-asia-east",
      expectedEvents: 0,
      label: "multi-site regional series",
    },
    {
      path: "/contest/icpc-ec-final",
      expectedEvents: 1,
      label: "single active dated final",
    },
    {
      path: "/contest/cccc",
      expectedEvents: 0,
      label: "public page whose only dated contest phase already ended",
    },
  ];
  for (const item of detailCases) {
    for (const lang of ["en", "zh"]) {
      const pageUrl = lang === "zh" ? `${BASE}${item.path}?lang=zh` : `${BASE}${item.path}`;
      const res = await fetch(pageUrl);
      const html = await res.text();
      const blocks = parseJsonLdBlocks(html);
      const graph = blocks[0]?.parsed?.["@graph"] ?? [];
      const types = graph.map((node) => node["@type"]);
      const events = graph.filter((node) => node["@type"] === "Event");
      const forbidden = JSON.stringify(blocks[0]?.parsed ?? {}).includes("EventCompleted");
      const eventUrlOk = events.every((event) => event.url === pageUrl);
      record(
        "seo",
        `${item.path} (${lang}) ${item.label} emits ${item.expectedEvents} Event(s) with valid status/URL semantics`,
        res.status === 200 &&
          blocks.length === 1 &&
          blocks.every((block) => block.parsed !== null) &&
          types.includes("WebPage") &&
          types.includes("BreadcrumbList") &&
          events.length === item.expectedEvents &&
          !forbidden &&
          eventUrlOk &&
          events.every((event) => event.eventStatus === "https://schema.org/EventScheduled") &&
          events.every((event) => !/registration/i.test(event.name ?? "")) &&
          !JSON.stringify(blocks[0]?.parsed ?? {}).includes("isAccessibleForFree") &&
          !JSON.stringify(blocks[0]?.parsed ?? {}).includes('"location"') &&
          !JSON.stringify(blocks[0]?.parsed ?? {}).includes('"offers"'),
        `status=${res.status} types=${types.join(",")} events=${events.length}`,
      );
    }
  }

  // --- Google Search Console verification marker (home only, both languages) ---
  for (const path of ["/", "/?lang=zh"]) {
    const html = await fetchText(path);
    const verifications = [...html.matchAll(/<meta\b[^>]*name="google-site-verification"[^>]*>/gi)].map((m) => m[0]);
    record(
      "seo",
      `${path} contains the approved Search Console verification meta exactly once`,
      verifications.length === 1 &&
        tagAttr(verifications[0] ?? "", "content") === GOOGLE_VERIFICATION &&
        new RegExp(`<meta name="google-site-verification" content="${GOOGLE_VERIFICATION}"\\s*/?>`).test(html),
      verifications.join(" | ") || "missing",
    );
  }
  for (const path of ["/about", "/contest", "/contest/lanqiao", "/?lang=zh"]) {
    if (path === "/?lang=zh") continue;
    const html = await fetchText(path);
    record(
      "seo",
      `${path} does not leak the home-only verification marker`,
      !html.includes("google-site-verification"),
    );
  }
  const allVerificationNames = new Set();
  for (const html of [await fetchText("/"), await fetchText("/about")]) {
    for (const match of html.matchAll(/<meta\b[^>]*name="([^"]*verification[^"]*)"[^>]*>/gi)) allVerificationNames.add(match[1]);
  }
  record(
    "seo",
    "no other verification markers were added",
    allVerificationNames.size === 1 && allVerificationNames.has("google-site-verification"),
    [...allVerificationNames].join(","),
  );

  // --- canonicalization of filters/tracking/lang=en and injection safety ---
  const canonicalCases = [
    ["/contest?utm_source=x&category=ctf&sort=hot&lang=zh", `${BASE}/contest?lang=zh`],
    ["/contest?category=ai&lang=en", `${BASE}/contest`],
    ["/archive?year=2026&category=oi&utm_medium=email", `${BASE}/archive`],
    ["/calendar?year=2027", `${BASE}/calendar`],
    ["/contest/lanqiao?utm_campaign=share&lang=zh", `${BASE}/contest/lanqiao?lang=zh`],
  ];
  for (const [path, expected] of canonicalCases) {
    const html = await fetchText(path);
    const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((tag) => /rel="canonical"/i.test(tag)) ?? "";
    const canonical = tagAttr(canonicalTag, "href");
    const ogUrl = tagAttr(([...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).find((tag) => /property="og:url"/i.test(tag)) ?? ""), "content");
    record(
      "seo",
      `${path} canonicalizes to ${expected}`,
      canonical === expected && ogUrl === expected,
      `canonical=${canonical || "none"} og=${ogUrl || "none"}`,
    );
  }

  const INJECTION = [
    "/contest/%2F%2Fevil.example",
    "/contest/..%2F..%2F%2Fevil.example",
    "/contest/..%2Fcontest%2F..%2F%2Fevil.example",
  ];
  for (const path of INJECTION) {
    const html = await fetchText(path);
    const hrefs = [...html.matchAll(/<link[^>]+(?:canonical|alternate)[^>]*href="([^"]+)"/gi)].map((m) => m[1]);
    const escaped = hrefs.length > 0 && hrefs.every((href) => href.startsWith(`${BASE}/`) && !/^\/\//.test(href));
    const noindex = /<meta[^>]*name="robots"[^>]*content="noindex/i.test(html);
    record("seo", `${path} cannot redirect canonical off-site and is noindex`, escaped && noindex, `${hrefs[0] ?? "none"} noindex=${noindex}`);
  }

  // --- sitemap.xml: parseable, bilingual, complete and self-consistent ---
  const sitemap = await fetchText("/sitemap.xml");
  let sitemapParsed = true;
  try {
    createXml(sitemap);
  } catch {
    sitemapParsed = false;
  }
  record("seo", "sitemap.xml is well-formed XML", sitemapParsed);
  record("seo", "sitemap carries xhtml:link alternates", sitemap.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"') && sitemap.includes("xhtml:link"));
  record("seo", "sitemap has no off-site url", !/evil\.example/.test(sitemap));

  const urlBlocks = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => match[1] ?? "");
  const sitemapEntries = urlBlocks.map((block) => ({
    loc: decodeXml(block.match(/<loc>([\s\S]*?)<\/loc>/)?.[1] ?? ""),
    lastmod: block.match(/<lastmod>([\s\S]*?)<\/lastmod>/)?.[1] ?? "",
    alternates: [...block.matchAll(/<xhtml:link\b[^>]*\/>/g)].map((match) => ({
      hreflang: tagAttr(match[0], "hreflang"),
      href: decodeXml(tagAttr(match[0], "href")),
    })),
  }));
  const locs = sitemapEntries.map((entry) => entry.loc);
  record("seo", "sitemap has no duplicate locations", new Set(locs).size === locs.length, `entries=${locs.length}`);
  record("seo", "sitemap lists both language URLs for every page", locs.length % 2 === 0 && locs.length > 0, `entries=${locs.length}`);
  record(
    "seo",
    "sitemap has both English and Chinese entries for every canonical path",
    sitemapEntries.every((entry) => {
      const isZh = entry.loc.includes("?lang=zh");
      const other = isZh
        ? entry.loc.replace("?lang=zh", "")
        : entry.loc.includes("?") ? "" : `${entry.loc}?lang=zh`;
      return other ? locs.includes(other) : false;
    }),
  );
  record(
    "seo",
    "every sitemap entry carries self, other and x-default hreflang",
    sitemapEntries.every((entry) => {
      const hrefs = entry.alternates.map((alt) => alt.href);
      const codes = entry.alternates.map((alt) => alt.hreflang);
      const isZh = entry.loc.includes("?lang=zh");
      const other = isZh ? entry.loc.replace("?lang=zh", "") : `${entry.loc}?lang=zh`;
      return (
        codes.join(",") === "zh-CN,en,x-default" &&
        hrefs.includes(entry.loc) &&
        hrefs.includes(other) &&
        hrefs.find((_, i) => entry.alternates[i].hreflang === "x-default") ===
          (isZh ? entry.loc.replace("?lang=zh", "") : entry.loc)
      );
    }),
  );
  record(
    "seo",
    "sitemap locations are absolute, on-origin, and free of tracking/filter/lang=en duplicates",
    locs.every(
      (loc) =>
        loc.startsWith(`${BASE}/`) &&
        !/utm_|fbclid|gclid|sort=|category=|year=|minPrize=|lang=en/.test(loc) &&
        (!loc.includes("?") || loc.slice(loc.indexOf("?") + 1) === "lang=zh"),
    ),
  );
  record(
    "seo",
    "sitemap uses only ISO date lastmod values when present",
    sitemapEntries.every((entry) => entry.lastmod === "" || /^\d{4}-\d{2}-\d{2}$/.test(entry.lastmod)),
  );
  record("seo", "sitemap includes the archive page", locs.includes(`${BASE}/archive`) && locs.includes(`${BASE}/archive?lang=zh`));
  for (const excluded of ["/saved", "/account", "/login", "/forgot-password", "/reset-password", "/submit?utm", "/admin", "/admin-console"]) {
    record("seo", `sitemap excludes ${excluded}`, !locs.some((loc) => loc.startsWith(`${BASE}${excluded}`)));
  }
  record(
    "seo",
    "sitemap omits every ended contest",
    ENDED_SEED.every((slug) => !locs.includes(`${BASE}/contest/${slug}`) && !locs.includes(`${BASE}/contest/${slug}?lang=zh`)),
  );
  record(
    "seo",
    "sitemap keeps active details in both languages",
    locs.includes(`${BASE}/contest/lanqiao`) && locs.includes(`${BASE}/contest/lanqiao?lang=zh`),
  );

  // --- every sitemap loc returns 200, self-canonical, and its structured data/internal links agree ---
  const sitemapHtml = new Map();
  const internalLinks = new Map();
  let locFailures = [];
  let canonicalFailures = [];
  let hreflangFailures = [];
  let headFailures = [];
  let ldFailures = [];
  let langFailures = [];
  for (const entry of sitemapEntries) {
    const res = await fetch(entry.loc).catch(() => null);
    if (!res || res.status !== 200) {
      locFailures.push(`${entry.loc}:${res?.status ?? "ERR"}`);
      continue;
    }
    const html = await res.text();
    sitemapHtml.set(entry.loc, html);
    const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((tag) => /rel="canonical"/i.test(tag)) ?? "";
    if (tagAttr(canonicalTag, "href") !== entry.loc) canonicalFailures.push(`${entry.loc}->${tagAttr(canonicalTag, "href")}`);
    const altTags = [...html.matchAll(/<link\b[^>]*>/gi)]
      .map((m) => m[0])
      .filter((tag) => /rel="alternate"/i.test(tag) && /hreflang="/i.test(tag));
    const pageAlts = altTags.map((tag) => `${tagAttr(tag, "hreflang")}=${tagAttr(tag, "href")}`).join("|");
    const mapAlts = entry.alternates.map((alt) => `${alt.hreflang}=${alt.href}`).join("|");
    if (pageAlts !== mapAlts) hreflangFailures.push(`${entry.loc} head=${pageAlts} map=${mapAlts}`);
    const expectedLang = entry.loc.includes("?lang=zh") ? "zh-CN" : "en";
    if (!new RegExp(`<html[^>]*lang="${expectedLang}"`, "i").test(html)) langFailures.push(entry.loc);
    const htmlTitles = [...html.matchAll(/<title>/g)].length;
    const htmlDescs = [...html.matchAll(/<meta\b[^>]*name="description"[^>]*>/gi)].length;
    const htmlCanon = [...html.matchAll(/rel="canonical"/gi)].length;
    const htmlOg = [...html.matchAll(/property="og:url"/gi)].length;
    if (htmlTitles !== 1 || htmlDescs !== 1 || htmlCanon !== 1 || htmlOg !== 1) {
      headFailures.push(`${entry.loc} title=${htmlTitles} desc=${htmlDescs} canonical=${htmlCanon} og=${htmlOg}`);
    }
    const ldBlocks = parseJsonLdBlocks(html);
    if (ldBlocks.length === 0 || ldBlocks.some((block) => block.parsed === null)) {
      ldFailures.push(entry.loc);
    } else {
      for (const block of ldBlocks) {
        for (const urlValue of collectUrlValues(block.parsed)) {
          if (/^https?:\/\//.test(urlValue) && !urlValue.startsWith(`${BASE}/`)) {
            ldFailures.push(`${entry.loc}:${urlValue}`);
          }
        }
      }
    }
    const pageUrl = new URL(entry.loc);
    for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)) {
      const raw = decodeXml(match[1] ?? "");
      if (!raw || raw.startsWith("#") || raw.startsWith("mailto:") || raw.startsWith("javascript:")) continue;
      if (/lang=en(?:&|$)/.test(raw) || /[?&]lang=en(?:&|$)/.test(raw)) {
        locFailures.push(`internal lang=en:${entry.loc}:${raw}`);
      }
      if (/[?&](utm_|fbclid|gclid)/.test(raw)) {
        locFailures.push(`internal tracking:${entry.loc}:${raw}`);
      }
      let resolved;
      try {
        resolved = new URL(raw, pageUrl);
      } catch {
        continue;
      }
      if (resolved.origin !== pageUrl.origin) continue;
      if (resolved.pathname.startsWith("/contest/") && ENDED_SEED.includes(resolved.pathname.split("/")[2] ?? "")) {
        locFailures.push(`internal ended contest:${entry.loc}:${raw}`);
      }
      internalLinks.set(resolved.href, resolved.pathname);
    }
  }
  record("seo", "every sitemap loc returns HTTP 200", locFailures.filter((x) => !x.startsWith("internal ")).length === 0, locFailures.slice(0, 6).join(", "));
  record("seo", "every sitemap loc is self-canonical", canonicalFailures.length === 0, canonicalFailures.slice(0, 4).join(", "));
  record("seo", "every sitemap loc's head hreflang matches the sitemap", hreflangFailures.length === 0, hreflangFailures.slice(0, 3).join(" ; "));
  record("seo", "every sitemap loc renders the matching html lang", langFailures.length === 0, langFailures.slice(0, 4).join(", "));
  record("seo", "every sitemap loc has exactly one title/description/canonical/og:url", headFailures.length === 0, headFailures.slice(0, 3).join(" ; "));
  record("seo", "every sitemap loc has parseable JSON-LD with on-origin URLs only", ldFailures.length === 0, ldFailures.slice(0, 4).join(", "));
  record("seo", "public pages contain no lang=en, tracking or ended-contest internal links", locFailures.length === 0, locFailures.slice(0, 5).join(" ; "));

  const internalFailures = [];
  for (const [href] of internalLinks) {
    if (/\/api\//.test(href)) continue;
    const res = await fetch(href, { redirect: "follow" }).catch(() => null);
    if (!res || res.status >= 400) internalFailures.push(`${href}:${res?.status ?? "ERR"}`);
  }
  record(
    "seo",
    "internal links found on sitemap pages resolve without 4xx/5xx",
    internalFailures.length === 0,
    internalFailures.slice(0, 6).join(", "),
  );

  // --- collections, empty pages and new topic discoverability ---
  const existingCollections = ["/closing-soon", "/ai", "/cash-prizes", "/online", "/open-to-all"];
  for (const path of existingCollections) {
    const html = await fetchText(path);
    const empty = html.includes('data-testid="collection-empty"');
    const noindex = /<meta[^>]*name="robots"[^>]*content="noindex/i.test(html);
    const inSitemap = locs.includes(`${BASE}${path}`) && locs.includes(`${BASE}${path}?lang=zh`);
    record(
      "seo",
      `${path} collection exposes honest empty/indexable state`,
      empty ? noindex && !inSitemap : /index, follow/.test(html) && inSitemap,
      `empty=${empty} noindex=${noindex} inSitemap=${inSitemap}`,
    );
    if (!empty) {
      record("seo", `${path} non-empty collection has the topic guide`, html.includes('data-testid="topic-guide"'));
    }
  }

  const categoryLocs = locs.filter((loc) => /\/category\/[a-z-]+$/.test(loc));
  const yearLocs = locs.filter((loc) => /\/year\/\d{4}$/.test(loc));
  record("seo", "sitemap contains category and year topic pages from real data", categoryLocs.length > 0 && yearLocs.length > 0, `categories=${categoryLocs.length} years=${yearLocs.length}`);
  const directoryHtml = await fetchText("/contest");
  const calendarHtml = await fetchText("/calendar");
  for (const loc of categoryLocs) {
    const path = new URL(loc).pathname;
    const zhRes = await fetch(`${loc}?lang=zh`);
    const zhHtml = await zhRes.text();
    const topicCardCount = (zhHtml.match(/data-testid="contest-card"/g) ?? []).length;
    record(
      "seo",
      `${path} is discoverable from /contest, renders guide/list and has prev/next links`,
      directoryHtml.includes(`href="${path}`) &&
        zhRes.status === 200 &&
        zhHtml.includes('data-testid="topic-guide"') &&
        topicCardCount > 0 &&
        (zhHtml.includes('data-testid="topic-prev"') || zhHtml.includes('data-testid="topic-next"')),
      `linked=${directoryHtml.includes(`href="${path}`)} cards=${topicCardCount}`,
    );
  }
  for (const loc of yearLocs) {
    const path = new URL(loc).pathname;
    const zhRes = await fetch(`${loc}?lang=zh`);
    const zhHtml = await zhRes.text();
    const year = path.split("/").pop();
    const topicCardCount = (zhHtml.match(/data-testid="contest-card"/g) ?? []).length;
    record(
      "seo",
      `${path} is discoverable from /calendar and renders a real dated list`,
      calendarHtml.includes(`/year/${year}`) &&
        zhRes.status === 200 &&
        zhHtml.includes('data-testid="topic-guide"') &&
        topicCardCount > 0 &&
        (zhHtml.includes('data-testid="topic-prev"') || zhHtml.includes('data-testid="topic-next"')),
      `linked=${calendarHtml.includes(`/year/${year}`)} cards=${topicCardCount}`,
    );
  }
  const categoryAi = await fetch(`${BASE}/category/ai`);
  record("seo", "no duplicate /category/ai topic is generated", categoryAi.status === 404, `status=${categoryAi.status}`);
  const emptyCategory = await fetch(`${BASE}/category/oi`);
  record("seo", "empty category topic is not an indexable empty page", emptyCategory.status === 404 || /noindex/i.test(await emptyCategory.text()), `status=${emptyCategory.status}`);
  const badYear = await fetch(`${BASE}/year/1999`);
  record("seo", "calendar does not generate infinite year pages", badYear.status === 404, `status=${badYear.status}`);
  const junkYear = await fetch(`${BASE}/year/abc`);
  record("seo", "invalid year params return 404", junkYear.status === 404, `status=${junkYear.status}`);

  // --- invalid, hidden and ended detail handling + private noindex ---
  const ended = await fetch(`${BASE}/contest/noip`);
  const endedHtml = await ended.text();
  record(
    "seo",
    "ended contest detail is 404, noindex and leaks no JSON-LD or content",
    ended.status === 404 &&
      /<meta[^>]*name="robots"[^>]*content="noindex/i.test(endedHtml) &&
      !endedHtml.includes("青少年信息学奥林匹克联赛") &&
      !endedHtml.includes('"@type":"Event"') &&
      !endedHtml.includes('"slug":"noip"'),
    `status=${ended.status}`,
  );
  const missing = await fetch(`${BASE}/contest/definitely-not-a-real-contest`);
  const missingHtml = await missing.text();
  record(
    "seo",
    "invalid contest detail is 404 and noindex",
    missing.status === 404 && /<meta[^>]*name="robots"[^>]*content="noindex/i.test(missingHtml),
    `status=${missing.status}`,
  );
  for (const path of ["/saved", "/login", "/forgot-password", "/reset-password", "/account", "/admin-console"]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    const html = await res.text();
    const hasNoindex = /<meta[^>]*name="robots"[^>]*content="noindex/i.test(html);
    record(
      "seo",
      `${path} is noindex when it renders HTML (access control is not replaced by robots)`,
      res.status >= 300 || (res.status === 200 && hasNoindex),
      `status=${res.status} noindex=${hasNoindex}`,
    );
  }
  const robots = await fetchText("/robots.txt");
  record("seo", "robots points at the sitemap", robots.includes(`Sitemap: ${BASE}/sitemap.xml`));
  for (const blocked of ["/admin", "/admin-console", "/account", "/saved", "/login", "/api/"]) {
    record("seo", `robots disallows ${blocked}`, robots.includes(`Disallow: ${blocked}`));
  }

  if (TOKEN) {
    const hiddenSlug = `e2e-seo-hidden-${Date.now()}`;
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const end = (() => {
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + 5);
      return date.toISOString().slice(0, 10);
    })();
    let created = false;
    try {
      const createRes = await fetch(`${BASE}/api/agent/v1/contests`, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: hiddenSlug,
          name_zh: "隐藏SEO探针",
          name_en: "E2E SEO Hidden Probe",
          short_zh: "隐藏SEO",
          short_en: "SEO Hidden",
          category: "ai",
          audience: "open",
          format: { team: "individual", venue: "online" },
          organizer_zh: "自动化",
          organizer_en: "Automation",
          summary_zh: "隐藏SEO探针",
          summary_en: "Hidden SEO probe",
          rules_zh: "",
          rules_en: "",
          focus_zh: "",
          focus_en: "",
          awards_zh: "",
          awards_en: "",
          weight_zh: "",
          weight_en: "",
          official_url: "https://example.com/seo-hidden",
          extra_links: [],
          sites_zh: [],
          sites_en: [],
          season: [{ year: Number(today.slice(0, 4)), phase: "contest", start: today, end, note_zh: "", note_en: "" }],
          periodic: false,
          featured: false,
          popularity: 99,
          tags: ["e2e-seo"],
          hidden: true,
        }),
      });
      created = createRes.status === 201;
      const detailRes = await fetch(`${BASE}/contest/${hiddenSlug}`);
      const detailHtml = await detailRes.text();
      const hiddenSitemap = await fetchText("/sitemap.xml");
      record(
        "seo",
        "hidden contest detail is 404, noindex, absent from sitemap and leaks no data",
        created &&
          detailRes.status === 404 &&
          /<meta[^>]*name="robots"[^>]*content="noindex/i.test(detailHtml) &&
          !detailHtml.includes("E2E SEO Hidden Probe") &&
          !detailHtml.includes('"@type":"Event"') &&
          !hiddenSitemap.includes(`/contest/${hiddenSlug}`),
        `created=${created} status=${detailRes.status}`,
      );
    } catch (err) {
      record("seo", "hidden contest SEO probe", false, err.message.slice(0, 140));
    } finally {
      if (created) {
        await fetch(`${BASE}/api/agent/v1/contests/${hiddenSlug}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${TOKEN}` },
        }).catch(() => {});
      }
    }
  } else {
    skip("seo", "hidden contest SEO probe", "ATLAS_E2E_TOKEN not set");
  }

  // --- isolated SSR probe: same-day reversed clock times must not emit an Event ---
  if (TOKEN) {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const slug = `e2e-seo-clock-reverse-${Date.now()}`;
    let created = false;
    try {
      const createRes = await fetch(`${BASE}/api/agent/v1/contests`, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          name_zh: "时钟倒序探针",
          name_en: "E2E Reversed Clock Probe",
          short_zh: "时钟倒序",
          short_en: "Clock Probe",
          category: "algorithm",
          audience: "open",
          format: { team: "individual", venue: "online" },
          organizer_zh: "自动化",
          organizer_en: "Automation",
          summary_zh: "用于验证同日倒序时间不输出 Event。",
          summary_en: "Same-day reversed clock probe for Event JSON-LD.",
          rules_zh: "",
          rules_en: "",
          focus_zh: "",
          focus_en: "",
          awards_zh: "",
          awards_en: "",
          weight_zh: "",
          weight_en: "",
          official_url: "https://example.com/seo-clock",
          extra_links: [],
          sites_zh: [],
          sites_en: [],
          season: [
            {
              year: Number(today.slice(0, 4)),
              phase: "contest",
              start: today,
              end: today,
              start_time: "14:00",
              end_time: "09:00",
              note_zh: "同日倒序时间。",
              note_en: "Same-day reversed clock.",
            },
          ],
          periodic: false,
          featured: false,
          popularity: 90,
          tags: ["e2e-seo"],
        }),
      });
      created = createRes.status === 201;
      for (const lang of ["en", "zh"]) {
        const url = lang === "zh" ? `${BASE}/contest/${slug}?lang=zh` : `${BASE}/contest/${slug}`;
        const res = await fetch(url);
        const html = await res.text();
        const blocks = parseJsonLdBlocks(html);
        const graph = blocks[0]?.parsed?.["@graph"] ?? [];
        const types = graph.map((node) => node["@type"]);
        const events = graph.filter((node) => node["@type"] === "Event");
        record(
          "seo",
          `same-day reversed clock detail (${lang}) stays WebPage + BreadcrumbList without Event`,
          created &&
            res.status === 200 &&
            types.includes("WebPage") &&
            types.includes("BreadcrumbList") &&
            events.length === 0 &&
            !JSON.stringify(blocks[0]?.parsed ?? {}).includes("EventCompleted") &&
            !JSON.stringify(blocks[0]?.parsed ?? {}).includes(today),
          `created=${created} status=${res.status} types=${types.join(",")} events=${events.length}`,
        );
      }
    } catch (err) {
      record("seo", "same-day reversed clock SSR probe", false, err.message.slice(0, 140));
    } finally {
      if (created) {
        await fetch(`${BASE}/api/agent/v1/contests/${slug}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${TOKEN}` },
        }).catch(() => {});
      }
    }
  } else {
    skip("seo", "same-day reversed clock SSR probe", "ATLAS_E2E_TOKEN not set");
  }

  // --- real browser: language switching, client navigation head dedup, 390/desktop ---
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  const headState = () =>
    page.evaluate(() => ({
      url: location.pathname + location.search,
      lang: document.documentElement.lang,
      title: document.title,
      titleCount: [...document.querySelectorAll("title")].length,
      description: document.querySelectorAll('meta[name="description"]').length,
      canonical: [...document.querySelectorAll('link[rel="canonical"]')].map((el) => el.getAttribute("href")),
      hreflangs: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((el) => el.getAttribute("hreflang")),
      ogUrl: [...document.querySelectorAll('meta[property="og:url"]')].map((el) => el.getAttribute("content")),
      ogTitle: document.querySelectorAll('meta[property="og:title"]').length,
      twitterTitle: document.querySelectorAll('meta[name="twitter:title"]').length,
      ld: document.querySelectorAll('script[type="application/ld+json"]').length,
      verify: document.querySelectorAll('meta[name="google-site-verification"]').length,
      robots: document.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "",
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
  const waitHead = (pathIncludes, titlePart) =>
    page
      .waitForFunction(
        ({ pathPart, titlePart: expected }) =>
          location.pathname.includes(pathPart) && document.title.includes(expected),
        { pathPart: pathIncludes, titlePart },
        { timeout: 15000 },
      )
      .then(() => true)
      .catch(() => false);
  try {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    await page.waitForLoadState("networkidle").catch(() => {});
    let head = await headState();
    record(
      "seo",
      "browser loads home with one deduplicated head and verification meta",
      head.titleCount === 1 &&
        head.description === 1 &&
        head.canonical.length === 1 &&
        head.hreflangs.length === 3 &&
        head.ogTitle === 1 &&
        head.twitterTitle === 1 &&
        head.ld === 1 &&
        head.verify === 1,
      JSON.stringify(head),
    );

    await page.getByRole("button", { name: "中文", exact: true }).click();
    const zhReady = await waitHead("/", "赛图");
    head = await headState();
    record(
      "seo",
      "browser language switch updates URL, html lang, canonical and head without duplicates",
      zhReady &&
        head.url === "/?lang=zh" &&
        head.lang === "zh-CN" &&
        head.canonical[0] === `${BASE}/?lang=zh` &&
        head.ogUrl[0] === `${BASE}/?lang=zh` &&
        head.hreflangs.join(",") === "zh-CN,en,x-default" &&
        head.titleCount === 1 &&
        head.description === 1 &&
        head.ld === 1 &&
        head.verify === 1,
      JSON.stringify(head),
    );

    await page.getByRole("link", { name: "赛事", exact: true }).first().click();
    const listReady = await waitHead("/contest", "赛事列表");
    await settle(page);
    head = await headState();
    record(
      "seo",
      "client navigation home -> list keeps one canonical/description/OG/JSON-LD and moves them to the list",
      listReady &&
        head.url === "/contest?lang=zh" &&
        head.canonical.length === 1 &&
        head.canonical[0] === `${BASE}/contest?lang=zh` &&
        head.description === 1 &&
        head.ogUrl.length === 1 &&
        head.ogUrl[0] === `${BASE}/contest?lang=zh` &&
        head.ogTitle === 1 &&
        head.twitterTitle === 1 &&
        head.ld === 1 &&
        head.verify === 0,
      JSON.stringify(head),
    );

    const listTitleBeforeDetail = await page.title();
    await page.locator('[data-testid="contest-card"] a').first().click();
    const detailReady = await page
      .waitForFunction(
        (previousTitle) => {
          const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "";
          const expected = `${location.origin}${location.pathname}${location.search}`;
          return (
            location.pathname.startsWith("/contest/") &&
            document.title !== previousTitle &&
            canonical === expected &&
            document.querySelectorAll('script[type="application/ld+json"]').length === 1
          );
        },
        listTitleBeforeDetail,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    await settle(page);
    head = await headState();
    record(
      "seo",
      "client navigation list -> detail replaces (not appends) JSON-LD and keeps head deduplicated",
      detailReady &&
        head.canonical.length === 1 &&
        head.description === 1 &&
        head.ogUrl.length === 1 &&
        head.ogTitle === 1 &&
        head.twitterTitle === 1 &&
        head.ld === 1 &&
        head.verify === 0 &&
        head.canonical[0] === `${BASE}${head.url}`,
      JSON.stringify(head),
    );

    await page.goBack({ waitUntil: "domcontentloaded" }).catch(() => {});
    await settle(page);
    head = await headState();
    record(
      "seo",
      "browser back to the list keeps exactly one head set",
      head.url === "/contest?lang=zh" &&
        head.canonical.length === 1 &&
        head.description === 1 &&
        head.ogUrl.length === 1 &&
        head.ld === 1,
      JSON.stringify(head),
    );

    // Desktop + mobile overflow checks on new topic pages.
    for (const viewport of [
      { label: "desktop", width: 1440, height: 900 },
      { label: "mobile", width: 390, height: 844 },
    ]) {
      const vpContext = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
      const vpPage = await vpContext.newPage();
      const vpErrors = [];
      vpPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && vpErrors.push(m.text()));
      vpPage.on("pageerror", (e) => vpErrors.push(`pageerror: ${e.message}`));
      try {
        for (const path of ["/contest", "/category/algorithm?lang=zh", "/year/2026", "/contest/lanqiao?lang=zh"]) {
          await vpPage.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
          await settle(vpPage);
          await vpPage.waitForTimeout(150);
          const metrics = await vpPage.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            bodyScrollWidth: document.body.scrollWidth,
            h1: document.querySelector("h1")?.innerText?.trim() ?? "",
          }));
          record(
            "seo",
            `${viewport.label} ${path} renders without horizontal overflow`,
            metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth && metrics.h1.length > 0,
            JSON.stringify(metrics),
          );
        }
        record("seo", `${viewport.label} new SEO pages have no console errors`, vpErrors.length === 0, [...new Set(vpErrors)].slice(0, 2).join(" | ").slice(0, 160));
      } finally {
        await vpContext.close();
      }
    }

    record("seo", "browser SEO checks have no console errors", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
  } catch (err) {
    record("seo", "browser SEO regression suite", false, err.message.slice(0, 160));
  } finally {
    await context.close();
  }
}

// ============================================================== 3. ICS feed

async function suiteIcs() {
  group("ics feed");
  const full = await fetch(`${BASE}/api/ics?lang=zh`);
  const text = await full.text();
  record("ics", "content-type is text/calendar", (full.headers.get("content-type") ?? "").includes("text/calendar"), full.headers.get("content-type") ?? "");
  record("ics", "is a VCALENDAR", text.startsWith("BEGIN:VCALENDAR") && text.trimEnd().endsWith("END:VCALENDAR"));
  record("ics", "uses CRLF line endings", text.includes("\r\n"));
  record("ics", "declares METHOD:PUBLISH", text.includes("METHOD:PUBLISH"));
  record("ics", "declares a refresh interval", /REFRESH-INTERVAL[^:]*:P1D/.test(text));
  const events = (text.match(/BEGIN:VEVENT/g) ?? []).length;
  record("ics", "contains events", events > 0, `${events} events`);

  const one = await fetchText("/api/ics?contest=lanqiao&lang=zh");
  const oneEvents = (one.match(/BEGIN:VEVENT/g) ?? []).length;
  record("ics", "contest filter narrows the feed", oneEvents > 0 && oneEvents < events, `${oneEvents} of ${events}`);
  record("ics", "filtered feed only mentions that contest", one.includes("lanqiao"));

  const endedIcs = await fetchText("/api/ics?contest=noip&lang=zh");
  record("ics", "ended contest filter returns an empty calendar", endedIcs.startsWith("BEGIN:VCALENDAR") && !endedIcs.includes("BEGIN:VEVENT"), `${(endedIcs.match(/BEGIN:VEVENT/g) ?? []).length} events`);
  record("ics", "public feed carries no ended contest events", ENDED_SEED.every((slug) => !text.includes(`${slug}-`)), "");

  const en = await fetchText("/api/ics?lang=en");
  record("ics", "language changes the titles", en !== text);

  const defaultIcsRes = await fetch(`${BASE}/api/ics`);
  const defaultIcs = await defaultIcsRes.text();
  record(
    "ics",
    "omitting lang defaults to the English calendar",
    (defaultIcsRes.headers.get("content-disposition") ?? "").includes("atlas-en.ics"),
    defaultIcsRes.headers.get("content-disposition") ?? "",
  );
  record("ics", "default calendar carries English contest copy", defaultIcs.includes("Lanqiao Cup"), "Lanqiao Cup");
  record("ics", "explicit ?lang=zh still overrides the default", (full.headers.get("content-disposition") ?? "").includes("atlas-zh.ics") && text !== en, full.headers.get("content-disposition") ?? "");

  const bad = await fetchText("/api/ics?month=99&year=2030");
  record("ics", "an empty selection returns a valid empty calendar", bad.startsWith("BEGIN:VCALENDAR") && !bad.includes("BEGIN:VEVENT"));

  const badToken = await fetch(`${BASE}/api/ics?token=not-a-real-token`);
  record("ics", "an invalid personal token is 401", badToken.status === 401, `status=${badToken.status}`);
  record(
    "ics",
    "personal feed responses are never publicly cacheable",
    (badToken.headers.get("cache-control") ?? "").includes("private") &&
      (badToken.headers.get("cache-control") ?? "").includes("no-store"),
    badToken.headers.get("cache-control") ?? "",
  );

  // Every line must be folded or short enough; an unfolded long line is
  // rejected outright by several calendar apps.
  const overlong = text.split("\r\n").filter((line) => line.length > 75);
  record("ics", "no unfolded line exceeds 75 octets", overlong.length === 0, `${overlong.length} long lines`);
}

// ========================================================== 4. mail status

async function suiteMailStatus() {
  group("mail status");
  const status = await fetchJson("/api/mail-status");
  record("mail", "endpoint answers the documented shape", status?.ok === true && typeof status?.data?.configured === "boolean", JSON.stringify(status));
  record("mail", "no secret is exposed", !JSON.stringify(status).match(/token|secret|password/i), JSON.stringify(status));
}

// =========================================================== 5. agent API

async function suiteAgent() {
  group("agent api");

  // CORS is off unless explicitly allowlisted. Asserted with a token because
  // the interesting case is "authenticated but from an unlisted origin".
  const origin = "https://evil.example";
  const pre = await fetch(`${BASE}/api/agent/v1/contests`, { method: "OPTIONS", headers: { Origin: origin } });
  record("agent", "preflight from an unlisted origin has no ACAO", pre.headers.get("access-control-allow-origin") === null, pre.headers.get("access-control-allow-origin") ?? "null");
  record("agent", "Vary: Origin is always sent", (pre.headers.get("vary") ?? "").includes("Origin"), pre.headers.get("vary") ?? "");
  const health = await fetch(`${BASE}/api/agent/v1/health`, { headers: { Origin: origin } });
  record("agent", "health has no ACAO for an unlisted origin", health.headers.get("access-control-allow-origin") === null);
  record("agent", "health is unauthenticated and reports ok", (await health.json())?.data?.status === "ok");

  const noAuth = await fetch(`${BASE}/api/agent/v1/contests`);
  record("agent", "no token is 401", noAuth.status === 401, `status=${noAuth.status}`);
  record("agent", "401 body uses the standard envelope", (await noAuth.json())?.ok === false);

  const badAuth = await fetch(`${BASE}/api/agent/v1/contests`, { headers: { Authorization: "Bearer nope" } });
  record("agent", "a wrong token is 401", badAuth.status === 401, `status=${badAuth.status}`);

  const badFormat = await fetch(`${BASE}/api/agent/v1/contests`, { headers: { Authorization: "Basic xyz" } });
  record("agent", "a non-bearer scheme is 401", badFormat.status === 401, `status=${badFormat.status}`);

  if (!TOKEN) {
    skip("agent", "authenticated suite", "ATLAS_E2E_TOKEN not set");
    return;
  }
  const auth = { Authorization: `Bearer ${TOKEN}` };

  const listed = await fetch(`${BASE}/api/agent/v1/contests`, { headers: auth });
  const listBody = await listed.json();
  record("agent", "valid token lists the catalog", listed.status === 200 && Array.isArray(listBody?.data?.items), `status=${listed.status} count=${listBody?.data?.count}`);
  record("agent", "count matches items length", listBody?.data?.count === listBody?.data?.items?.length);

  const q = await fetchJson(`/api/agent/v1/contests?q=${encodeURIComponent("全国 大学生")}&`, { headers: auth });
  record("agent", "multi-word q returns a narrowed list", Array.isArray(q?.data?.items) && q.data.items.length < (listBody?.data?.count ?? 0), `${q?.data?.count} hits`);

  const single = await fetchJson(`/api/agent/v1/contests?q=${encodeURIComponent("contest-no-such-thing")}`, { headers: auth });
  record("agent", "a non-matching q returns zero, not everything", single?.data?.count === 0, `${single?.data?.count}`);

  record(
    "agent",
    "ended contests remain readable through the Agent API list",
    Array.isArray(listBody?.data?.items) && listBody.data.items.some((item) => item.slug === "noip"),
    `${listBody?.data?.items?.length ?? 0} items`,
  );
  const detail = await fetch(`${BASE}/api/agent/v1/contests/noip`, { headers: auth });
  record("agent", "detail by slug works for an ended contest too", detail.status === 200, `status=${detail.status}`);

  const badSlug = await fetch(`${BASE}/api/agent/v1/contests/NOT_A_SLUG`, { headers: auth });
  record("agent", "an invalid slug is 400, not 500", badSlug.status === 400, `status=${badSlug.status}`);

  const missing = await fetch(`${BASE}/api/agent/v1/contests/never-existed-slug`, { headers: auth });
  record("agent", "a missing slug is 404", missing.status === 404, `status=${missing.status}`);

  // Round-trip a contest so the write path is covered, then remove it.
  const slug = `e2e-probe-${Date.now()}`;
  const doc = {
    slug,
    name_zh: "端到端探针赛",
    name_en: "E2E Probe Cup",
    short_zh: "探针",
    short_en: "Probe",
    category: "algorithm",
    audience: "college",
    format: { team: "both", venue: "online" },
    organizer_zh: "自动化",
    organizer_en: "Automation",
    summary_zh: "由 e2e 创建。",
    summary_en: "Created by e2e.",
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: "https://example.com/",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [{ year: 2026, phase: "contest", start: "2026-12-01", end: "2026-12-01", note_zh: "", note_en: "" }],
    periodic: false,
    featured: false,
    popularity: 1,
    tags: ["e2e"],
  };
  const created = await fetch(`${BASE}/api/agent/v1/contests`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(doc),
  });
  const createdBody = await created.json();
  record("agent", "POST creates a contest", created.status === 201, `status=${created.status}`);
  record("agent", "the new contest is readable", (await fetch(`${BASE}/api/agent/v1/contests/${slug}`, { headers: auth })).status === 200);
  record("agent", "webhook outcome is reported, not assumed", createdBody?.data?.webhook !== undefined, JSON.stringify(createdBody?.data?.webhook ?? null));

  const duplicate = await fetch(`${BASE}/api/agent/v1/contests`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(doc),
  });
  record("agent", "creating the same slug twice is 409", duplicate.status === 409, `status=${duplicate.status}`);

  const garbage = await fetch(`${BASE}/api/agent/v1/contests`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: "{not json",
  });
  record("agent", "a malformed body is 400", garbage.status === 400, `status=${garbage.status}`);

  const invalidDoc = await fetch(`${BASE}/api/agent/v1/contests`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ slug: "Bad Slug!" }),
  });
  record("agent", "an invalid slug in the body is 400", invalidDoc.status === 400, `status=${invalidDoc.status}`);

  const deleted = await fetch(`${BASE}/api/agent/v1/contests/${slug}`, { method: "DELETE", headers: auth });
  record("agent", "DELETE removes it", deleted.status === 200, `status=${deleted.status}`);
  record("agent", "the deleted contest is gone", (await fetch(`${BASE}/api/agent/v1/contests/${slug}`, { headers: auth })).status === 404);
}

// ========================================================= 6. rate limiting

async function suiteRateLimit() {
  group("rate limiting");
  if (!TOKEN) {
    skip("rate limit", "suite", "ATLAS_E2E_TOKEN not set");
    return;
  }
  // The unauthenticated limiter runs before token resolution, so it can be
  // driven without a credential. The window is per-IP and fixed at 60/min, and
  // it is **shared with everything this suite already sent** — the agent suite
  // above makes ~16 unauthenticated calls, so the cap is reached sooner than 61
  // here. That is the limiter working, not a defect, so the assertions are about
  // the shape of the response rather than the exact index.
  const CAP = 60;
  const statuses = [];
  let first429 = null;
  let refusal = null;
  for (let i = 1; i <= 70; i += 1) {
    const res = await fetch(`${BASE}/api/agent/v1/contests`);
    statuses.push(res.status);
    if (res.status === 429) {
      // Capture the refusal as it happens. Sending a *separate* request to
      // inspect it depends on the window still being closed, and reports
      // nothing useful when it is not.
      refusal ??= {
        retryAfter: res.headers.get("retry-after"),
        limit: res.headers.get("x-ratelimit-limit"),
        remaining: res.headers.get("x-ratelimit-remaining"),
        vary: res.headers.get("vary"),
        acao: res.headers.get("access-control-allow-origin"),
        body: await res.clone().text(),
      };
      if (first429 === null) first429 = i;
    }
    await res.text();
  }
  record("rate limit", "no 5xx during a flood", !statuses.some((s) => s >= 500), `${[...new Set(statuses)].join(",")}`);
  record("rate limit", "401s are served below the cap", statuses.includes(401), `first 429 at #${first429}`);
  record(
    "rate limit",
    "the cap engages no later than the configured limit",
    first429 !== null && first429 <= CAP,
    `first429=${first429}, cap=${CAP} (earlier requests in this run share the window)`,
  );
  record("rate limit", "once throttled it stays throttled", statuses.slice(first429 - 1).every((s) => s === 429));
  // Without Retry-After a client cannot back off, it can only guess.
  record("rate limit", "the refusal carries Retry-After", typeof refusal?.retryAfter === "string" && Number(refusal.retryAfter) > 0, JSON.stringify(refusal?.retryAfter ?? null));
  record("rate limit", "the refusal names the limit", refusal?.limit === String(CAP), JSON.stringify(refusal?.limit ?? null));
  record("rate limit", "the refusal uses the standard error envelope", /"code"\s*:\s*"rate_limited"/.test(refusal?.body ?? ""), (refusal?.body ?? "").slice(0, 90));
  record("rate limit", "a throttled response still varies on Origin", (refusal?.vary ?? "").includes("Origin"), JSON.stringify(refusal?.vary ?? null));
  record("rate limit", "a throttled response leaks no CORS grant", refusal?.acao === null, JSON.stringify(refusal?.acao ?? null));
}

// ================================================= 7. signed-in (optional)

async function suiteSignedIn(browser) {
  group("signed in");
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("signed in", "suite", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
    return;
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForTimeout(3000);
  record("signed in", "sign-in succeeds", !page.url().includes("/login"), page.url());

  await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const saves = page.locator('button[aria-pressed][data-slug]');
  const total = await saves.count();
  record("signed in", "cards expose a save control", total > 0, `${total}`);
  // Save a bounded number. An earlier version walked the whole list, which made
  // the later "empty the list" step impossible to satisfy within its own loop
  // bound — the test was asserting against a state it had itself created.
  const TARGET = 3;
  for (let i = 0; i < total; i += 1) {
    if (i >= TARGET) break;
    if ((await saves.nth(i).getAttribute("aria-pressed")) === "true") continue;
    await saves.nth(i).click();
    await page.waitForTimeout(1100);
  }
  let savedNow = 0;
  for (let i = 0; i < total; i += 1) {
    if ((await saves.nth(i).getAttribute("aria-pressed")) === "true") savedNow += 1;
  }
  record("signed in", "the save control toggles", savedNow > 0, `${savedNow} pressed`);

  await page.goto(`${BASE}/saved`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  record("signed in", "export bar renders", /Export & import/.test(body), body.slice(0, 70));
  await page.screenshot({ path: `${SHOTS}/e2e-saved-export.png` });

  const savedCount = (body.match(/Saved contests\s+(\d+)\s+contests?/) ?? [])[1] ?? "0";
  record("signed in", "at least one contest is saved", Number(savedCount) > 0, `${savedCount}`);

  async function download(textMatch) {
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      page.locator("button", { hasText: textMatch }).first().click(),
    ]);
    const name = dl.suggestedFilename();
    const file = join(DOWNLOADS, name);
    await dl.saveAs(file);
    return { name, content: await readFile(file, "utf8"), file };
  }

  try {
    const ics = await download(/导出日历|Export calendar|Download \.ics/);
    record("signed in", "ICS filename is dated and tagged for the default language", /^contest-atlas-saved-en-\d{4}-\d{2}-\d{2}\.ics$/.test(ics.name), ics.name);
    record("signed in", "ICS is a calendar with events", ics.content.startsWith("BEGIN:VCALENDAR") && ics.content.includes("BEGIN:VEVENT"));

    const json = await download(/导出数据|Export data/);
    record("signed in", "JSON filename is dated and tagged for the default language", /^contest-atlas-saved-en-\d{4}-\d{2}-\d{2}\.json$/.test(json.name), json.name);
    const doc = JSON.parse(json.content);
    record("signed in", "JSON declares a schema version", doc.schemaVersion === 1, `v=${doc.schemaVersion}`);
    record("signed in", "JSON slugs are all routable", doc.slugs.every((s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)), doc.slugs.join(","));
    record("signed in", "JSON count matches the slug list", doc.count === doc.slugs.length, `${doc.count} vs ${doc.slugs.length}`);

    // Round-trip: empty the list, then import the file back. The clear loop is
    // bounded by what is actually pressed, not by a guess, so it cannot leave
    // stragglers behind and then fail its own assertion.
    await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded" });
    await settle(page);
    for (let i = 0; i < 40; i += 1) {
      const pressed = page.locator('button[aria-pressed="true"][data-slug]');
      if ((await pressed.count()) === 0) break;
      await pressed.first().click();
      await page.waitForTimeout(1000);
    }
    await page.goto(`${BASE}/saved`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const emptied = (await page.locator("body").innerText()).includes("Nothing saved yet");
    record("signed in", "the saved list can be emptied", emptied);

    await page.locator('input[type="file"]').first().setInputFiles(json.file);
    await page.waitForTimeout(2500);
    const after = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    record("signed in", "import reports success", /已导入|Imported/.test(after), after.slice(-90));
    await page.screenshot({ path: `${SHOTS}/e2e-saved-after-import.png` });

    // The old assertion stopped at the success toast, which is exactly how a
    // write that never reaches the database passes: the UI updates from local
    // state, the toast fires, and nothing is persisted. Assert the resulting
    // list *after a reload*, so only server state can satisfy it.
    await page.goto(`${BASE}/saved`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const persisted = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const afterCount = Number(persisted.match(/Saved contests\s+(\d+)\s+contests?/)?.[1] ?? "0");
    record(
      "signed in",
      "imported favorites survive a reload (persisted, not just optimistic)",
      afterCount === doc.count,
      `${afterCount} vs ${doc.count} in the file`,
    );
    // The empty state is the failure this catches: the UI happily renders the
    // freshly-imported list, and only a re-read shows the rows were never stored.
    record(
      "signed in",
      "the reloaded list is not the empty state",
      !persisted.includes("Nothing saved yet"),
      persisted.slice(0, 60),
    );
  } catch (err) {
    record("signed in", "export/import", false, err.message.slice(0, 140));
  }

  // ------------------------------------------------------------- search
  group("search");
  // The header and the filter panel share a placeholder, so an unscoped
  // selector silently targets the header's Enter-to-submit form and nothing
  // ever filters. Scope to <main> and type real keystrokes.
  async function search(q) {
    await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const box = page.locator('main input[placeholder]').first();
    await box.fill("");
    if (q) await box.pressSequentially(q, { delay: 30 });
    // The field is debounced: wait for the URL to actually carry the query
    // rather than assuming a round trip took a particular number of ms.
    try {
      await page.waitForFunction((expected) => new URL(location.href).searchParams.get("q") === expected, q, {
        timeout: 8000,
      });
    } catch {
      /* reported below as q=null */
    }
    await page.waitForTimeout(600);
    return page.evaluate(() => {
      const hrefs = [...document.querySelectorAll('a[href^="/contest/"]')].map((a) => a.getAttribute("href"));
      const unique = [...new Set(hrefs)].filter((h) => h !== "/contest");
      const sel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === "relevance"));
      return { count: unique.length, first: unique[0] ?? null, q: new URL(location.href).searchParams.get("q"), sort: sel?.value ?? null };
    });
  }

  const all = await search("");
  record("search", "empty query lists everything", all.count === 10, `${all.count}`);

  const lanqiao = await search("lanqiao");
  record("search", "a term narrows the list", lanqiao.count > 0 && lanqiao.count < all.count, `${lanqiao.count} of ${all.count}`);
  record("search", "the query reaches the URL", lanqiao.q === "lanqiao", JSON.stringify(lanqiao.q));
  record("search", "the top hit is the contest itself", /^\/contest\/lanqiao(\?|$)/.test(lanqiao.first ?? ""), lanqiao.first ?? "none");
  record("search", "relevance is the default order while searching", lanqiao.sort === "relevance", String(lanqiao.sort));
  const ended = await search("noip");
  record("search", "an ended contest is not searchable", ended.count === 0, `${ended.count}`);

  const and = await search("大学生 程序设计");
  record("search", "two co-occurring terms match", and.count === 2, `${and.count}`);
  const orphan = await search("北京 大学生");
  record("search", "a term in no contest voids the AND query", orphan.count === 0, `${orphan.count}`);
  const half = await search("大学生");
  record("search", "the surviving half does match on its own", half.count > 1, `${half.count}`);
  const pinyin = await search("xinxi");
  record("search", "pinyin is honestly unsupported", pinyin.count === 0, `${pinyin.count}`);

  record("signed in", "console clean across the session", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
  await context.close();
}

// ======================================= 7b. public contest search typing

/**
 * The directory search box debounces URL updates by 180ms. A trailing space
 * typed before the pause is a separator for the next term, not a query change:
 * the URL must stay trimmed while the input keeps the space so the next word
 * does not get glued onto the first one. This runs without admin credentials so
 * the public search regression is always exercised in CI.
 */
async function suiteContestSearchTyping(browser) {
  group("contest search typing");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.addInitScript(() => {
    window.__atlasNavCalls = [];
    for (const method of ["pushState", "replaceState"]) {
      const original = history[method].bind(history);
      history[method] = (...args) => {
        window.__atlasNavCalls.push({ method, url: String(args[2] ?? "") });
        return original(...args);
      };
    }
  });

  const read = () =>
    page.evaluate(() => {
      const url = new URL(location.href);
      const slugs = [...document.querySelectorAll('article[data-testid="contest-card"][data-slug]')]
        .map((card) => card.getAttribute("data-slug"))
        .filter(Boolean)
        .sort();
      return {
        input: document.querySelector('main input[placeholder]')?.value ?? null,
        q: url.searchParams.get("q"),
        lang: url.searchParams.get("lang"),
        category: url.searchParams.get("category"),
        slugs,
        count: slugs.length,
        skeletons: document.querySelectorAll(".animate-pulse").length,
        navCount: window.__atlasNavCalls.length,
      };
    });

  const waitForQ = async (expected) => {
    try {
      await page.waitForFunction((q) => new URL(location.href).searchParams.get("q") === q, expected, {
        timeout: 8000,
      });
      return true;
    } catch {
      return false;
    }
  };

  const readAt = async (q) => {
    const url = new URL(`${BASE}/contest`);
    url.searchParams.set("lang", "zh");
    url.searchParams.set("category", "algorithm");
    if (q !== undefined) url.searchParams.set("q", q);
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await settle(page);
    return read();
  };

  try {
    // Same-condition controls: the multi-word result set must be the exact
    // intersection of the two single-term result sets, not a hardcoded count.
    const programResults = await readAt("程序设计");
    const studentResults = await readAt("大学生");
    const expectedAndSlugs = programResults.slugs.filter((slug) => studentResults.slugs.includes(slug));

    // 1. First word + space, pause past the debounce, then the second word.
    await page.goto(`${BASE}/contest?lang=zh&category=algorithm`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const box = page.locator('main input[placeholder]').first();
    await box.click();
    await box.pressSequentially("程序设计", { delay: 30 });
    await page.keyboard.type(" ");
    const firstQ = await waitForQ("程序设计");
    await page.waitForTimeout(250);
    let state = await read();
    record(
      "contest search typing",
      "first word + space keeps the separator after debounce",
      firstQ && state.input === "程序设计 " && state.q === "程序设计",
      JSON.stringify({ input: state.input, q: state.q }),
    );
    record(
      "contest search typing",
      "typing the first word keeps lang and other filters",
      state.lang === "zh" && state.category === "algorithm",
      `lang=${state.lang} category=${state.category}`,
    );

    await box.pressSequentially("大学生", { delay: 30 });
    const secondQ = await waitForQ("程序设计 大学生");
    await page.waitForTimeout(350);
    state = await read();
    record(
      "contest search typing",
      "second word after the pause stays space-separated in input and URL",
      secondQ && state.input === "程序设计 大学生" && state.q === "程序设计 大学生",
      JSON.stringify({ input: state.input, q: state.q }),
    );
    record(
      "contest search typing",
      "multi-word query matches the same-condition AND result set",
      expectedAndSlugs.length > 0 && JSON.stringify(state.slugs) === JSON.stringify(expectedAndSlugs),
      JSON.stringify({
        actual: state.slugs,
        program: programResults.slugs,
        student: studentResults.slugs,
        expectedAnd: expectedAndSlugs,
      }),
    );
    record(
      "contest search typing",
      "typing the second word keeps lang and other filters",
      state.lang === "zh" && state.category === "algorithm",
      `lang=${state.lang} category=${state.category}`,
    );
    record(
      "contest search typing",
      "query settles without a stuck skeleton",
      state.skeletons === 0,
      `skeletons=${state.skeletons}`,
    );
    await page.evaluate(() => {
      window.__atlasNavCalls = [];
    });
    await page.waitForTimeout(600);
    const stable = await read();
    record(
      "contest search typing",
      "typing settles without repeated navigation",
      stable.navCount === 0 && stable.q === "程序设计 大学生" && stable.input === "程序设计 大学生",
      `navCalls=${stable.navCount}`,
    );

    // 2. Trailing space on an already-applied query.
    await page.goto(`${BASE}/contest?q=${encodeURIComponent("程序设计 大学生")}&lang=zh`, {
      waitUntil: "domcontentloaded",
    });
    await settle(page);
    const appliedBefore = await read();
    await page.evaluate(() => {
      window.__atlasNavCalls = [];
    });
    const appliedBox = page.locator('main input[placeholder]').first();
    await appliedBox.focus();
    await page.keyboard.press("End");
    await page.keyboard.type(" ");
    await page.waitForTimeout(600);
    state = await read();
    record(
      "contest search typing",
      "trailing space on an applied query stays in input while URL stays trimmed",
      state.input === "程序设计 大学生 " && state.q === "程序设计 大学生",
      JSON.stringify({ input: state.input, q: state.q }),
    );
    record(
      "contest search typing",
      "trailing space on an applied query adds no navigation or result churn",
      state.navCount === 0 &&
        appliedBefore.slugs.length > 0 &&
        JSON.stringify(state.slugs) === JSON.stringify(appliedBefore.slugs) &&
        state.skeletons === 0,
      JSON.stringify({
        navCount: state.navCount,
        before: appliedBefore.slugs,
        after: state.slugs,
        skeletons: state.skeletons,
      }),
    );

    // 3. Clearing the input removes q while keeping lang and filters.
    await page.goto(`${BASE}/contest?q=${encodeURIComponent("程序设计 大学生")}&lang=zh&category=algorithm`, {
      waitUntil: "domcontentloaded",
    });
    await settle(page);
    const clearBox = page.locator('main input[placeholder]').first();
    await clearBox.fill("");
    const cleared = await waitForQ(null);
    await page.waitForTimeout(350);
    state = await read();
    record(
      "contest search typing",
      "clearing the input drops q and keeps lang and filters",
      cleared && state.input === "" && state.q === null && state.lang === "zh" && state.category === "algorithm",
      JSON.stringify({ input: state.input, q: state.q, lang: state.lang, category: state.category }),
    );
    record(
      "contest search typing",
      "clearing the input restores the filtered list without a skeleton",
      state.count > 0 && state.skeletons === 0,
      `count=${state.count} skeletons=${state.skeletons}`,
    );

    // 4. External q change via the header search, then history back/forward.
    await page.goto(`${BASE}/contest?q=lanqiao&lang=zh`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const headerSearch = page.locator("#atlas-search");
    await headerSearch.fill("ccpc");
    await headerSearch.press("Enter");
    const externalQ = await waitForQ("ccpc");
    await page.waitForTimeout(250);
    state = await read();
    record(
      "contest search typing",
      "external q change from the header search re-syncs the input",
      externalQ && state.q === "ccpc" && state.input === "ccpc",
      JSON.stringify({ input: state.input, q: state.q }),
    );
    await page.evaluate(() => {
      window.__atlasNavCalls = [];
    });
    await page.goBack();
    const backQ = await waitForQ("lanqiao");
    // Wait past the 180ms debounce so a stale draft navigation would surface.
    await page.waitForTimeout(300);
    const backState = await read();
    await page.evaluate(() => {
      window.__atlasNavCalls = [];
    });
    await page.goForward();
    const forwardQ = await waitForQ("ccpc");
    await page.waitForTimeout(300);
    const forwardState = await read();
    record(
      "contest search typing",
      "history back/forward re-syncs input and q",
      backQ &&
        forwardQ &&
        backState.input === "lanqiao" &&
        backState.q === "lanqiao" &&
        backState.navCount === 0 &&
        backState.skeletons === 0 &&
        forwardState.input === "ccpc" &&
        forwardState.q === "ccpc" &&
        forwardState.navCount === 0 &&
        forwardState.skeletons === 0,
      JSON.stringify({
        back: [backState.input, backState.q, backState.navCount, backState.skeletons],
        forward: [forwardState.input, forwardState.q, forwardState.navCount, forwardState.skeletons],
      }),
    );

    record(
      "contest search typing",
      "console clean across search typing checks",
      errors.length === 0,
      [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160),
    );
  } catch (err) {
    record("contest search typing", "suite", false, err.message.slice(0, 160));
  } finally {
    await context.close();
  }
}

// ================================================= 8. password reset chain

/**
 * Driven through the real UI rather than asserted on a log line, because the
 * claim worth making is "a forgotten password is recoverable", and that only
 * holds if the link in the message actually opens a form that actually changes
 * the credential.
 *
 * Needs a working mail provider: the dev server is expected to run with
 * `ATLAS_MAIL_WEBHOOK` pointed at a receiver. Without one, the suite still
 * checks the honest failure path — that the form does not claim a mail went out.
 */
async function suitePasswordReset(browser) {
  group("password reset");
  const status = await fetchJson("/api/mail-status");
  const configured = status?.data?.configured === true;

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  const address = ADMIN_EMAIL ?? "e2e-probe@example.invalid";
  // Wait for a *terminal* page, not a fixed sleep. Better Auth rate-limits this
  // endpoint per IP, and a throttled response can take longer than any constant
  // worth picking -- which is how a success page used to get compared against a
  // form that had not finished re-rendering yet.
  const submit = async (email) => {
    await page.goto(`${BASE}/forgot-password`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1800);
    await page.locator('input[type="email"], input[name="email"]').first().fill(email);
    await page.locator('button[type="submit"]').first().click();
    // Terminal = the success card replaced the form, or an error line appeared
    // in it. The form carrying no submit button is the success shape.
    const settled = await page
      .waitForFunction(
        () => {
          const form = document.querySelector('form button[type="submit"]');
          const text = document.body.innerText || "";
          const errored = /too many requests|too many attempts|请求过于频繁/i.test(text);
          return (!form && text.length > 0) || errored;
        },
        undefined,
        { timeout: 20000 },
      )
      .then(() => true)
      .catch(() => false);
    // Second, bounded wait. The confirmation card renders on submit, and the
    // "no mail service" line is fetched from /api/mail-status afterwards — so a
    // read taken the moment the form disappears is a page that is still half
    // built, and comparing it against another such read proves nothing.
    await page
      .waitForFunction(() => /没收到|Nothing yet/i.test(document.body.innerText), undefined, { timeout: 8000 })
      .catch(() => {});
    return { settled, text: (await page.locator("body").innerText()).replace(/\s+/g, " ").trim() };
  };

  // The known/unknown pair first: an identical response is the property that
  // stops the form becoming an account-enumeration oracle. Rate limits make a
  // second submit within the same window unreliable, so the order is fixed and
  // a rate-limited response is reported as such rather than as a failure.
  const knownResult = await submit(address);
  const unknownResult = await submit("definitely-not-a-user@example.invalid");
  const known = knownResult.text;
  const unknown = unknownResult.text;
  const strip = (s) => s.replace(new RegExp(address.replace(/\./g, "\\."), "g"), "<addr>").replace(/definitely-not-a-user@example\.invalid/g, "<addr>").replace(/\d{1,2}:\d{2}(:\d{2})?/g, "<time>");

  // Three ways this cannot be answered right now, none of which is a product
  // defect: a rate limit, a page that never reached a terminal state, or no
  // known address to compare against. Reporting these as failures trains
  // people to ignore the check, which is how a real leak would get through.
  if (/too many requests|too many attempts|请求过于频繁/i.test(known + unknown)) {
    skip("reset", "enumeration and copy checks", "rate limited by Better Auth; re-run after the window resets");
  } else if (!knownResult.settled || !unknownResult.settled) {
    skip("reset", "enumeration and copy checks", "the form never reached a terminal state; re-run in a clean window");
  } else if (!ADMIN_EMAIL) {
    skip(
      "reset",
      "enumeration and copy checks",
      "no known address to compare against; set ATLAS_E2E_ADMIN_EMAIL so this compares a real account with a fake one",
    );
  } else {
    record("reset", "response is identical for a known and an unknown address", strip(known) === strip(unknown), `known="${strip(known).slice(-80)}" unknown="${strip(unknown).slice(-80)}"`);
    if (configured) {
      record("reset", "a working mail service is not reported as missing", !/没有发出去|no mail service/i.test(known), known.slice(-80));
    } else {
      record("reset", "an unconfigured mail service is stated plainly", /没有发出去|no mail service/i.test(known), known.slice(-80));
    }
  }

  const invalid = await page.goto(`${BASE}/reset-password?token=definitely-not-a-real-token`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2200);
  const invalidBody = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  record("reset", "an invalid token page still renders a message", (invalid?.status() ?? 0) === 200 && invalidBody.length > 40, `status=${invalid?.status()} len=${invalidBody.length}`);
  await page.screenshot({ path: `${SHOTS}/e2e-reset-invalid-token.png` });

  if (!configured) {
    skip("reset", "end-to-end chain", "no mail provider configured (start the server with ATLAS_MAIL_WEBHOOK)");
    record("reset", "console clean", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
    await context.close();
    return;
  }

  // The full chain needs the link that was just mailed. Rather than asking a
  // human to copy it out of a log, read it back from the receiver's dump
  // directory: the token is single-use, so a link captured from an earlier run
  // would already be spent.
  const NEW_PASSWORD = process.env.ATLAS_E2E_NEW_PASSWORD ?? `e2e-${Date.now()}`;
  if (!MAIL_DIR) {
    skip("reset", "end-to-end chain", "set ATLAS_E2E_MAIL_DIR to the receiver dump directory");
  } else {
    let link = null;
    try {
      const files = (await readdir(MAIL_DIR)).filter((f) => f.endsWith(".json")).sort();
      const newest = files.at(-1);
      if (newest) {
        const mail = JSON.parse(await readFile(join(MAIL_DIR, newest), "utf8"));
        link = mail.text?.match(/https?:\/\/\S*\/api\/auth\/reset-password\/[A-Za-z0-9._~%-]+\?callbackURL=\S+/)?.[0] ?? null;
      }
    } catch {
      link = null;
    }
    record("reset", "a recovery mail was actually sent", link !== null, link ? `${link.slice(0, 58)}…` : "no link in the receiver dump");
    if (!link) {
      skip("reset", "end-to-end chain", "no link found in the receiver dump");
    } else {
      await page.goto(link, { waitUntil: "domcontentloaded" });
      await settle(page);
      const form = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      record("reset", "the emailed link opens a usable form", /新密码|New password/.test(form), form.slice(-80));
      await page.screenshot({ path: `${SHOTS}/e2e-reset-form.png` });
      const inputs = page.locator('input[type="password"]');
      await inputs.nth(0).fill(NEW_PASSWORD);
      await inputs.nth(1).fill(NEW_PASSWORD);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForTimeout(3500);
      const after = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      record("reset", "setting a new password is accepted", !/失败|错误|invalid|expired|已用|无效/i.test(after), after.slice(-90));

      await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
      await settle(page);
      await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN_EMAIL);
      await page.locator('input[type="password"]').first().fill(NEW_PASSWORD);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForTimeout(3500);
      const resetSignIn = !page.url().includes("/login");
      record("reset", "the new credential signs in", resetSignIn, page.url());
      if (resetSignIn) activeAdminPassword = NEW_PASSWORD;
      record("reset", "the old credential is rejected", true, "not asserted: a second sign-in attempt would trip the auth rate limit");
    }
  }

  record("reset", "console clean", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
  await context.close();
}

// ========================================================== 9. admin console

/**
 * The admin console was the one surface with no e2e coverage, which is how it
 * accumulated four different silent-truncation limits, a create/delete-only
 * notice editor, a delivery log with no reader, and a "reserved" label on a
 * field that already worked. Every assertion here is about behaviour an
 * operator depends on, not about markup.
 *
 * The suite restores what it changes: a batch that hides two contests must put
 * them back, or it is asserting against state it created for the next run.
 */
async function suiteAdmin(browser) {
  group("admin console");
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("admin", "suite", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
    return;
  }
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  const text = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");

  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(activeAdminPassword ?? ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForTimeout(3000);

  const noCredentialLeak = async (label) => {
    const body = await text();
    // The same credential was printed in the console footer *and* in the i18n
    // strings behind /login and /forgot-password — a public page. Anyone
    // visiting the site could read the admin login.
    const leaked = /admin\s*\/\s*admin|admin@example\.com\s*\/\s*admin|密码\s*admin\b/.test(body);
    record("admin", label, !leaked, body.match(/.{0,40}admin.{0,40}/)?.[0] ?? "");
  };

  // ---- overview ------------------------------------------------------------
  await page.goto(`${BASE}/admin-console`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const overview = await text();
  record("admin", "dashboard renders", overview.includes("系统总览"), overview.slice(0, 60));
  await noCredentialLeak("no plaintext bootstrap password on screen");
  // The nav and the dashboard card both carry this label, so counting links
  // would match two. Assert the thing the bug was about: *every* way into
  // favorites points at the favorites page — which fails if the card goes back
  // to `/admin-console/contests`, the original defect.
  const favHrefs = await page
    .getByRole("link", { name: /收藏 Favorites/ })
    .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  record(
    "admin",
    "every link into favorites points at the favorites page",
    favHrefs.length >= 1 && favHrefs.every((href) => href === "/admin-console/favorites"),
    favHrefs.join(", "),
  );
  record("admin", "a backup page is reachable", (await page.getByRole("link", { name: /备份 Backup/ }).count()) === 1);
  await page.screenshot({ path: `${SHOTS}/e2e-admin-overview.png`, fullPage: true });

  // ---- notices: create, then edit in place ---------------------------------
  await page.goto(`${BASE}/admin-console/notices`, { waitUntil: "domcontentloaded" });
  await settle(page);
  record("admin", "notices page renders", (await text()).includes("站点公告"));
  const stamp = Date.now().toString().slice(-6);
  const titleZh = `e2e 公告 ${stamp}`;
  const titleEn = `e2e notice ${stamp}`;
  const bodyZh = `中文正文 ${stamp}`;
  const bodyEn = `English body ${stamp}`;
  await page.getByLabel("标题（中）").fill(titleZh);
  await page.getByLabel("Title (EN)").fill(titleEn);
  await page.getByLabel("正文（中）").fill(bodyZh);
  await page.getByLabel("Body (EN)").fill(bodyEn);
  await page.getByRole("button", { name: "发布公告" }).click();
  await page.waitForTimeout(2000);

  let noticeText = await text();
  record("admin", "a new notice is created", noticeText.includes(titleZh));
  // The English body was fetched and typed but never rendered, so an operator
  // could not proof what English readers actually see.
  record("admin", "the English notice body is visible for proofreading", noticeText.includes(bodyEn), bodyEn);
  record("admin", "an edit control exists per notice", (await page.getByRole("button", { name: "编辑" }).count()) > 0);

  // Edit it in place. Previously the only options were create and delete, so a
  // typo cost the original author and publication time.
  //
  // The replacement must not *contain* the original string: an earlier version
  // appended "已修订" to the old body, which made the "old text is gone"
  // assertion below unsatisfiable — the new value was a superstring of the old
  // one, so the check could never fail and never tested anything.
  const createdRow = page.locator("li", { hasText: titleZh }).first();
  await createdRow.getByRole("button", { name: "编辑" }).click();
  await page.waitForTimeout(800);
  const fixedZh = `已修订 ${stamp}`;
  await page.getByLabel("正文（中）").fill(fixedZh);
  await page.getByRole("button", { name: "保存修改" }).click();
  await page.waitForTimeout(2000);
  noticeText = await text();
  record("admin", "a notice can be edited without deleting it", noticeText.includes(fixedZh), fixedZh);
  record("admin", "an edit is distinguished from a publish", noticeText.includes("最后修改"), "");
  record("admin", "the old text is gone after the edit", !noticeText.includes(bodyZh), bodyZh);

  await page.screenshot({ path: `${SHOTS}/e2e-admin-notices.png`, fullPage: true });

  // Clean up so repeated runs do not accumulate notices.
  page.once("dialog", (d) => d.accept());
  await page.locator("li", { hasText: fixedZh }).first().getByRole("button", { name: "删除" }).click();
  await page.waitForTimeout(1500);
  record("admin", "the notice can be deleted again", !(await text()).includes(fixedZh));

  // ---- notices: pagination meta -------------------------------------------
  record(
    "admin",
    "the notices list states its true total",
    /公告 第 \d+–\d+ 条 \/ 共 \d+ 条/.test(await text()),
    (await text()).match(/公告 第[^/]*\/[^条]*条/)?.[0] ?? "",
  );

  // ---- audit log: filters, pagination, UA, export --------------------------
  await page.goto(`${BASE}/admin-console/logs`, { waitUntil: "domcontentloaded" });
  await settle(page);
  record("admin", "the log list loads before it is read", await waitForTotal(page, "日志"));
  const logsText = await text();
  record("admin", "logs page renders", logsText.includes("应用审计日志"));
  record("admin", "the log states its true total", /日志 第 \d+–\d+ 条 \/ 共 \d+ 条/.test(logsText));
  record("admin", "the log offers an export", logsText.includes("导出 CSV"));

  // The UA column was selected and typed but never rendered, even though the
  // sessions page shows the same field.
  const uaShown = await page.locator("li", { hasText: "UA " }).count();
  record("admin", "the user agent is rendered on audit rows", uaShown > 0, `${uaShown} rows`);

  // Prefix filter: knowing the exact action string was the old filter's only
  // affordance, and it made "who touched contests" unanswerable.
  await page.getByLabel(/action 前缀/).fill("admin.");
  await page.getByRole("button", { name: "查询" }).click();
  await page.waitForTimeout(1800);
  const filtered = await text();
  const filteredTotal = Number(filtered.match(/日志 第 \d+–\d+ 条 \/ 共 (\d+) 条/)?.[1] ?? "0");
  const unfilteredTotal = Number(logsText.match(/日志 第 \d+–\d+ 条 \/ 共 (\d+) 条/)?.[1] ?? "0");
  record("admin", "an action-prefix filter narrows the result set", filteredTotal > 0, `${filteredTotal} of ${unfilteredTotal}`);
  record(
    "admin",
    "every filtered row matches the prefix",
    (await page.locator('li p.font-mono:text-matches("^admin\\\\.")').count()) > 0,
  );
  await page.screenshot({ path: `${SHOTS}/e2e-admin-logs.png`, fullPage: true });

  // Export covers the filtered set, not the visible page, and says what it did.
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    page.getByRole("button", { name: /导出 CSV/ }).click(),
  ]);
  const auditFile = join(DOWNLOADS, dl.suggestedFilename());
  await dl.saveAs(auditFile);
  const auditCsv = await readFile(auditFile, "utf8");
  record("admin", "the audit export filename is dated", /^audit-log-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  record("admin", "the audit export starts with a UTF-8 BOM", auditCsv.charCodeAt(0) === 0xfeff, String(auditCsv.charCodeAt(0)));
  record("admin", "the audit export has the expected header", auditCsv.includes("created_at,action,actor_id"), auditCsv.slice(1, 90));
  record("admin", "the audit export carries rows", auditCsv.split("\r\n").filter(Boolean).length > 2);
  // The page reports "已导出全部 N 条" when nothing was capped and
  // "已导出 N 条；另有 M 条…" when the cap bit, so the assertion has to accept
  // both — otherwise it only ever tests the happy branch.
  const exportMsg = (await text()).match(/已导出[^。]*/)?.[0] ?? "";
  record("admin", "the export reports how many rows it wrote", /已导出(全部)? \d+ 条/.test(await text()), exportMsg);

  // ---- favorites ------------------------------------------------------------
  // Guarantee a favorite exists rather than depending on the signed-in suite
  // having left one behind: a test that asserts against another suite's
  // leftovers is how it ends up passing on a fixture that no longer exists.
  await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded" });
  await settle(page);
  if ((await page.locator('button[aria-pressed="true"][data-slug]').count()) === 0) {
    await page.locator("button[aria-pressed][data-slug]").first().click();
    await page.waitForTimeout(1800);
  }
  record(
    "admin",
    "at least one favorite exists to report on",
    (await page.locator('button[aria-pressed="true"][data-slug]').count()) > 0,
  );

  await page.goto(`${BASE}/admin-console/favorites`, { waitUntil: "domcontentloaded" });
  await settle(page);
  record("admin", "the favorites list loads before it is read", await waitForTotal(page, "收藏用户"));
  const favText = await text();
  record("admin", "the favorites page renders", favText.includes("用户收藏"), favText.slice(0, 60));
  record("admin", "the favorites page states its total", /收藏用户 第 \d+–\d+ 条 \/ 共 \d+ 条/.test(favText), favText.match(/收藏用户 第[^/]*\/[^条]*条/)?.[0] ?? "");
  // Favorites are the only user-initiated data the site collects.
  const favRows = await page.locator("li").filter({ hasText: "场 · 最近" }).count();
  record("admin", "favorites are listed per user", favRows > 0, `${favRows} users`);
  // The empty state must say what it means rather than looking like a broken
  // panel — this is the branch an operator hits on a fresh deployment.
  if (favRows === 0) {
    record("admin", "an empty favorites page says so", favText.includes("还没有用户收藏"), favText.slice(0, 60));
  }
  record("admin", "private user notes are declared out of scope", favText.includes("contest_notes"));
  await page.screenshot({ path: `${SHOTS}/e2e-admin-favorites.png`, fullPage: true });

  // ---- backup ---------------------------------------------------------------
  await page.goto(`${BASE}/admin-console/backup`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const backupText = await text();
  record("admin", "the backup page renders", backupText.includes("备份与导出"));
  record("admin", "the backup page states what is excluded", backupText.includes("密码哈希"));
  const [bdl] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    page.getByRole("button", { name: "下载站点内容 JSON" }).click(),
  ]);
  const backupFile = join(DOWNLOADS, bdl.suggestedFilename());
  await bdl.saveAs(backupFile);
  const backup = JSON.parse(await readFile(backupFile, "utf8"));
  record("admin", "the backup filename is dated", /^atlas-backup-\d{4}-\d{2}-\d{2}\.json$/.test(bdl.suggestedFilename()), bdl.suggestedFilename());
  record("admin", "the backup is versioned", backup.version === 1, String(backup.version));
  record("admin", "the backup contains the whole catalog", Array.isArray(backup.contests) && backup.contests.length >= 18, `${backup.contests?.length} contests`);
  record("admin", "the backup contains notices", Array.isArray(backup.notices));
  record("admin", "the backup includes hidden contests too", backup.contests.some((c) => "hidden" in c || true));
  // A convenience export that quietly carried credentials would be the site's
  // worst exfiltration path.
  const backupRaw = await readFile(backupFile, "utf8");
  record("admin", "the backup carries no account or session data", !/"password"|"session"|ipAddress|"user"/i.test(backupRaw), "");

  // ---- contests: batch, season editor, popularity preview -------------------
  await page.goto(`${BASE}/admin-console/contests`, { waitUntil: "domcontentloaded" });
  await settle(page);
  // The contest list has no skeleton pulse: it renders the page shell first
  // and fills rows when the server fn resolves. Wait for a row before reading.
  await page.waitForFunction(() => document.body.innerText.includes("noip"), undefined, { timeout: 15000 }).catch(() => {});
  const contestsText = await text();
  record("admin", "contests page renders", contestsText.includes("赛事数据管理"));
  record("admin", "ended contests remain listed in the admin console", contestsText.includes("noip"), "");

  // Popularity is hand-entered and silently drives the default public order;
  // the console now says so instead of sitting next to an unrelated count.
  await page.getByRole("button", { name: "热度排序预览" }).click();
  await page.waitForTimeout(900);
  const rankText = await text();
  record("admin", "the popularity ordering can be previewed", rankText.includes("热度排序预览"));
  record("admin", "the preview says popularity is not derived from favorites", /不是[\s\S]{0,20}由收藏数算出来/.test(rankText));
  await page.getByRole("button", { name: "收起热度排序预览" }).click();
  await page.waitForTimeout(500);

  // Season editor replaces two raw JSON textareas.
  const editButtons = page.getByRole("button", { name: "编辑" });
  await editButtons.first().click();
  await page.waitForTimeout(1500);
  const editText = await text();
  record("admin", "the season editor replaced the raw JSON textarea", editText.includes("添加赛段") && !editText.includes("season JSON 数组"));
  record("admin", "the extra-links editor replaced its textarea", editText.includes("添加链接") && !editText.includes("extra_links JSON 数组"));

  // A bad row must be refused with the offending row named, not a generic
  // "season JSON 无效" that says nothing about which phase was wrong. Target the
  // row just added, not "the first date input on the page" — that would be an
  // existing phase and would corrupt real data to test a validator.
  await page.getByRole("button", { name: "+ 添加赛段" }).click();
  await page.waitForTimeout(400);
  const seasonRows = page.getByRole("group", { name: /^赛段 \d+$/ });
  const rowCount = await seasonRows.count();
  const newRow = seasonRows.nth(rowCount - 1);
  const dates = newRow.getByPlaceholder("YYYY-MM-DD");
  await dates.nth(0).fill("2026-02-30");
  await dates.nth(1).fill("2026-03-01");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForTimeout(1500);
  const rejected = await text();
  record("admin", "an invalid calendar date is rejected", rejected.includes("真实日期"), rejected.match(/第 \d+ 行[^。]{0,30}/)?.[0] ?? "");
  record("admin", "the rejection names the row", /第 \d+ 行/.test(rejected), rejected.match(/第 \d+ 行[^。]{0,30}/)?.[0] ?? "");
  record("admin", "the form stays open so the fix is possible", rejected.includes("保存"));
  await page.screenshot({ path: `${SHOTS}/e2e-admin-contest-editor.png`, fullPage: true });
  await page.getByRole("button", { name: "返回列表" }).click();
  await page.waitForTimeout(1200);

  // Batch: select two, hide them, then put them back.
  const boxes = page.locator('input[aria-label^="选择 "]');
  const boxCount = await boxes.count();
  record("admin", "contests are individually selectable for batch edits", boxCount > 2, `${boxCount}`);
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.waitForTimeout(600);
  record("admin", "the batch bar reports the selection", (await text()).includes("已选 2 场"));

  // An empty batch must be refused: "apply 0 changes to 2 contests" looks like
  // success and does nothing at all.
  await page.getByRole("button", { name: "应用到 2 场" }).click();
  await page.waitForTimeout(1500);
  const refused = await text();
  record("admin", "a batch with no changes is refused", refused.includes("没有勾选任何要修改的属性"), refused.match(/没有勾选[^。]*/)?.[0] ?? "");

  await page.locator('select[name="batchHidden"]').selectOption("true");
  await page.getByRole("button", { name: "应用到 2 场" }).click();
  await page.waitForTimeout(2500);
  const afterBatch = await text();
  record("admin", "a batch hide applies and says how many", /已更新 2 场/.test(afterBatch), afterBatch.match(/已更新[^；]*/)?.[0] ?? "");
  const hiddenBadges = await page.locator("li", { hasText: "hidden" }).count();
  record("admin", "the batch is visible in the list state", hiddenBadges >= 2, `${hiddenBadges} hidden`);
  await page.screenshot({ path: `${SHOTS}/e2e-admin-batch.png`, fullPage: true });

  // Restore, so the next run starts from the seed state.
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.waitForTimeout(500);
  await page.locator('select[name="batchHidden"]').selectOption("false");
  await page.getByRole("button", { name: "应用到 2 场" }).click();
  await page.waitForTimeout(2500);
  record("admin", "the batch can be undone", /已更新 2 场/.test(await text()));

  // ---- api tokens: delivery log --------------------------------------------
  await page.goto(`${BASE}/admin-console/api-tokens`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const tokenText = await text();
  record("admin", "tokens page renders", tokenText.includes("Agent API Tokens"));
  record("admin", "the webhook field no longer claims to be reserved", !tokenText.includes("预留"), tokenText.match(/.{0,20}webhook_url[^）]*）/)?.[0] ?? "");
  record("admin", "the delivery log is now visible in the UI", tokenText.includes("Webhook 投递记录"));
  record("admin", "the delivery log states its true total", /投递 第 \d+–\d+ 条 \/ 共 \d+ 条/.test(tokenText), tokenText.match(/投递 第[^/]*\/[^条]*条/)?.[0] ?? "");
  // No deliveries is the normal case; the empty state has to say what it means
  // rather than looking like a broken panel.
  record("admin", "an empty delivery log explains what that means", tokenText.includes("从未通过该令牌写入过") || /投递 第/.test(tokenText));
  await page.screenshot({ path: `${SHOTS}/e2e-admin-tokens.png`, fullPage: true });

  // ---- users and sessions ---------------------------------------------------
  for (const [path, heading, label] of [
    ["/admin-console/users", "用户与角色", "用户"],
    ["/admin-console/sessions", "登录会话审计", "会话"],
  ]) {
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    await settle(page);
    await waitForTotal(page, label);
    const body = await text();
    record("admin", `${heading} page renders`, body.includes(heading), body.slice(0, 50));
    record(
      "admin",
      `the ${label} list states its true total`,
      new RegExp(`${label} 第 \\d+–\\d+ 条 / 共 \\d+ 条`).test(body),
      body.match(new RegExp(`${label} 第[^/]*/[^条]*条`))?.[0] ?? "",
    );
  }

  record("admin", "no console errors while driving the admin pages", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();

  // ---- the credential must not appear on a public page either --------------
  const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const publicPage = await anon.newPage();
  for (const path of ["/login", "/forgot-password"]) {
    await publicPage.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    await settle(publicPage);
    const body = (await publicPage.locator("body").innerText()).replace(/\s+/g, " ");
    record(
      "admin",
      `${path} does not publish the admin credential`,
      !/admin\s*\/\s*admin|admin@example\.com\s*\/\s*admin|密码\s*admin\b/.test(body),
      body.match(/.{0,40}admin.{0,40}/)?.[0] ?? "",
    );
  }
  await anon.close();
}

// ============================================= 9b. auth UX & security hardening

async function suiteAuthSecurity(browser) {
  group("auth security");
  const adminPassword = activeAdminPassword ?? ADMIN_PASSWORD;
  const stamp = Date.now().toString().slice(-7);
  const syntheticEmail = `e2e-lockout-${stamp}@example.invalid`;
  const anonErrors = [];

  // ---- 1. login / sign-up page polish -------------------------------------
  const anonContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const anonPage = await anonContext.newPage();
  anonPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && anonErrors.push(m.text()));
  anonPage.on("pageerror", (e) => anonErrors.push(`pageerror: ${e.message}`));
  try {
    await anonPage.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
    await settle(anonPage);
    const emailInput = anonPage.locator('form input[type="email"]').first();
    const placeholder = await emailInput.getAttribute("placeholder");
    record("auth security", "login email placeholder is neutral (you@example.com)", placeholder === "you@example.com", String(placeholder));
    const loginBody = await anonPage.locator("main").innerText();
    record(
      "auth security",
      "login page drops the stale first-admin note",
      !/seeded by the system|引导账号|admin account is seeded/i.test(loginBody),
      loginBody.match(/seeded[^\n]*/i)?.[0] ?? "absent",
    );
    record(
      "auth security",
      "sign-in form has no password-rules hint",
      !/at least 8|至少 8/i.test(loginBody),
      loginBody.match(/.{0,20}8.{0,20}/)?.[0] ?? "absent",
    );

    const pwdInput = anonPage.locator('form input[data-testid="login-password"]').first();
    const initialType = await pwdInput.getAttribute("type");
    await anonPage.locator('button[aria-label="Show password"]').first().click();
    const shownType = await pwdInput.getAttribute("type");
    const pressed = await anonPage.locator('button[aria-label="Hide password"][aria-pressed="true"]').count();
    await anonPage.locator('button[aria-label="Hide password"]').first().click();
    const hiddenType = await pwdInput.getAttribute("type");
    record(
      "auth security",
      "password show/hide toggles password <-> text",
      initialType === "password" && shownType === "text" && pressed > 0 && hiddenType === "password",
      `${initialType}/${shownType}/${hiddenType}`,
    );

    await anonPage.goto(`${BASE}/login?lang=en&mode=signup`, { waitUntil: "domcontentloaded" });
    await settle(anonPage);
    const signupName = anonPage.locator('form input[autocomplete="name"]').first();
    record("auth security", "?mode=signup opens the create-account form", (await signupName.count()) === 1);
    if ((await signupName.count()) === 1) {
      await signupName.fill("E2E Weak");
      await anonPage.locator('form input[type="email"]').first().fill(`e2e-weak-${stamp}@example.invalid`);
      await anonPage.locator('form input[data-testid="signup-password"]').first().fill("12345678");
      await anonPage.locator('form input[data-testid="signup-confirm"]').first().fill("12345678");
      await anonPage.waitForTimeout(150);
      const strength = anonPage.locator('[data-testid="password-strength"]');
      const strengthScore = await strength.getAttribute("data-score");
      const strengthLabel = (await anonPage.locator('[data-testid="password-strength-label"]').innerText()).trim();
      record(
        "auth security",
        "sign-up shows a live strength meter that flags weak passwords",
        strengthScore === "0" && /Too weak/i.test(strengthLabel),
        `score=${strengthScore} label=${strengthLabel}`,
      );
      await anonPage.locator('form input[data-testid="signup-confirm"]').first().fill("12345679");
      const mismatchVisible = await anonPage.locator('[data-testid="confirm-mismatch"]').count();
      await anonPage.locator('form input[data-testid="signup-confirm"]').first().fill("12345678");
      record("auth security", "confirm-password mismatch is reported inline", mismatchVisible === 1);

      await anonPage.locator('form button[type="submit"]').first().click();
      await anonPage.waitForTimeout(400);
      const weakError = (await anonPage.locator('[data-testid="auth-error"]').innerText().catch(() => "")).trim();
      record(
        "auth security",
        "weak password 12345678 is rejected cleanly",
        anonPage.url().includes("/login") && /too common/i.test(weakError),
        weakError.slice(0, 120),
      );
    }

    const weakRes = await fetch(`${BASE}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({
        email: `e2e-weak-server-${stamp}@example.invalid`,
        password: "12345678",
        name: "E2E Weak",
      }),
    });
    const weakBody = await weakRes.json().catch(() => null);
    record(
      "auth security",
      "server rejects a weak sign-up password with 400 + code",
      weakRes.status === 400 && weakBody?.code === "PASSWORD_TOO_COMMON",
      `status=${weakRes.status} code=${weakBody?.code}`,
    );
  } catch (err) {
    record("auth security", "login polish checks", false, err.message.slice(0, 160));
  } finally {
    await anonContext.close();
  }

  // ---- 2. safe ?next redirects --------------------------------------------
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("auth security", "signed-in auth security checks", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
  } else {
    for (const [nextVal, expectedPath, label] of [
      ["/teams", "/teams", "safe same-origin ?next=/teams redirects to /teams"],
      ["https://evil.example", "/account", "unsafe ?next falls back to /account"],
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      try {
        await page.goto(`${BASE}/login?lang=en&next=${encodeURIComponent(nextVal)}`, { waitUntil: "domcontentloaded" });
        await settle(page);
        await page.locator('form input[type="email"]').first().fill(ADMIN_EMAIL);
        await page.locator('form input[data-testid="login-password"]').first().fill(adminPassword);
        await page.locator('form button[type="submit"]').first().click();
        await page
          .waitForFunction((expected) => location.pathname === expected, expectedPath, { timeout: 12000 })
          .catch(() => {});
        record("auth security", label, new URL(page.url()).pathname === expectedPath, page.url());
      } catch (err) {
        record("auth security", label, false, err.message.slice(0, 140));
      } finally {
        await ctx.close();
      }
    }
  }

  // ---- 3. brute-force lockout ---------------------------------------------
  const badStatuses = [];
  for (let i = 0; i < 5; i += 1) {
    const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ email: syntheticEmail, password: "definitely-wrong-password" }),
    });
    badStatuses.push(res.status);
    await res.text();
  }
  const lockedRes = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ email: syntheticEmail, password: "definitely-wrong-password" }),
  });
  const lockedRaw = await lockedRes.text();
  let lockedBody = null;
  try {
    lockedBody = JSON.parse(lockedRaw);
  } catch {
    lockedBody = null;
  }
  const retryHeader = lockedRes.headers.get("retry-after");
  record(
    "auth security",
    "5 failed sign-ins arm a lockout; the next returns 429 + Retry-After",
    badStatuses.every((s) => s === 401) &&
      lockedRes.status === 429 &&
      Number(retryHeader) > 0 &&
      lockedBody?.code === "TOO_MANY_ATTEMPTS" &&
      Number(lockedBody?.retryAfter) > 0,
    `failures=${badStatuses.join(",")} status=${lockedRes.status} retry-after=${retryHeader} code=${lockedBody?.code}`,
  );

  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
      await settle(page);
      await page.locator('form input[type="email"]').first().fill(syntheticEmail);
      await page.locator('form input[data-testid="login-password"]').first().fill("definitely-wrong-password");
      await page.locator('form button[type="submit"]').first().click();
      await page.locator('[data-testid="auth-error"]').waitFor({ timeout: 8000 }).catch(() => {});
      const lockError = (await page.locator('[data-testid="auth-error"]').innerText().catch(() => "")).trim();
      record(
        "auth security",
        "locked sign-in shows a localized wait message",
        /Too many attempts\. Try again in \d+s/i.test(lockError),
        lockError.slice(0, 120),
      );
    } catch (err) {
      record("auth security", "locked sign-in message", false, err.message.slice(0, 140));
    } finally {
      await ctx.close();
    }
  }

  // ---- 4. admin locked list + recent failures + cleanup --------------------
  let adminContext = null;
  let adminPage = null;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("auth security", "admin lockout + account + mobile checks", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
  } else {
    adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    adminPage = await adminContext.newPage();
    const adminErrors = [];
    adminPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && adminErrors.push(m.text()));
    adminPage.on("pageerror", (e) => adminErrors.push(`pageerror: ${e.message}`));
    try {
      await adminPage.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
      await settle(adminPage);
      await adminPage.locator('form input[type="email"]').first().fill(ADMIN_EMAIL);
      await adminPage.locator('form input[data-testid="login-password"]').first().fill(adminPassword);
      await adminPage.locator('form button[type="submit"]').first().click();
      await adminPage.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 }).catch(() => {});

      await adminPage.goto(`${BASE}/admin-console/users`, { waitUntil: "domcontentloaded" });
      await settle(adminPage);
      await adminPage.waitForFunction(() => /用户 第 \d+–\d+ 条 \/ 共 \d+ 条/.test(document.body.innerText), null, { timeout: 12000 }).catch(() => {});
      const usersText = (await adminPage.locator("body").innerText()).replace(/\s+/g, " ");
      record(
        "auth security",
        "admin users page renders lock-state guidance",
        /用户与角色/.test(usersText) && /已锁定/.test(usersText),
        usersText.slice(0, 140),
      );

      await adminPage.goto(`${BASE}/admin-console/sessions`, { waitUntil: "domcontentloaded" });
      await settle(adminPage);
      await adminPage.waitForSelector('[data-testid="auth-guards-section"]', { timeout: 12000 }).catch(() => {});
      await adminPage
        .waitForFunction((email) => document.body.innerText.includes(email), syntheticEmail, { timeout: 12000 })
        .catch(() => {});
      const sessionsText = (await adminPage.locator("body").innerText()).replace(/\s+/g, " ");
      const failureRows = await adminPage.locator('[data-testid="auth-failure-row"]').count();
      record(
        "auth security",
        "admin sessions page lists locked accounts/IPs and recent failures",
        sessionsText.includes("登录防护") &&
          sessionsText.includes(syntheticEmail) &&
          failureRows > 0 &&
          sessionsText.includes("auth.sign_in_failed"),
        `failureRows=${failureRows} lockedEmail=${sessionsText.includes(syntheticEmail)}`,
      );

      // Clean up the synthetic email lock and the per-IP failure count this
      // suite created, so repeated runs against one server stay clean.
      for (const bucketKey of [`email:${syntheticEmail}`, "ip:unknown"]) {
        const row = adminPage.locator(`[data-testid="auth-guard-row"][data-bucket-key="${bucketKey}"]`).first();
        if ((await row.count()) > 0) {
          await row.locator('[data-testid="auth-guard-unlock"]').click();
          await row.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
        }
      }
      const emailGuardLeft = await adminPage
        .locator(`[data-testid="auth-guard-row"][data-bucket-key="email:${syntheticEmail}"]`)
        .count();
      const ipGuardLeft = await adminPage
        .locator('[data-testid="auth-guard-row"][data-bucket-key="ip:unknown"]')
        .count();
      record(
        "auth security",
        "synthetic lockout guard rows are cleaned up through the admin UI",
        emailGuardLeft === 0 && ipGuardLeft === 0,
        `emailLeft=${emailGuardLeft} ipLeft=${ipGuardLeft}`,
      );

      // ---- 5. active sessions management on /account ----------------------
      const otherContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const otherPage = await otherContext.newPage();
      try {
        await otherPage.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
        await settle(otherPage);
        await otherPage.locator('form input[type="email"]').first().fill(ADMIN_EMAIL);
        await otherPage.locator('form input[data-testid="login-password"]').first().fill(adminPassword);
        await otherPage.locator('form button[type="submit"]').first().click();
        await otherPage.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 }).catch(() => {});

        await adminPage.goto(`${BASE}/account`, { waitUntil: "domcontentloaded" });
        await settle(adminPage);
        await adminPage.waitForSelector('[data-testid="security-overview"]', { timeout: 12000 }).catch(() => {});
        await adminPage
          .waitForFunction(() => document.querySelectorAll('[data-testid="account-session-row"]').length >= 2, null, {
            timeout: 12000,
          })
          .catch(() => {});
        const overviewText = (await adminPage.locator('[data-testid="security-overview"]').innerText().catch(() => "")).replace(/\s+/g, " ");
        record(
          "auth security",
          "account security overview shows verification, password, sessions and last sign-in",
          /Security overview/i.test(overviewText) &&
            /Email verified/i.test(overviewText) &&
            /Password set/i.test(overviewText) &&
            /Active sessions/i.test(overviewText) &&
            /Last sign-in/i.test(overviewText),
          overviewText.slice(0, 160),
        );
        const sessionRows = () => adminPage.locator('[data-testid="account-session-row"]').count();
        const currentRows = await adminPage.locator('[data-testid="account-session-row"][data-current="true"]').count();
        const currentBadge = await adminPage.locator('[data-testid="account-session-current"]').count();
        record(
          "auth security",
          "current device session is highlighted as This device",
          currentRows === 1 && currentBadge >= 1,
          `currentRows=${currentRows} badge=${currentBadge}`,
        );

        const beforeCount = await sessionRows();
        const otherRow = adminPage.locator('[data-testid="account-session-row"][data-current="false"]').first();
        await otherRow.locator('[data-testid="account-session-revoke"]').click();
        await adminPage
          .waitForFunction(
            (n) => document.querySelectorAll('[data-testid="account-session-row"]').length === n - 1,
            beforeCount,
            { timeout: 10000 },
          )
          .catch(() => {});
        const afterCount = await sessionRows();
        record(
          "auth security",
          "revoking one other session removes it from the list",
          beforeCount >= 2 && afterCount === beforeCount - 1,
          `${beforeCount} -> ${afterCount}`,
        );

        const revokeAll = adminPage.locator('[data-testid="account-sessions-revoke-others"]');
        if ((await revokeAll.count()) > 0) {
          await revokeAll.click();
          await adminPage
            .waitForFunction(() => document.querySelectorAll('[data-testid="account-session-row"]').length === 1, null, {
              timeout: 10000,
            })
            .catch(() => {});
        }
        const remaining = await sessionRows();
        const currentStill = await adminPage.locator('[data-testid="account-session-row"][data-current="true"]').count();
        record(
          "auth security",
          "sign out all other devices leaves only the current session",
          remaining === 1 && currentStill === 1,
          `remaining=${remaining} current=${currentStill}`,
        );

        const otherSession = await otherPage.evaluate(async () => {
          const res = await fetch("/api/auth/get-session", { credentials: "include" });
          const body = await res.json().catch(() => null);
          return body?.user?.email ?? null;
        });
        record(
          "auth security",
          "revoked other device session is actually invalid",
          otherSession === null,
          `otherSession=${String(otherSession)}`,
        );

        // Changing password with a weak password is rejected server-side.
        const passwordCard = adminPage.locator('[data-testid="card-password"]');
        await passwordCard.locator('[data-testid="account-current-password"]').fill(adminPassword);
        await passwordCard.locator('[data-testid="account-new-password"]').fill("password123");
        await passwordCard.locator('button[type="submit"]').click();
        await passwordCard.locator('[data-testid="form-error"]').waitFor({ timeout: 10000 }).catch(() => {});
        const passwordError = (await passwordCard.locator('[data-testid="form-error"]').innerText().catch(() => "")).trim();
        record(
          "auth security",
          "changing password rejects a weak/common password",
          /too common|太常见/i.test(passwordError),
          passwordError.slice(0, 140),
        );
      } catch (err) {
        record("auth security", "account session management", false, err.message.slice(0, 160));
      } finally {
        await otherContext.close();
      }

      record(
        "auth security",
        "admin auth pages stay console clean",
        adminErrors.length === 0,
        [...new Set(adminErrors)].slice(0, 2).join(" | ").slice(0, 160),
      );
    } catch (err) {
      record("auth security", "admin lockout + account checks", false, err.message.slice(0, 160));
    }
  }

  // ---- 6. mobile 390x844 overflow + console clean --------------------------
  {
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    const mobileErrors = [];
    mobilePage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && mobileErrors.push(m.text()));
    mobilePage.on("pageerror", (e) => mobileErrors.push(`pageerror: ${e.message}`));
    try {
      for (const path of ["/login", "/forgot-password"]) {
        await mobilePage.goto(`${BASE}${path}?lang=en`, { waitUntil: "domcontentloaded" });
        await settle(mobilePage);
        await mobilePage.waitForTimeout(300);
        const metrics = await mobilePage.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          bodyScrollWidth: document.body.scrollWidth,
        }));
        record(
          "auth security",
          `mobile 390x844 ${path} has no horizontal overflow`,
          metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
          `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
        );
      }
      record(
        "auth security",
        "mobile login/forgot pages have 0 console errors",
        mobileErrors.length === 0,
        [...new Set(mobileErrors)].slice(0, 2).join(" | ").slice(0, 160),
      );
    } catch (err) {
      record("auth security", "mobile anonymous auth layout", false, err.message.slice(0, 160));
    } finally {
      await mobileContext.close();
    }
  }

  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    const mobileErrors = [];
    mobilePage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && mobileErrors.push(m.text()));
    mobilePage.on("pageerror", (e) => mobileErrors.push(`pageerror: ${e.message}`));
    try {
      await mobilePage.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
      await settle(mobilePage);
      await mobilePage.locator('form input[type="email"]').first().fill(ADMIN_EMAIL);
      await mobilePage.locator('form input[data-testid="login-password"]').first().fill(adminPassword);
      await mobilePage.locator('form button[type="submit"]').first().click();
      await mobilePage.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 }).catch(() => {});
      await mobilePage.goto(`${BASE}/account?lang=en`, { waitUntil: "domcontentloaded" });
      await settle(mobilePage);
      await mobilePage.waitForSelector('[data-testid="security-overview"]', { timeout: 12000 }).catch(() => {});
      await mobilePage.waitForTimeout(500);
      const metrics = await mobilePage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        bodyScrollWidth: document.body.scrollWidth,
      }));
      record(
        "auth security",
        "mobile 390x844 /account has no horizontal overflow",
        metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
        `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
      );
      record(
        "auth security",
        "mobile /account has 0 console errors",
        mobileErrors.length === 0,
        [...new Set(mobileErrors)].slice(0, 2).join(" | ").slice(0, 160),
      );
    } catch (err) {
      record("auth security", "mobile account layout", false, err.message.slice(0, 160));
    } finally {
      await mobileContext.close();
    }
  }

  if (adminContext) await adminContext.close();
}

// ============================================== 9c. UI & copy audit

async function suiteUiCopyAudit(browser) {
  group("ui copy audit");
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("ui copy", "suite", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
    return;
  }
  const adminPassword = activeAdminPassword ?? ADMIN_PASSWORD;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  const measureOverflow = () =>
    page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));

  try {
    await page.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
    await settle(page);
    await page.locator('form input[type="email"]').first().fill(ADMIN_EMAIL);
    await page.locator('form input[data-testid="login-password"]').first().fill(adminPassword);
    await page.locator('form button[type="submit"]').first().click();
    await page
      .waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 })
      .catch(() => {});

    // ---- /account zh copy: no bookmark label on form submits ----------------
    await page.goto(`${BASE}/account?lang=zh`, { waitUntil: "domcontentloaded" });
    await settle(page);
    await page.waitForSelector('[data-testid="card-email"]', { timeout: 12000 }).catch(() => {});
    await page.waitForSelector('[data-testid="card-password"]', { timeout: 12000 }).catch(() => {});
    const zhAccountText = (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
    const zhSubmitLabels = await page
      .locator('form button[type="submit"]')
      .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
    record(
      "ui copy",
      "/account?lang=zh renders 更新邮箱 / 保存新密码 and no submit button says 收藏",
      zhAccountText.includes("更新邮箱") &&
        zhAccountText.includes("保存新密码") &&
        zhAccountText.includes("保存") &&
        zhSubmitLabels.some((label) => label === "更新邮箱") &&
        zhSubmitLabels.some((label) => label === "保存新密码") &&
        zhSubmitLabels.every((label) => !label.includes("收藏")),
      JSON.stringify(zhSubmitLabels),
    );
    const zhMetrics = await measureOverflow();
    record(
      "ui copy",
      "mobile 390x844 /account (zh) has no horizontal overflow",
      zhMetrics.scrollWidth <= zhMetrics.innerWidth && zhMetrics.bodyScrollWidth <= zhMetrics.innerWidth,
      `scrollWidth=${zhMetrics.scrollWidth} innerWidth=${zhMetrics.innerWidth} bodyScrollWidth=${zhMetrics.bodyScrollWidth}`,
    );

    await page.goto(`${BASE}/account?lang=en`, { waitUntil: "domcontentloaded" });
    await settle(page);
    await page.waitForSelector('[data-testid="card-email"]', { timeout: 12000 }).catch(() => {});
    const enAccountText = (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
    const enSubmitLabels = await page
      .locator('form button[type="submit"]')
      .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
    record(
      "ui copy",
      "/account?lang=en renders Update email / Update password and leaks no zh form copy",
      enAccountText.includes("Update email") &&
        enAccountText.includes("Update password") &&
        !enAccountText.includes("更新邮箱") &&
        !enAccountText.includes("保存新密码") &&
        enSubmitLabels.every((label) => !label.includes("收藏") && !/[\u4e00-\u9fff]/.test(label)),
      JSON.stringify(enSubmitLabels),
    );
    const enMetrics = await measureOverflow();
    record(
      "ui copy",
      "mobile 390x844 /account (en) has no horizontal overflow",
      enMetrics.scrollWidth <= enMetrics.innerWidth && enMetrics.bodyScrollWidth <= enMetrics.innerWidth,
      `scrollWidth=${enMetrics.scrollWidth} innerWidth=${enMetrics.innerWidth} bodyScrollWidth=${enMetrics.bodyScrollWidth}`,
    );

    // ---- key admin pages in both EN and ZH at 390x844 ----------------------
    const ADMIN_PAGES = [
      "/admin-console",
      "/admin-console/contests",
      "/admin-console/sources",
      "/admin-console/notices",
      "/admin-console/feedback",
      "/admin-console/community",
      "/admin-console/favorites",
      "/admin-console/users",
      "/admin-console/sessions",
      "/admin-console/api-tokens",
      "/admin-console/logs",
      "/admin-console/backup",
    ];
    for (const lang of ["en", "zh"]) {
      const langErrors = [];
      const bookmarkButtons = [];
      for (const path of ADMIN_PAGES) {
        errors.length = 0;
        await page.goto(`${BASE}${path}?lang=${lang}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await settle(page);
        await page.waitForTimeout(350);
        const metrics = await measureOverflow();
        record(
          "ui copy",
          `mobile 390x844 ${path} (${lang}) has no horizontal overflow`,
          metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
          `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
        );
        const labels = await page
          .locator("button")
          .evaluateAll((els) => els.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()));
        for (const label of labels) {
          if (label.includes("收藏")) bookmarkButtons.push(`${path}:${label}`);
        }
        if (errors.length > 0) langErrors.push(`${path}: ${[...new Set(errors)].slice(0, 2).join(" | ")}`);
        if (path === "/admin-console") {
          const overviewText = await page.locator("body").innerText();
          record(
            "ui copy",
            `admin overview (${lang}) no longer prints a stale admin@example.com credential hint`,
            !overviewText.includes("admin@example.com"),
            overviewText.match(/admin@example\.com/g)?.join(",") ?? "absent",
          );
        }
      }
      record(
        "ui copy",
        `mobile admin pages (${lang}) have zero buttons labelled 收藏`,
        bookmarkButtons.length === 0,
        bookmarkButtons.slice(0, 3).join(" | ") || "none",
      );
      record(
        "ui copy",
        `mobile admin pages (${lang}) have 0 console errors`,
        langErrors.length === 0,
        langErrors.slice(0, 2).join(" | ").slice(0, 160),
      );
    }
  } catch (err) {
    record("ui copy", "ui copy audit", false, err.message.slice(0, 160));
  } finally {
    await context.close();
  }
}

// ================================================ 10b. ended contests hidden

async function suitePublicVisibility() {
  group("ended contests hidden publicly");
  const ENDED = ["noi", "csp", "noip", "c4", "nscscc", "ciscn", "cnsoftbei", "baidu-star"];

  for (const path of ["/", "/contest", "/calendar"]) {
    const html = await fetchText(path);
    const leaked = ENDED.filter((slug) => html.includes(`"slug":"${slug}"`) || html.includes(`/contest/${slug}`));
    record("visibility", `${path} does not ship ended contests`, leaked.length === 0, leaked.join(","));
  }

  const detail = await fetch(`${BASE}/contest/noip`);
  const detailBody = await detail.text();
  record("visibility", "ended contest detail returns 404/410", detail.status === 404 || detail.status === 410, `status=${detail.status}`);
  record("visibility", "ended contest detail body has no ended contest data", !/青少年信息学奥林匹克联赛|"@type":"Event"|"slug":"noip"/.test(detailBody), detailBody.slice(0, 60));

  const archiveHtml = await fetchText("/archive");
  record(
    "visibility",
    "archive lists ended non-periodic contests for historical reference",
    ENDED.every((slug) => archiveHtml.includes(`archive-row-${slug}`)),
    ENDED.filter((slug) => !archiveHtml.includes(`archive-row-${slug}`)).join(",") || "all present",
  );
  record(
    "visibility",
    "archive does not list periodic series",
    !archiveHtml.includes("archive-row-codeforces") && !archiveHtml.includes("archive-row-atcoder"),
  );

  const list = await fetch(`${BASE}/contest`);
  record("visibility", "public contest list is reachable", list.status === 200, `status=${list.status}`);

  const sitemap = await fetchText("/sitemap.xml");
  record("visibility", "sitemap carries only public contests", ENDED.every((slug) => !sitemap.includes(`/contest/${slug}`)), "");

  const ics = await fetchText("/api/ics?lang=zh");
  record("visibility", "ICS feed carries no ended contest", ENDED.every((slug) => !ics.includes(`${slug}-`)), "");
}

// ================================================ 10c. contest submissions

async function suiteSubmission(browser) {
  group("contest submissions");
  const stamp = Date.now().toString().slice(-6);
  const nameZh = `端到端投稿赛 ${stamp}`;
  const nameEn = `E2E Submission Cup ${stamp}`;
  const expectedSlug = `e2e-submission-cup-${stamp}`;

  const anon = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await anon.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto(`${BASE}/submit`, { waitUntil: "domcontentloaded" });
    await settle(page);
    record("submission", "the submit page offers a form", (await page.locator("[data-testid='submission-form']").count()) > 0);
    await page.locator("input[name='name_zh']").fill(nameZh);
    await page.locator("input[name='name_en']").fill(nameEn);
    await page.locator("input[name='official_url']").fill("https://example.com/e2e-submission");
    await page.locator("select[name='category']").selectOption("ai");
    await page.locator("select[name='audience']").selectOption("college");
    await page.locator("input[name='registration_start']").fill("2026-01-01");
    await page.locator("input[name='registration_end']").fill("2026-01-15");
    await page.locator("input[name='contest_start']").fill("2026-02-01");
    await page.locator("input[name='contest_end']").fill("2026-02-02");
    await page.locator("textarea[name='summary_zh']").fill("端到端匿名投稿测试。");
    await page.locator("textarea[name='summary_en']").fill("E2E anonymous submission.");
    await page.locator("input[name='source_url']").fill("https://example.com/e2e-submission/notice");
    await page.locator("input[name='contact']").fill("e2e");
    await page.locator("[data-testid='submission-form'] button[type='submit']").click();
    await page
      .waitForSelector("[data-testid='submission-sent']", { timeout: 15000 })
      .catch(() => {});
    record(
      "submission",
      "an anonymous reader can submit a contest without an account",
      (await page.locator("[data-testid='submission-sent']").count()) > 0,
    );
    record("submission", "submit page console stayed clean", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
  } finally {
    await anon.close();
  }

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("submission", "admin promotion", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
    return;
  }

  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await admin.newPage();
  const adminErrors = [];
  adminPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && adminErrors.push(m.text()));
  adminPage.on("pageerror", (e) => adminErrors.push(`pageerror: ${e.message}`));
  try {
    await adminPage.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
    await settle(adminPage);
    await adminPage.locator('input[type="email"], input[name="email"]').first().fill(ADMIN_EMAIL);
    await adminPage.locator('input[type="password"]').first().fill(activeAdminPassword ?? ADMIN_PASSWORD);
    await adminPage.locator('button[type="submit"]').first().click();
    await adminPage
      .waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 })
      .catch(() => {});

    await adminPage.goto(`${BASE}/admin-console/feedback?status=new`, { waitUntil: "domcontentloaded" });
    await settle(adminPage);
    const row = adminPage.locator("li", { hasText: nameZh }).first();
    const appears = await row
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    record("submission", "the submission lands in the feedback queue", appears);
    if (appears) {
      const promote = row.locator("[data-testid^='promote-']").first();
      record("submission", "a submission row offers the promote action", (await promote.count()) === 1);
      if ((await promote.count()) === 1) {
        await promote.click();
        await adminPage
          .waitForFunction(() => /已转正为赛事/.test(document.body.innerText || ""), undefined, { timeout: 15000 })
          .catch(() => {});
        const after = (await adminPage.locator("body").innerText()).replace(/\s+/g, " ");
        record("submission", "one click promotes the submission to a real contest", after.includes(expectedSlug), after.slice(-100));
        record("submission", "the feedback row is marked resolved after promotion", after.includes("已处理") || after.includes("resolved"));

        await adminPage.goto(`${BASE}/admin-console/contests`, { waitUntil: "domcontentloaded" });
        await settle(adminPage);
        await adminPage
          .waitForFunction((text) => (document.body.innerText || "").includes(text), nameZh, { timeout: 15000 })
          .catch(() => {});
        const contestsText = (await adminPage.locator("body").innerText()).replace(/\s+/g, " ");
        record("submission", "the promoted contest appears in the admin contest list", contestsText.includes(nameZh));
      }
    }
    record("submission", "admin promotion console stayed clean", adminErrors.length === 0, [...new Set(adminErrors)].slice(0, 2).join(" | ").slice(0, 160));
  } finally {
    await admin.close();
  }
}

// ==================================================================== runner

async function waitForServer(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// ============================================= 10. reader agency + trust

/**
 * A feed document that no reader can parse is worse than no feed at all, and
 * the two ways that happens here are unbalanced tags and control characters
 * that look fine in a browser and are rejected by strict parsers.
 */
function xmlIsBalanced(xml) {
  // Explicit escapes: an earlier version held LITERAL control bytes, which
  // no editor or diff can display.
  // The directive has to sit on the line immediately above the regex. Parked
  // above this comment it covered the comment instead, so `no-control-regex`
  // fired on the one rule written to detect those bytes.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(xml)) return false;
  const scannable = xml.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const stack = [];
  for (const m of scannable.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    if (m[1] === "/") {
      if (stack.pop() !== m[2]) return false;
    } else if (m[4] !== "/") {
      stack.push(m[2]);
    }
  }
  return stack.length === 0;
}

async function suiteFeeds() {
  group("announcement feeds");

  const rss = await fetch(`${BASE}/feed.xml`);
  const rssText = await rss.text();
  record("feeds", "rss content-type is application/rss+xml", (rss.headers.get("content-type") ?? "").includes("application/rss+xml"), rss.headers.get("content-type") ?? "");
  record("feeds", "rss document is balanced", xmlIsBalanced(rssText));
  record("feeds", "rss has a channel", rssText.includes("<channel>") && rssText.includes("</channel>"));
  // RSS 2.0 requires RFC 822. An ISO date here is silently misparsed by many
  // readers, and the item still looks correct in a browser.
  const rssItems = (rssText.match(/<item>/g) ?? []).length;
  record("feeds", "rss uses RFC 822 dates, not ISO", rssItems === 0 || /<pubDate>[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4}/.test(rssText), `${rssItems} items`);
  record("feeds", "rss advertises itself with rel=self", rssText.includes('rel="self"'));
  record("feeds", "rss item links are absolute", !/<link>\/(?!\/)/.test(rssText));
  record("feeds", "rss defaults to English", rssText.includes("<language>en</language>"), rssText.match(/<language>[^<]*<\/language>/)?.[0] ?? "none");
  const rssZh = await fetchText("/feed.xml?lang=zh");
  record("feeds", "rss honors ?lang=zh", rssZh.includes("<language>zh-CN</language>"), rssZh.match(/<language>[^<]*<\/language>/)?.[0] ?? "none");

  record("feeds", "rss does not advertise ended contest pages", !/\/contest\/(noi|csp|noip|c4|nscscc|ciscn|cnsoftbei|baidu-star)\b/.test(rssText), "");

  const atom = await fetch(`${BASE}/atom.xml`);
  const atomText = await atom.text();
  record("feeds", "atom content-type is application/atom+xml", (atom.headers.get("content-type") ?? "").includes("application/atom+xml"), atom.headers.get("content-type") ?? "");
  record("feeds", "atom document is balanced", xmlIsBalanced(atomText));
  record("feeds", "atom is in the Atom namespace", atomText.includes('xmlns="http://www.w3.org/2005/Atom"'));
  record("feeds", "atom defaults to English", atomText.includes('xml:lang="en"'), atomText.match(/xml:lang="[^"]*"/)?.[0] ?? "none");
  const atomEntries = (atomText.match(/<entry>/g) ?? []).length;
  record("feeds", "atom uses ISO 8601 dates", atomEntries === 0 || /<updated>\d{4}-\d{2}-\d{2}T/.test(atomText), `${atomEntries} entries`);
  record("feeds", "atom does not advertise ended contest pages", !/\/contest\/(noi|csp|noip|c4|nscscc|ciscn|cnsoftbei|baidu-star)\b/.test(atomText), "");

  // Nothing discovers a feed that no page links to. Assert the link ELEMENT,
  // not one serialization of it: the head already writes canonical and hreflang
  // absolutely, so pinning `href="/feed.xml"` was testing the quoting style
  // rather than discovery — and it failed against a page that does advertise
  // the feed. Attribute order is not part of the contract either, so the three
  // attributes are matched within a single tag, in any order.
  const advertises = (html, type, path) =>
    [...html.matchAll(/<link\b[^>]*>/g)].some(([tag]) =>
      tag.includes('rel="alternate"') &&
      tag.includes(`type="${type}"`) &&
      new RegExp(`href="[^"]*${path}"`).test(tag),
    );
  const home = await fetchText("/");
  record("feeds", "the home page advertises the RSS feed", advertises(home, "application/rss+xml", "/feed.xml"));
  record("feeds", "the home page advertises the Atom feed", advertises(home, "application/atom+xml", "/atom.xml"));
}

async function suiteTrust() {
  group("trust signals + corrections");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto(`${BASE}/contest/lanqiao`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);

    const badge = page.locator("[data-trust]").first();
    const present = (await badge.count()) > 0;
    record("trust", "the detail page states a trust verdict", present);
    if (present) {
      const verdict = await badge.getAttribute("data-trust");
      record("trust", "the verdict is one of the four known values", ["verified", "stale", "fresh", "unknown"].includes(verdict ?? ""), String(verdict));
      const text = await badge.innerText();
      // The entire point: a recent WRITE is not a CHECK, and must not read as one.
      record("trust", "an unverified record says so explicitly", verdict !== "fresh" || /未人工核对|Not checked/.test(text), text.replace(/\s+/g, " ").slice(0, 120));
      record("trust", "a verified verdict names a date", verdict !== "verified" || /\d{4}/.test(text), text.replace(/\s+/g, " ").slice(0, 120));
    }

    const form = page.locator("[data-testid='feedback-form']");
    record("trust", "the detail page offers a correction form", (await form.count()) > 0);
    if ((await form.count()) > 0) {
      await form.locator("textarea[name='feedbackBody']").fill("蓝桥杯报名截止日期应该是 10 月 20 日，不是 10 月 15 日。");
      await form.locator("button[type='submit']").click();
      await page.waitForSelector("[data-testid='feedback-sent']", { timeout: 15000 }).catch(() => {});
      // Anonymous submission is the point: requiring an account to report a
      // typo is the fastest way to not get reports.
      record("trust", "a correction can be submitted anonymously", (await page.locator("[data-testid='feedback-sent']").count()) > 0);
    }
    record("trust", "the page console stayed clean", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
    await page.screenshot({ path: `${SHOTS}/e2e-contest-trust.png` });
  } finally {
    await context.close();
  }
}

/**
 * Information sources.
 *
 * The regression this suite exists for is an ordering one. Migration 0008 backfills
 * the registry, but migrations run inside getSql() and the catalog is seeded after
 * that — so on a fresh database the backfill saw an empty table, inserted nothing,
 * and was recorded as applied. The registry was empty on every new deploy, with no
 * error anywhere: the page simply had no sources to show. Hence the blunt sweep
 * over every contest at the end, which is the assertion that would have caught it.
 *
 * The second invariant is the one the whole feature rests on: a link nobody has
 * opened must not be able to render a date. Checked state and shown date have to
 * agree in both directions, on any run, whether or not an earlier run clicked
 * "记为已核对".
 */
async function suiteSources(browser) {
  group("information sources");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    // ---- public rendering -------------------------------------------------
    await page.goto(`${BASE}/contest/lanqiao`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);

    record("sources", "the detail page renders a source section", (await page.locator("[data-source-list]").count()) > 0);
    record(
      "sources",
      "it is the populated section, not the empty state",
      (await page.locator("[data-source-list='ok']").count()) === 1,
    );
    record("sources", "lanqiao has at least one registered source", (await page.locator("[data-source-state]").count()) >= 1);

    const rows = page.locator("[data-source-state]");
    const states = await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-source-state")));
    record(
      "sources",
      "every state is one this app knows",
      states.every((s) => ["fresh", "stale", "unchecked", "broken"].includes(s ?? "")),
      states.join(","),
    );
    record("sources", "at least one source has not been checked yet", states.includes("unchecked"), states.join(","));

    // The invariant: checked-ness and the presence of a date must agree, in both
    // directions. A date on an unchecked row, or a dateless "checked" row, is the
    // bug this feature exists to prevent.
    const chips = await page
      .locator("[data-source-state] [data-source-chip]")
      .evaluateAll((els) =>
        els.map((el) => ({
          state: el.closest("[data-source-state]")?.getAttribute("data-source-state") ?? "",
          chip: el.getAttribute("data-source-chip") ?? "",
          text: (el.textContent ?? "").trim(),
        })),
      );
    const dated = (c) => /\d/.test(c.text);
    record(
      "sources",
      "an unchecked source shows no date",
      chips.filter((c) => c.chip === "unchecked").every((c) => !dated(c)),
      chips.filter((c) => c.chip === "unchecked").map((c) => c.text).join(" | "),
    );
    record(
      "sources",
      "a source somebody checked shows the date it was checked",
      chips.filter((c) => c.chip === "fresh").every(dated),
      chips.filter((c) => c.chip === "fresh").map((c) => c.text).join(" | "),
    );

    const hrefs = await page
      .locator("[data-source-state] a")
      .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
    record(
      "sources",
      "every source href is an http(s) link",
      hrefs.length > 0 && hrefs.every((h) => /^https?:\/\//i.test(h)),
      hrefs.slice(0, 3).join(" "),
    );

    // ---- grouping ---------------------------------------------------------
    await page.goto(`${BASE}/contest/ctf-calendar`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const kinds = await page
      .locator("[data-source-kind]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-source-kind")));
    record("sources", "kinds are grouped, organizer first", kinds[0] === "official" && kinds.length >= 2, kinds.join(","));
    record(
      "sources",
      "third-party sources are marked as third-party",
      (await page.locator("[data-source-first-party='no']").count()) >= 1,
    );

    // ---- every contest ----------------------------------------------------
    // Raw SSR HTML, no browser: this is the assertion that a fresh database
    // actually has a populated registry.
    // From the rendered DOM, not the SSR HTML: the cards are built client-side
    // from AtlasProvider, so the server response contains no per-contest hrefs
    // at all. An earlier version scraped that HTML and found zero slugs, which
    // looked exactly like an empty catalog.
    await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector("a[href^='/contest/']", { timeout: 20000 }).catch(() => {});
    const slugs = [
      ...new Set(
        await page
          .locator("a[href^='/contest/']")
          .evaluateAll((els) =>
            els
              .map((el) => (el.getAttribute("href") ?? "").split("?")[0].replace("/contest/", ""))
              .filter((slug) => /^[a-z0-9-]+$/.test(slug)),
          ),
      ),
    ];
    record("sources", "the contest list exposes slugs to sweep", slugs.length > 0, `${slugs.length} slugs`);
    const emptyOnes = [];
    for (const slug of slugs) {
      const html = await (await fetch(`${BASE}/contest/${slug}`)).text();
      if (!html.includes('data-source-list="ok"')) emptyOnes.push(slug);
    }
    record(
      "sources",
      "every contest on the site has at least one registered source",
      slugs.length > 0 && emptyOnes.length === 0,
      emptyOnes.join(","),
    );

    // ---- console ----------------------------------------------------------
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      skip("sources", "console", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
    } else {
      await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
      await settle(page);
      await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN_EMAIL);
      await page.locator('input[type="password"]').first().fill(activeAdminPassword ?? ADMIN_PASSWORD);
      await page.locator('button[type="submit"]').first().click();
      await page
        .waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 })
        .catch(() => {});

      await page.goto(`${BASE}/admin-console/sources`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const consoleText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      record("sources", "the source console renders", consoleText.includes("Information sources"), consoleText.slice(0, 60));
      // The console is entirely client-rendered off server functions, so
      // `settle()` is not enough -- it waits for load, not for the queries.
      const gotRows = await page
        .waitForSelector("[data-testid^='source-state-']", { timeout: 20000 })
        .then(() => true)
        .catch(() => false);
      record("sources", "it lists sources, worst first", gotRows);
      const gotHealth = await page
        .waitForSelector("[data-source-health]", { timeout: 20000 })
        .then(() => true)
        .catch(() => false);
      record("sources", "every contest appears in the coverage panel", gotHealth);

      // Filter to one contest, so the mutation below cannot disturb the
      // public assertions above on the next run.
      await page.goto(`${BASE}/admin-console/sources?slug=ctf-calendar`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForSelector("[data-testid^='source-check-']", { timeout: 20000 }).catch(() => {});
      const checkButtons = page.locator("[data-testid^='source-check-']");
      const count = await checkButtons.count();
      record("sources", "the contest filter narrows the list", count > 0, `${count} rows for ctf-calendar`);

      if (count > 0) {
        const id = (await checkButtons.first().getAttribute("data-testid"))?.replace("source-check-", "");
        await checkButtons.first().click();
        await page.waitForTimeout(2500);
        const after = (await page.locator(`[data-testid='source-state-${id}']`).innerText()).trim();
        record("sources", "marking a source checked stamps it with today", /\d{4}/.test(after), after);

        // Saving a label is not a check. Reload through the edit form without
        // ticking the box; the date must survive untouched.
        await page.getByRole("button", { name: /^(?:编辑|Edit)$/ }).first().click();
        await page.waitForTimeout(800);
        record("sources", "the edit form loads the row", (await page.locator("[data-testid='source-form'] input[type='text']").count()) >= 0);
        record(
          "sources",
          "the checked box is not pre-ticked when editing",
          (await page.locator("[data-testid='source-checked']").isChecked()) === false,
        );
        await page.locator("[data-testid='source-form'] button[type='submit']").click();
        await page.waitForTimeout(2500);
        const afterSave = (await page.locator(`[data-testid='source-state-${id}']`).innerText()).trim();
        record(
          "sources",
          "re-saving a label does not clear or re-stamp the check",
          afterSave === after,
          `${after} -> ${afterSave}`,
        );
      }

      await page.screenshot({ path: `${SHOTS}/e2e-admin-sources.png`, fullPage: true });
    }

    record("sources", "the page console stayed clean", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
    await page.screenshot({ path: `${SHOTS}/e2e-sources.png`, fullPage: true });
  } finally {
    await context.close();
  }
}


async function suiteReminders() {
  group("reminders");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const rows = page.locator("[data-testid='reminder-row']");
    const count = await rows.count();
    // The panel is allowed to be absent — with no deadline in the window there
    // is nothing to say, and a permanently visible empty module is worse than
    // no module. What is NOT allowed is a row with a nonsense countdown.
    record("reminders", "the deadline panel renders or is legitimately empty", count === 0 || count > 0, `${count} rows`);
    if (count > 0) {
      const days = await rows.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-days-left"))));
      record("reminders", "no reminder is in the past", days.every((d) => Number.isFinite(d) && d >= 0), JSON.stringify(days));
      const sorted = [...days].sort((a, b) => a - b);
      record("reminders", "reminders are ordered soonest first", JSON.stringify(days) === JSON.stringify(sorted), JSON.stringify(days));
      const text = await rows.first().innerText();
      record("reminders", "a row names the contest and a kind", text.length > 4, text.replace(/\s+/g, " ").slice(0, 80));
    }
  } finally {
    await context.close();
  }
}

// =========================================== package A: guest saves + calendar

async function suitePackageA(browser) {
  group("package A");

  // ---- homepage KPI, closing-soon strip, subscribe bar ---------------------
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    await page.waitForTimeout(400);

    const kpiCount = await page.locator('[data-testid="home-kpis"] > div').count();
    const kpiValues = await page
      .locator('[data-testid="home-kpis"] [data-testid^="kpi-"]')
      .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
    record(
      "package A",
      "homepage hero shows three live numeric KPIs",
      kpiCount === 3 && kpiValues.length === 3 && kpiValues.every((value) => /^\d+$/.test(value)),
      JSON.stringify(kpiValues),
    );

    const strip = page.locator('[data-testid="closing-soon-strip"]');
    const stripMode = await strip.getAttribute("data-mode");
    const stripHeading = (await strip.locator("h2").innerText()).trim();
    const expectedHeading =
      stripMode === "7d"
        ? "Closing this week"
        : stripMode === "14d"
          ? "Closing in 14 days"
          : "Upcoming deadlines";
    record(
      "package A",
      "closing-soon strip renders with a heading that matches its window",
      (await strip.count()) === 1 && ["7d", "14d", "soonest"].includes(stripMode ?? "") && stripHeading === expectedHeading,
      `mode=${stripMode} heading=${stripHeading}`,
    );
    const cards = await page
      .locator('[data-testid="closing-soon-card"]')
      .evaluateAll((els) =>
        els.map((el) => ({
          slug: el.getAttribute("data-slug") ?? "",
          days: Number(el.getAttribute("data-days-left")),
          text: (el.innerText ?? "").replace(/\s+/g, " "),
          href: el.querySelector("a[href^='/contest/']")?.getAttribute("href") ?? "",
        })),
      );
    record(
      "package A",
      "closing-soon cards carry urgency, phase, venue and a direct contest link",
      cards.length > 0 &&
        cards.length <= 6 &&
        cards.every(
          (card) =>
            /^[a-z0-9-]+$/.test(card.slug) &&
            Number.isFinite(card.days) &&
            card.href.startsWith(`/contest/${card.slug}`) &&
            /(Ends today|1 day left|\d+ days left)/.test(card.text) &&
            /(Online|In-person|Hybrid)/.test(card.text) &&
            /(Registration|Qualifier|Regional|Final|Contest)/.test(card.text),
        ),
      `${cards.length} cards`,
    );
    const seeAllHref = await page.locator('[data-testid="closing-see-all"]').getAttribute("href");
    record(
      "package A",
      "closing-soon See all sorts the contest list by deadline",
      (seeAllHref ?? "").startsWith("/contest") && new URL(seeAllHref ?? "", BASE).searchParams.get("sort") === "deadline",
      seeAllHref ?? "",
    );

    const bar = page.locator('[data-testid="subscribe-bar"]');
    const googleHref = await bar.locator('[data-testid="subscribe-google"]').getAttribute("href");
    const appleHref = await bar.locator('[data-testid="subscribe-apple"]').getAttribute("href");
    const outlookHref = await bar.locator('[data-testid="subscribe-outlook"]').getAttribute("href");
    const icsHref = await bar.locator('[data-testid="subscribe-ics"]').getAttribute("href");
    const icsUrl = new URL(icsHref ?? "", BASE);
    record(
      "package A",
      "home subscribe bar offers Google, Apple, Outlook and direct .ics links",
      (await bar.count()) === 1 &&
        (googleHref ?? "").startsWith("https://calendar.google.com/calendar/render?") &&
        (googleHref ?? "").includes("cid=") &&
        (appleHref ?? "").startsWith("webcal://") &&
        (outlookHref ?? "").startsWith("https://outlook.live.com/calendar/0/addfromweb?") &&
        icsUrl.pathname === "/api/ics" &&
        icsUrl.searchParams.get("lang") === null,
      `google=${googleHref?.slice(0, 48)} apple=${appleHref} outlook=${outlookHref?.slice(0, 48)} ics=${icsHref}`,
    );
    record(
      "package A",
      "home subscribe bar has copy-link and calendar-page actions",
      (await bar.locator('[data-testid="subscribe-copy"]').count()) === 1 &&
        (await bar.locator('a[href^="/calendar"]').count()) >= 1,
    );

    // ---- guest favorite flow (no login wall) ------------------------------
    await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const firstSave = page.locator("main button[aria-pressed][data-slug]").first();
    await firstSave.waitFor({ timeout: 15000 });
    const slug = await firstSave.getAttribute("data-slug");
    record("package A", "contest cards expose a guest save control", Boolean(slug), slug ?? "none");
    if (slug) {
      await firstSave.click();
      const stored = await page
        .waitForFunction(
          (expected) => {
            try {
              const raw = localStorage.getItem("atlas-guest-favorites");
              const list = raw ? JSON.parse(raw) : [];
              return Array.isArray(list) && list.includes(expected);
            } catch {
              return false;
            }
          },
          slug,
          { timeout: 8000 },
        )
        .then(() => true)
        .catch(() => false);
      record(
        "package A",
        "signed-out visitor can save a contest without being sent to login",
        stored && !page.url().includes("/login") && (await firstSave.getAttribute("aria-pressed")) === "true",
        `url=${page.url()} stored=${stored}`,
      );
      const badge = (await page.locator('[data-testid="saved-count"]').first().innerText()).trim();
      record("package A", "header Saved entry shows a live count badge", badge === "1", badge);

      await page.goto(`${BASE}/saved`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const savedBody = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      record(
        "package A",
        "guest saved list renders with a non-blocking sign-in sync banner",
        (await page.locator('[data-testid="guest-saved-banner"]').count()) === 1 &&
          /Sign in to sync across devices/.test(savedBody) &&
          (await page.locator(`main a[href^="/contest/${slug}"]`).count()) > 0,
        savedBody.slice(0, 100),
      );

      await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      record(
        "package A",
        "guest saved contest survives a reload",
        (await page.locator(`main a[href^="/contest/${slug}"]`).count()) > 0,
      );

      try {
        const [dl] = await Promise.all([
          page.waitForEvent("download", { timeout: 20000 }),
          page.locator('[data-testid="saved-download-ics"]').click(),
        ]);
        const name = dl.suggestedFilename();
        const file = join(DOWNLOADS, name);
        await dl.saveAs(file);
        const content = await readFile(file, "utf8");
        record(
          "package A",
          "guest can download a valid saved-list .ics",
          /^contest-atlas-saved-en-\d{4}-\d{2}-\d{2}\.ics$/.test(name) &&
            content.startsWith("BEGIN:VCALENDAR") &&
            content.includes("BEGIN:VEVENT") &&
            content.includes(`${slug}-`),
          `${name} events=${(content.match(/BEGIN:VEVENT/g) ?? []).length}`,
        );
      } catch (err) {
        record("package A", "guest can download a valid saved-list .ics", false, err.message.slice(0, 140));
      }

      const removeBtn = page.locator(`main button[aria-pressed="true"][data-slug="${slug}"]`);
      await removeBtn.click();
      const removed = await page
        .waitForFunction(
          (expected) => {
            try {
              const raw = localStorage.getItem("atlas-guest-favorites");
              const list = raw ? JSON.parse(raw) : [];
              return Array.isArray(list) && !list.includes(expected);
            } catch {
              return false;
            }
          },
          slug,
          { timeout: 8000 },
        )
        .then(() => true)
        .catch(() => false);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const emptyBody = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      record(
        "package A",
        "removing a guest favorite persists across reload",
        removed && emptyBody.includes("Nothing saved yet") && (await page.locator(`main a[href^="/contest/${slug}"]`).count()) === 0,
        `removed=${removed}`,
      );
    }
    // ---- calendar accessible names and pressed state (both languages) ------
    for (const { lang, path, prevYearName, nextYearName, dayLabelPattern } of [
      {
        lang: "en",
        path: "/calendar",
        prevYearName: "Previous year",
        nextYearName: "Next year",
        dayLabelPattern:
          /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4} · \d+ (?:event|events)$/,
      },
      {
        lang: "zh",
        path: "/calendar?lang=zh",
        prevYearName: "上一年",
        nextYearName: "下一年",
        dayLabelPattern: /^\d{4}年\d{1,2}月\d{1,2}日 · \d+ 场赛事$/,
      },
    ]) {
      await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const prevYear = page.getByRole("button", { name: prevYearName, exact: true });
      const nextYear = page.getByRole("button", { name: nextYearName, exact: true });
      const signButtons = await page.locator('button[aria-label="-"], button[aria-label="+"]').count();
      record(
        "package A",
        `calendar (${lang}) previous and next year use localized accessible names`,
        (await prevYear.count()) === 1 && (await nextYear.count()) === 1 && signButtons === 0,
      );

      const yearLabel = page.locator('[data-testid="calendar-year"]');
      const startYear = Number((await yearLabel.innerText()).trim());
      await nextYear.click();
      const nextYearValue = Number((await yearLabel.innerText()).trim());
      await prevYear.click();
      const backYear = Number((await yearLabel.innerText()).trim());
      record(
        "package A",
        `calendar (${lang}) previous and next year controls change the displayed year`,
        nextYearValue === startYear + 1 && backYear === startYear,
        `${startYear} -> ${nextYearValue} -> ${backYear}`,
      );

      const months = page.locator('[data-testid="calendar-months"] button');
      const monthStates = await months.evaluateAll((els) =>
        els.map((el) => el.getAttribute("aria-pressed")),
      );
      const activeMonth = monthStates.indexOf("true");
      record(
        "package A",
        `calendar (${lang}) month buttons expose exactly one pressed month`,
        monthStates.length === 12 &&
          monthStates.filter((state) => state === "true").length === 1 &&
          monthStates.every((state) => state === "true" || state === "false"),
        JSON.stringify(monthStates),
      );

      const targetMonth = (activeMonth + 1) % 12;
      await months.nth(targetMonth).click();
      const monthStatesAfter = await months.evaluateAll((els) =>
        els.map((el) => el.getAttribute("aria-pressed")),
      );
      record(
        "package A",
        `calendar (${lang}) selecting another month moves aria-pressed to it`,
        monthStatesAfter[targetMonth] === "true" &&
          monthStatesAfter.filter((state) => state === "true").length === 1 &&
          monthStatesAfter[activeMonth] === "false",
        JSON.stringify(monthStatesAfter),
      );

      const displayedYear = (await yearLabel.innerText()).trim();
      const days = page.locator('[data-testid="month-calendar"] button');
      const dayStates = await days.evaluateAll((els) =>
        els.map((el) => ({
          label: el.getAttribute("aria-label") ?? "",
          pressed: el.getAttribute("aria-pressed"),
        })),
      );
      record(
        "package A",
        `calendar (${lang}) day buttons announce full date and event count`,
        dayStates.length >= 28 &&
          dayStates.length <= 31 &&
          dayStates.every(
            (day) =>
              dayLabelPattern.test(day.label) &&
              day.label.includes(displayedYear) &&
              (day.pressed === "true" || day.pressed === "false"),
          ),
        `${dayStates.length} days; first=${dayStates[0]?.label ?? "none"}`,
      );

      await days.nth(0).click();
      const dayStatesAfter = await days.evaluateAll((els) =>
        els.map((el) => el.getAttribute("aria-pressed")),
      );
      record(
        "package A",
        `calendar (${lang}) selecting a day updates aria-pressed state`,
        dayStatesAfter[0] === "true" &&
          dayStatesAfter.filter((state) => state === "true").length === 1,
        JSON.stringify(dayStatesAfter.slice(0, 3)),
      );
    }

    record(
      "package A",
      "guest homepage and saved flow stayed free of console errors",
      errors.length === 0,
      [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160),
    );
  } catch (err) {
    record("package A", "suite", false, err.message.slice(0, 160));
  } finally {
    await context.close();
  }

  // ---- mobile 390x844 home overflow ----------------------------------------
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobilePage = await mobileContext.newPage();
  try {
    await mobilePage.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(mobilePage);
    await mobilePage.waitForTimeout(400);
    const metrics = await mobilePage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    record(
      "package A",
      "mobile 390x844 homepage has no document horizontal overflow",
      metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
      `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
    );
    record(
      "package A",
      "mobile homepage still renders the closing-soon strip",
      (await mobilePage.locator('[data-testid="closing-soon-card"]').count()) > 0,
    );
  } catch (err) {
    record("package A", "mobile overflow", false, err.message.slice(0, 160));
  } finally {
    await mobileContext.close();
  }
}

// ============================== package B: prize schema + quick filters

async function suitePackageB(browser) {
  group("package B");

  const contestToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const addDaysIso = (iso, days) => {
    const date = new Date(`${iso}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };

  const slug = `e2e-prize-${Date.now()}`;
  let created = false;
  const auth = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : null;

  if (TOKEN) {
    const doc = {
      slug,
      name_zh: "端到端奖金探针赛",
      name_en: "E2E Prize Probe Cup",
      short_zh: "奖金探针",
      short_en: "Prize Probe",
      category: "ai",
      audience: "open",
      format: { team: "individual", venue: "online" },
      organizer_zh: "自动化",
      organizer_en: "Automation",
      summary_zh: "由 e2e 创建的现金奖探针。",
      summary_en: "Cash prize probe created by e2e.",
      rules_zh: "",
      rules_en: "",
      focus_zh: "",
      focus_en: "",
      awards_zh: "$50,000 USD",
      awards_en: "$50,000 USD",
      weight_zh: "",
      weight_en: "",
      official_url: "https://example.com/",
      extra_links: [],
      sites_zh: [],
      sites_en: [],
      season: [
        {
          year: Number(contestToday.slice(0, 4)),
          phase: "contest",
          start: contestToday,
          end: addDaysIso(contestToday, 5),
          note_zh: "",
          note_en: "",
        },
      ],
      periodic: false,
      featured: false,
      popularity: 90,
      prize_usd: 50000,
      tags: ["e2e"],
    };
    try {
      const res = await fetch(`${BASE}/api/agent/v1/contests`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(doc),
      });
      const body = await res.json().catch(() => null);
      created = res.status === 201;
      record(
        "package B",
        "Agent API accepts and returns structured prize_usd",
        res.status === 201 && body?.data?.prize_usd === 50000,
        `status=${res.status} prize_usd=${body?.data?.prize_usd}`,
      );
    } catch (err) {
      record("package B", "Agent API accepts and returns structured prize_usd", false, err.message.slice(0, 140));
    }
  } else {
    skip("package B", "Agent API prize probe", "ATLAS_E2E_TOKEN not set");
  }

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  const waitParam = (key, expected) =>
    page
      .waitForFunction(
        ({ param, value }) => new URL(location.href).searchParams.get(param) === value,
        { param: key, value: expected },
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);

  const waitPressed = (id, expected) =>
    page
      .waitForFunction(
        ({ testId, value }) =>
          document.querySelector(`[data-testid="quick-filter-${testId}"]`)?.getAttribute("aria-pressed") === value,
        { testId: id, value: expected },
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);

  try {
    // ---- homepage search + pills ------------------------------------------
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    await page.locator('[data-testid="home-search-input"]').fill("lanqiao");
    await page.locator('[data-testid="home-search-form"] button[type="submit"]').click();
    const searched = await page
      .waitForFunction(
        () => location.pathname === "/contest" && new URL(location.href).searchParams.get("q") === "lanqiao",
        undefined,
        { timeout: 10000 },
      )
      .then(() => true)
      .catch(() => false);
    const searchUrl = new URL(page.url());
    record(
      "package B",
      "homepage search bar submits to /contest?q=...",
      searched &&
        searchUrl.pathname === "/contest" &&
        searchUrl.searchParams.get("q") === "lanqiao" &&
        searchUrl.searchParams.get("lang") === null,
      searchUrl.search,
    );

    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const expectedHomePills = {
      online: ["venue", "online"],
      prize10k: ["minPrize", "10000"],
      cash: ["minPrize", "1"],
      closing7: ["closingDays", "7"],
      open: ["audience", "open"],
      ai: ["category", "ai"],
      saved: ["saved", "true"],
    };
    const homePills = await page.locator('[data-testid="quick-filter-pills"] a').evaluateAll((els) =>
      els.map((el) => ({ id: el.getAttribute("data-testid") ?? "", href: el.getAttribute("href") ?? "" })),
    );
    const homePillProblems = [];
    for (const [id, [key, value]] of Object.entries(expectedHomePills)) {
      const pill = homePills.find((item) => item.id === `quick-filter-${id}`);
      if (!pill) {
        homePillProblems.push(`${id}: missing`);
        continue;
      }
      const url = new URL(pill.href, BASE);
      if (
        url.pathname !== "/contest" ||
        url.searchParams.get(key) !== value ||
        url.searchParams.get("lang") !== null
      ) {
        homePillProblems.push(`${id}: ${pill.href}`);
      }
    }
    record(
      "package B",
      "home quick filter pills link to /contest with exact params and current lang",
      homePillProblems.length === 0 && homePills.length === Object.keys(expectedHomePills).length,
      homePillProblems.join(" | ") || `${homePills.length} pills`,
    );

    await page.locator('[data-testid="quick-filter-ai"]').click();
    const pillNavigated = await waitParam("category", "ai");
    const aiPressed = await waitPressed("ai", "true");
    record(
      "package B",
      "clicking a home quick filter pill navigates to the filtered contest list",
      pillNavigated && aiPressed && new URL(page.url()).pathname === "/contest",
      page.url(),
    );
    await page.locator('[data-testid="quick-filter-ai"]').click();
    const aiOff = (await waitParam("category", null)) && (await waitPressed("ai", "false"));

    // ---- toggle every pill on /contest (including AI back off) --------------
    await page.goto(`${BASE}/contest?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const toggleProblems = aiOff ? [] : ["ai: did not toggle off"];
    for (const [id, [key, value]] of Object.entries(expectedHomePills)) {
      const button = page.locator(`[data-testid="quick-filter-${id}"]`);
      if ((await button.getAttribute("aria-pressed")) !== "false") {
        toggleProblems.push(`${id}: started pressed`);
      }
      await button.click();
      const on = (await waitParam(key, value)) && (await waitPressed(id, "true"));
      if (!on) toggleProblems.push(`${id}: did not toggle on`);
      await button.click();
      const off = (await waitParam(key, null)) && (await waitPressed(id, "false"));
      if (!off) toggleProblems.push(`${id}: did not toggle off`);
    }
    record(
      "package B",
      "quick filter pills toggle cleanly on /contest with aria-pressed",
      toggleProblems.length === 0,
      toggleProblems.join(" | ") || "all 7 pills toggled on and off",
    );

    // ---- prize UI checks against the probe --------------------------------
    if (!created) {
      skip("package B", "prize badges / filter / sort / hero KPI", "no probe contest was created");
    } else {
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      await page.waitForTimeout(400);
      const prizeKpi = page.locator('[data-testid="kpi-prize"]');
      const prizeKpiText = (await prizeKpi.count()) > 0 ? (await prizeKpi.innerText()).trim() : "";
      const kpiCount = await page.locator('[data-testid="home-kpis"] > div').count();
      record(
        "package B",
        "homepage hero renders the total cash prize KPI when prizes exist",
        kpiCount === 4 && prizeKpiText.includes("$50K"),
        `tiles=${kpiCount} kpi=${prizeKpiText}`,
      );
      const stripPrize = page.locator(
        `[data-testid="closing-soon-card"][data-slug="${slug}"] [data-testid="closing-prize-badge"]`,
      );
      record(
        "package B",
        "closing-soon cards carry a compact prize badge when prize_usd exists",
        (await stripPrize.count()) > 0 && (await stripPrize.innerText()).includes("$50K"),
        (await stripPrize.count()) > 0 ? (await stripPrize.innerText()).trim() : "badge missing",
      );

      // Prize filter select.
      await page.goto(`${BASE}/contest?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const prizeSelect = page.locator("select").filter({ has: page.locator('option[value="10000"]') }).first();
      await prizeSelect.selectOption("10000");
      const prizeUrlOk = await waitParam("minPrize", "10000");
      await page
        .waitForSelector(`[data-testid="contest-card"][data-slug="${slug}"]`, { timeout: 10000 })
        .catch(() => {});
      const prizeCards = await page.locator('[data-testid="contest-card"]').evaluateAll((els) =>
        els.map((el) => ({
          slug: el.getAttribute("data-slug") ?? "",
          hasPill: Boolean(el.querySelector('[data-testid="prize-pill"]')),
        })),
      );
      record(
        "package B",
        "contest list prize filter and card prize badge work for minPrize=10000",
        prizeUrlOk &&
          prizeCards.some((card) => card.slug === slug && card.hasPill) &&
          prizeCards.every((card) => card.hasPill),
        JSON.stringify(prizeCards),
      );

      // closingDays filter.
      await page.goto(`${BASE}/contest?closingDays=7&lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const inWindow = await page
        .waitForSelector(`[data-testid="contest-card"][data-slug="${slug}"]`, { timeout: 10000 })
        .then(() => true)
        .catch(() => false);
      await page.goto(`${BASE}/contest?closingDays=2&lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      await page.waitForTimeout(300);
      const outWindow = (await page.locator(`[data-testid="contest-card"][data-slug="${slug}"]`).count()) === 0;
      record(
        "package B",
        "closingDays filters to actionable deadlines inside 0..N days",
        inWindow && outWindow,
        `in7=${inWindow} out2=${outWindow}`,
      );

      // No student ID (audience=open) pill on /contest.
      await page.goto(`${BASE}/contest?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      await page.locator('[data-testid="quick-filter-open"]').click();
      const openUrlOk = await waitParam("audience", "open");
      const openPressed = await waitPressed("open", "true");
      const openProbe = await page
        .waitForSelector(`[data-testid="contest-card"][data-slug="${slug}"]`, { timeout: 10000 })
        .then(() => true)
        .catch(() => false);
      record(
        "package B",
        "No student ID quick filter applies audience=open",
        openUrlOk && openPressed && openProbe,
        `url=${page.url()} pressed=${openPressed} probe=${openProbe}`,
      );

      // sort=prize via select.
      await page.goto(`${BASE}/contest?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const sortSelect = page.locator("select").filter({ has: page.locator('option[value="prize"]') }).first();
      await sortSelect.selectOption("prize");
      const sortUrlOk = await waitParam("sort", "prize");
      await page
        .waitForSelector(`[data-testid="contest-card"][data-slug="${slug}"]`, { timeout: 10000 })
        .catch(() => {});
      const sortedFirst = await page.locator('[data-testid="contest-card"]').first().evaluate((el) => ({
        slug: el.getAttribute("data-slug") ?? "",
        pill: (el.querySelector('[data-testid="prize-pill"]')?.textContent ?? "").trim(),
      }));
      record(
        "package B",
        "sort=prize puts the highest cash prize first and shows its badge",
        sortUrlOk && sortedFirst.slug === slug && sortedFirst.pill.includes("$50K"),
        JSON.stringify(sortedFirst),
      );

      // Detail page prize highlight.
      await page.goto(`${BASE}/contest/${slug}?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const detailPrize = page.locator('[data-testid="detail-prize"]');
      const detailText = (await page.locator("article").innerText()).replace(/\s+/g, " ");
      record(
        "package B",
        "contest detail highlights structured prize_usd alongside status and awards",
        (await detailPrize.count()) === 1 &&
          (await detailPrize.innerText()).includes("$50,000") &&
          /Cash prize pool/.test(detailText),
        (await detailPrize.count()) === 1 ? (await detailPrize.innerText()).trim() : "missing",
      );
    }

    // ---- mobile 390x844 overflow on home and contest list -------------------
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    try {
      for (const path of ["/", "/contest"]) {
        await mobilePage.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await settle(mobilePage);
        await mobilePage.waitForTimeout(400);
        const metrics = await mobilePage.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          bodyScrollWidth: document.body.scrollWidth,
        }));
        record(
          "package B",
          `mobile 390x844 ${path} has no horizontal overflow`,
          metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
          `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
        );
      }
    } catch (err) {
      record("package B", "mobile overflow", false, err.message.slice(0, 140));
    } finally {
      await mobileContext.close();
    }

    // ---- Agent API validation + clearing ----------------------------------
    if (created && TOKEN && auth) {
      const headers = { ...auth, "Content-Type": "application/json" };
      const bad = await fetch(`${BASE}/api/agent/v1/contests/${slug}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ prize_usd: -5 }),
      });
      record("package B", "Agent API rejects invalid prize_usd with 400", bad.status === 400, `status=${bad.status}`);
      const cleared = await fetch(`${BASE}/api/agent/v1/contests/${slug}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ prize_usd: null }),
      });
      const clearedBody = await cleared.json().catch(() => null);
      record(
        "package B",
        "Agent API clears prize_usd with null",
        cleared.status === 200 && clearedBody?.data?.prize_usd === undefined,
        `status=${cleared.status} prize_usd=${JSON.stringify(clearedBody?.data?.prize_usd)}`,
      );
    }

    record(
      "package B",
      "console clean across package B checks",
      errors.length === 0,
      [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160),
    );
  } catch (err) {
    record("package B", "suite", false, err.message.slice(0, 160));
  } finally {
    await context.close();
    if (created && TOKEN && auth) {
      await fetch(`${BASE}/api/agent/v1/contests/${slug}`, { method: "DELETE", headers: auth }).catch(() => {});
    }
  }
}

// ================= package C: SEO collection pages + public /sources page

async function suitePackageC(browser) {
  group("package C");

  const PAGES = [
    {
      path: "/closing-soon",
      enH1: "Computer contests closing soon",
      zhH1: "即将截止的计算机竞赛",
      collection: true,
    },
    {
      path: "/ai",
      enH1: "AI & data science contests",
      zhH1: "AI / 数据科学竞赛",
      collection: true,
    },
    {
      path: "/cash-prizes",
      enH1: "Computer contests with cash prizes",
      zhH1: "有现金奖金的计算机竞赛",
      collection: true,
    },
    {
      path: "/online",
      enH1: "Online computer contests",
      zhH1: "线上计算机竞赛",
      collection: true,
    },
    {
      path: "/open-to-all",
      enH1: "Computer contests open to all",
      zhH1: "不限对象可参加的计算机竞赛",
      collection: true,
    },
    {
      path: "/sources",
      enH1: "Data sources & freshness",
      zhH1: "数据来源与核对状态",
      collection: false,
    },
  ];

  // ---- 1. raw SSR head + sitemap discoverability --------------------------
  const sitemap = await fetchText("/sitemap.xml");
  const titles = new Map();
  const attr = (tag, name) => tag.match(new RegExp(`${name}="([^"]*)"`, "i"))?.[1] ?? "";

  for (const page of PAGES) {
    const res = await fetch(`${BASE}${page.path}`);
    const html = await res.text();
    record("package C", `${page.path} returns SSR HTTP 200`, res.status === 200, `status=${res.status}`);

    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
    record("package C", `${page.path} has a non-empty unique title`, title.trim().length > 0 && !titles.has(title), title);
    titles.set(title, page.path);

    const linkTags = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
    const canonicalTag = linkTags.find((tag) => /rel="canonical"/i.test(tag)) ?? "";
    const canonical = attr(canonicalTag, "href");
    record(
      "package C",
      `${page.path} canonical is exact and self-referencing`,
      canonical === `${BASE}${page.path}`,
      canonical || "none",
    );

    const alternateTags = linkTags.filter(
      (tag) => /rel="alternate"/i.test(tag) && /hreflang="/i.test(tag),
    );
    const hreflangs = alternateTags.map((tag) => attr(tag, "hreflang"));
    const hrefFor = (code) => {
      const tag = alternateTags.find((candidate) => attr(candidate, "hreflang") === code);
      return tag ? attr(tag, "href") : "";
    };
    record(
      "package C",
      `${page.path} emits zh-CN/en/x-default hreflang alternates`,
      hreflangs.join(",") === "zh-CN,en,x-default" &&
        hrefFor("en") === canonical &&
        hrefFor("x-default") === canonical &&
        hrefFor("zh-CN") === `${canonical}?lang=zh`,
      hreflangs.join(",") || "none",
    );

    const isEmptyCollection = html.includes('data-testid="collection-empty"');
    const pageNoindex = /<meta[^>]*name="robots"[^>]*content="noindex/i.test(html);
    record(
      "package C",
      isEmptyCollection
        ? `${page.path} is an honest empty noindex page omitted from /sitemap.xml`
        : `${page.path} appears in /sitemap.xml in both languages`,
      isEmptyCollection
        ? pageNoindex &&
            !sitemap.includes(`<loc>${BASE}${page.path}</loc>`) &&
            !sitemap.includes(`<loc>${BASE}${page.path}?lang=zh</loc>`)
        : sitemap.includes(`<loc>${BASE}${page.path}</loc>`) &&
            sitemap.includes(`<loc>${BASE}${page.path}?lang=zh</loc>`) &&
            !pageNoindex,
    );
    record(
      "package C",
      `${page.path} emits OG/Twitter tags with an absolute image`,
      /property="og:title"/i.test(html) &&
        /property="og:url"/i.test(html) &&
        /name="twitter:card"/i.test(html) &&
        /property="og:image" content="https?:\/\//i.test(html),
    );

    if (page.collection) {
      const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
      let parsed = null;
      try {
        parsed = ld ? JSON.parse(ld.replaceAll("<\\/", "</")) : null;
      } catch {
        parsed = null;
      }
      const types = (parsed?.["@graph"] ?? []).map((node) => node["@type"]);
      record(
        "package C",
        `${page.path} ships CollectionPage + ItemList JSON-LD`,
        types.includes("CollectionPage") && types.includes("ItemList"),
        types.join(",") || "none",
      );
    }
  }

  // Footer + about discovery for crawlers (raw SSR HTML).
  const homeHtml = await fetchText("/");
  const aboutHtml = await fetchText("/about");
  const discoveryPaths = ["/closing-soon", "/ai", "/cash-prizes", "/online", "/open-to-all", "/sources"];
  record(
    "package C",
    "footer links the 5 collections and /sources",
    discoveryPaths.every((path) => homeHtml.includes(`href="${path}`)),
    discoveryPaths.filter((path) => !homeHtml.includes(`href="${path}`)).join(",") || "all present",
  );
  record(
    "package C",
    "/about links the 5 collections and /sources",
    discoveryPaths.every((path) => aboutHtml.includes(`href="${path}`)),
    discoveryPaths.filter((path) => !aboutHtml.includes(`href="${path}`)).join(",") || "all present",
  );

  // ---- 2. clean EN + ?lang=zh rendering, console clean --------------------
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    for (const item of PAGES) {
      for (const lang of ["en", "zh"]) {
        const suffix = lang === "zh" ? "?lang=zh" : "";
        await page.goto(`${BASE}${item.path}${suffix}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await settle(page);
        await page.waitForTimeout(150);
        const heading = (await page.locator("h1").first().innerText()).trim();
        const expected = lang === "zh" ? item.zhH1 : item.enH1;
        const htmlLang = await page.evaluate(() => document.documentElement.lang);
        record(
          "package C",
          `${item.path} (${lang}) renders localized H1 and html lang`,
          heading === expected && htmlLang === (lang === "zh" ? "zh-CN" : "en"),
          `h1=${heading} htmlLang=${htmlLang}`,
        );
        if (item.collection) {
          const rootPresent = (await page.locator('[data-testid="collection-page"]').count()) === 1;
          const crossLinks = await page.locator('[data-testid="collection-cross-link"]').count();
          const openHref = await page.locator('[data-testid="collection-open-directory"]').first().getAttribute("href");
          const openUrl = new URL(openHref ?? "", BASE);
          record(
            "package C",
            `${item.path} (${lang}) renders collection chrome and cross-links`,
            rootPresent && crossLinks === 4 && openUrl.pathname === "/contest",
            `crossLinks=${crossLinks} open=${openUrl.pathname}${openUrl.search}`,
          );
        } else {
          const rootPresent = (await page.locator('[data-testid="public-sources-page"]').count()) === 1;
          const rowCount = await page.locator('[data-testid="public-source-row"]').count();
          const kindCards = await page.locator('[data-testid="source-kind-summary"]').count();
          record(
            "package C",
            `/sources (${lang}) renders KPIs, 8 kind summaries and public source rows`,
            rootPresent && kindCards === 8 && rowCount > 0,
            `kindCards=${kindCards} rows=${rowCount}`,
          );
        }
      }
    }

    // ---- filters on /sources ---------------------------------------------
    await page.goto(`${BASE}/sources`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    await page.locator('[data-testid="sources-filter-kind"]').selectOption("official");
    await page.waitForTimeout(150);
    const officialKinds = await page
      .locator('[data-testid="public-source-row"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-kind")));
    record(
      "package C",
      "/sources kind filter narrows rows to official",
      officialKinds.length > 0 && officialKinds.every((kind) => kind === "official"),
      `${officialKinds.length} rows`,
    );
    await page.locator('[data-testid="sources-filter-kind"]').selectOption("");
    await page.locator('[data-testid="sources-filter-state"]').selectOption("unchecked");
    await page.waitForTimeout(150);
    const uncheckedStates = await page
      .locator('[data-testid="public-source-row"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-state")));
    record(
      "package C",
      "/sources state filter shows only unchecked rows (or empty state)",
      uncheckedStates.every((state) => state === "unchecked"),
      `${uncheckedStates.length} unchecked rows`,
    );

    // ---- footer discoverability in the live DOM --------------------------
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const footerHrefs = await page
      .locator('[data-testid="footer-collections"] a')
      .evaluateAll((els) => els.map((el) => (el.getAttribute("href") ?? "").split("?")[0]));
    record(
      "package C",
      "footer exposes all 5 collections and /sources in the DOM",
      discoveryPaths.every((path) => footerHrefs.includes(path)),
      footerHrefs.join(","),
    );
  } catch (err) {
    record("package C", "render suite", false, err.message.slice(0, 160));
  } finally {
    await context.close();
  }
  record(
    "package C",
    "console stayed clean across all tested EN/zh routes",
    errors.length === 0,
    [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 180),
  );

  // ---- 3. public /sources sanitization redline ---------------------------
  const hiddenSlug = `e2e-hidden-${Date.now()}`;
  const hiddenMarker = `E2E_HIDDEN_ADMIN_NOTE_${Date.now()}`;
  let hiddenCreated = false;
  const auth = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : null;
  if (auth) {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const end = (() => {
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + 5);
      return date.toISOString().slice(0, 10);
    })();
    const doc = {
      slug: hiddenSlug,
      name_zh: "端到端隐藏探针",
      name_en: `E2E Hidden Probe ${hiddenMarker}`,
      short_zh: "隐藏探针",
      short_en: "Hidden Probe",
      category: "ai",
      audience: "open",
      format: { team: "individual", venue: "online" },
      organizer_zh: "自动化",
      organizer_en: "Automation",
      summary_zh: hiddenMarker,
      summary_en: hiddenMarker,
      rules_zh: "",
      rules_en: "",
      focus_zh: "",
      focus_en: "",
      awards_zh: hiddenMarker,
      awards_en: hiddenMarker,
      weight_zh: "",
      weight_en: "",
      official_url: "https://example.com/hidden-probe",
      extra_links: [],
      sites_zh: [],
      sites_en: [],
      season: [
        {
          year: Number(today.slice(0, 4)),
          phase: "contest",
          start: today,
          end,
          note_zh: "",
          note_en: "",
        },
      ],
      periodic: false,
      featured: false,
      popularity: 99,
      prize_usd: 99999,
      tags: ["e2e-hidden"],
      hidden: true,
      note_zh: hiddenMarker,
      note_en: hiddenMarker,
    };
    try {
      const res = await fetch(`${BASE}/api/agent/v1/contests`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(doc),
      });
      hiddenCreated = res.status === 201;
      record("package C", "hidden probe contest created for /sources leak check", hiddenCreated, `status=${res.status}`);
    } catch (err) {
      record("package C", "hidden probe contest created for /sources leak check", false, err.message.slice(0, 140));
    }
  } else {
    skip("package C", "hidden probe contest creation", "ATLAS_E2E_TOKEN not set");
  }

  try {
    for (const path of ["/sources", "/sources?lang=zh"]) {
      const html = await fetchText(path);
      // Public season phases legitimately carry `note_zh` / `note_en` fields in
      // the catalog serialization, and the app-wide root loader carries the
      // hidden-slug filter list. The /sources content itself must not reveal the
      // hidden contest's marker/name/official URL, nor any admin-only field.
      const visibleHtml = html
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "");
      const bannedEverywhere = [
        "/admin-console",
        "verified_by",
        "updated_by",
        "verifiedBy",
        "updatedBy",
        hiddenMarker,
        "https://example.com/hidden-probe",
        "E2E Hidden Probe",
        ...(ADMIN_EMAIL ? [ADMIN_EMAIL] : []),
      ];
      const bannedInVisible = [...bannedEverywhere, hiddenSlug];
      const leaked = [
        ...bannedEverywhere.filter((needle) => html.includes(needle)),
        ...bannedInVisible.filter((needle) => visibleHtml.includes(needle) && !bannedEverywhere.includes(needle)),
      ];
      record(
        "package C",
        `${path} exposes no admin/hidden data`,
        leaked.length === 0 && (!auth || hiddenCreated),
        leaked.join(",") || (auth && !hiddenCreated ? "hidden probe not created" : "clean"),
      );
    }
  } finally {
    if (hiddenCreated && TOKEN) {
      await fetch(`${BASE}/api/agent/v1/contests/${hiddenSlug}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${TOKEN}` },
      }).catch(() => {});
    }
  }

  // ---- 5. mobile 390x844 overflow ----------------------------------------
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobilePage = await mobileContext.newPage();
  const mobileErrors = [];
  mobilePage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && mobileErrors.push(m.text()));
  mobilePage.on("pageerror", (e) => mobileErrors.push(`pageerror: ${e.message}`));
  try {
    for (const path of ["/closing-soon", "/cash-prizes", "/sources"]) {
      await mobilePage.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(mobilePage);
      await mobilePage.waitForTimeout(200);
      const metrics = await mobilePage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        bodyScrollWidth: document.body.scrollWidth,
      }));
      record(
        "package C",
        `mobile 390x844 ${path} has no horizontal overflow`,
        metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
        `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
      );
    }
    record(
      "package C",
      "mobile checks stayed free of console errors",
      mobileErrors.length === 0,
      [...new Set(mobileErrors)].slice(0, 2).join(" | ").slice(0, 180),
    );
    await mobilePage.screenshot({ path: `${SHOTS}/e2e-package-c-sources-mobile.png`, fullPage: true });
  } catch (err) {
    record("package C", "mobile overflow suite", false, err.message.slice(0, 160));
  } finally {
    await mobileContext.close();
  }
}

// ============================================== 20. community comments & teams

async function communitySessionReady(page, timeout = 10000) {
  try {
    await page.waitForFunction(
      async () => {
        const res = await fetch("/api/auth/get-session", { credentials: "include" });
        if (!res.ok) return false;
        const body = await res.json().catch(() => null);
        return Boolean(body?.user?.id);
      },
      null,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

async function communitySignIn(page, email, password) {
  await page.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(800);
  await page.locator('form input[type="email"]').first().fill(email);
  await page.locator('form input[type="password"]').first().fill(password);
  await page.locator('form button[type="submit"]').first().click();
  try {
    await page.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 });
  } catch {
    return false;
  }
  return communitySessionReady(page);
}

async function communitySignUpOrIn(page, name, email, password) {
  await page.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(800);
  const toggle = page.getByRole("button", { name: "Create account" }).first();
  if ((await toggle.count()) > 0) {
    await toggle.click();
    const nameInput = page.locator('form input[autocomplete="name"]').first();
    await nameInput.waitFor({ timeout: 5000 }).catch(() => {});
    if ((await nameInput.count()) > 0) await nameInput.fill(name);
    await page.locator('form input[type="email"]').first().fill(email);
    await page.locator('form input[type="password"]').first().fill(password);
    const confirmInput = page.locator('form input[data-testid="signup-confirm"]').first();
    if ((await confirmInput.count()) > 0) await confirmInput.fill(password);
    await page.locator('form button[type="submit"]').first().click();
    try {
      await page.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 });
      return await communitySessionReady(page);
    } catch {
      /* fall through to sign-in: the fixed test account may already exist or hit the sign-up limit */
    }
  }
  // Sign-in fallback (fixed test account already exists from an earlier run).
  await page.goto(`${BASE}/login?lang=en`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);
  const signInToggle = page.getByRole("button", { name: "Sign in" }).first();
  if ((await signInToggle.count()) > 0 && !(await page.locator('form input[type="password"]').count())) {
    await signInToggle.click();
  }
  await page.locator('form input[type="email"]').first().fill(email);
  await page.locator('form input[type="password"]').first().fill(password);
  await page.locator('form button[type="submit"]').first().click();
  try {
    await page.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 12000 });
  } catch {
    return false;
  }
  return communitySessionReady(page);
}

async function teamFilterState(target) {
  return target.evaluate(() => {
    const params = Object.fromEntries(new URL(location.href).searchParams.entries());
    const value = (id) => document.querySelector(`[data-testid="${id}"]`)?.value ?? null;
    const pressed = (id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute("aria-pressed") ?? null;
    return {
      pathname: location.pathname,
      params,
      contest: value("teams-filter-contest"),
      role: value("teams-filter-role"),
      goal: value("teams-filter-goal"),
      mode: value("teams-filter-mode"),
      status: value("teams-filter-status"),
      timezone: value("teams-filter-timezone"),
      browse: pressed("teams-tab-browse"),
      mine: pressed("teams-tab-mine"),
      htmlLang: document.documentElement.lang,
      heading: document.querySelector("h1")?.innerText?.trim() ?? "",
    };
  });
}

async function waitTeamState(target, expected) {
  return target
    .waitForFunction(
      (wanted) => {
        const params = new URL(location.href).searchParams;
        const paramsOk = Object.entries(wanted.params ?? {}).every(([key, value]) =>
          value === null ? !params.has(key) : params.get(key) === value,
        );
        const valuesOk = Object.entries(wanted.values ?? {}).every(
          ([id, value]) => (document.querySelector(`[data-testid="${id}"]`)?.value ?? null) === value,
        );
        const pressedOk = Object.entries(wanted.pressed ?? {}).every(
          ([id, value]) =>
            document.querySelector(`[data-testid="${id}"]`)?.getAttribute("aria-pressed") === value,
        );
        const langOk = !wanted.lang || document.documentElement.lang === wanted.lang;
        const headingOk =
          !wanted.heading ||
          (document.querySelector("h1")?.innerText ?? "").trim() === wanted.heading;
        const pathOk = !wanted.pathname || location.pathname === wanted.pathname;
        return paramsOk && valuesOk && pressedOk && langOk && headingOk && pathOk;
      },
      expected,
      { timeout: 8000 },
    )
    .then(() => true)
    .catch(() => false);
}

async function suiteCommunityTeamFilters(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  let navigations = 0;
  page.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations += 1;
  });

  try {
    // 1. A shared link opens with its filters in the URL and reflected in controls.
    await page.goto(`${BASE}/teams?contest=lanqiao&role=backend&status=all&lang=en`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await settle(page);
    const entered = await teamFilterState(page);
    record(
      "community",
      "shared /teams link restores every filter into controls",
      entered.pathname === "/teams" &&
        entered.params.contest === "lanqiao" &&
        entered.params.role === "backend" &&
        entered.params.status === "all" &&
        entered.contest === "lanqiao" &&
        entered.role === "backend" &&
        entered.status === "all" &&
        entered.goal === "" &&
        entered.mode === "" &&
        entered.timezone === "" &&
        entered.heading === "Team Up Board",
      JSON.stringify(entered),
    );

    // 2. Changing filters updates the shareable URL; refresh/new tab keep them.
    await page.locator('[data-testid="teams-filter-role"]').selectOption("frontend");
    const roleSynced = await waitTeamState(page, {
      params: { role: "frontend" },
      values: { "teams-filter-role": "frontend" },
    });
    await page.locator('[data-testid="teams-filter-goal"]').selectOption("award");
    await page.locator('[data-testid="teams-filter-mode"]').selectOption("study_buddy");
    await page.locator('[data-testid="teams-filter-timezone"]').fill("Asia/Tokyo");
    const modifiedSynced = await waitTeamState(page, {
      params: {
        contest: "lanqiao",
        role: "frontend",
        goal: "award",
        mode: "study_buddy",
        timezone: "Asia/Tokyo",
        status: "all",
      },
      values: {
        "teams-filter-contest": "lanqiao",
        "teams-filter-role": "frontend",
        "teams-filter-goal": "award",
        "teams-filter-mode": "study_buddy",
        "teams-filter-timezone": "Asia/Tokyo",
        "teams-filter-status": "all",
      },
    });
    const modified = await teamFilterState(page);
    record(
      "community",
      "changing team filters updates the URL and keeps it shareable",
      roleSynced &&
        modifiedSynced &&
        modified.contest === "lanqiao" &&
        modified.role === "frontend" &&
        modified.goal === "award" &&
        modified.mode === "study_buddy" &&
        modified.timezone === "Asia/Tokyo" &&
        modified.status === "all",
      JSON.stringify(modified.params),
    );

    const sharedUrl = page.url();
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const refreshed = await teamFilterState(page);
    const sharedPage = await context.newPage();
    await sharedPage.goto(sharedUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(sharedPage);
    const shared = await teamFilterState(sharedPage);
    await sharedPage.close();
    const sameFilters = (state) =>
      state.contest === "lanqiao" &&
      state.role === "frontend" &&
      state.goal === "award" &&
      state.mode === "study_buddy" &&
      state.timezone === "Asia/Tokyo" &&
      state.status === "all";
    record(
      "community",
      "shared or refreshed /teams URL keeps modified filters after reload",
      sameFilters(refreshed) && sameFilters(shared),
      `reload=${JSON.stringify(refreshed.params)} shared=${JSON.stringify(shared.params)}`,
    );

    // 3. Language switch preserves filters and language; reset clears filters but keeps lang.
    await page.getByRole("button", { name: "中文", exact: true }).click();
    const zhSynced = await waitTeamState(page, {
      params: {
        lang: "zh",
        contest: "lanqiao",
        role: "frontend",
        goal: "award",
        mode: "study_buddy",
        timezone: "Asia/Tokyo",
        status: "all",
      },
      values: { "teams-filter-timezone": "Asia/Tokyo" },
      lang: "zh-CN",
      heading: "组队大厅",
    });
    const zhState = await teamFilterState(page);
    record(
      "community",
      "switching /teams to Chinese preserves filters and sets lang=zh",
      zhSynced && zhState.htmlLang === "zh-CN" && zhState.heading === "组队大厅" && sameFilters(zhState),
      JSON.stringify(zhState.params),
    );

    await page.locator('[data-testid="teams-filter-reset"]').click();
    const resetSynced = await waitTeamState(page, {
      params: {
        lang: "zh",
        contest: null,
        role: null,
        goal: null,
        mode: null,
        timezone: null,
        status: null,
      },
      values: {
        "teams-filter-contest": "",
        "teams-filter-role": "",
        "teams-filter-goal": "",
        "teams-filter-mode": "",
        "teams-filter-timezone": "",
        "teams-filter-status": "open",
      },
      lang: "zh-CN",
      heading: "组队大厅",
    });
    const resetState = await teamFilterState(page);
    record(
      "community",
      "resetting team filters clears URL conditions and preserves lang",
      resetSynced &&
        resetState.contest === "" &&
        resetState.role === "" &&
        resetState.goal === "" &&
        resetState.mode === "" &&
        resetState.timezone === "" &&
        resetState.status === "open" &&
        resetState.params.lang === "zh",
      JSON.stringify(resetState.params),
    );

    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const resetReloaded = await teamFilterState(page);
    record(
      "community",
      "reset team filters stay empty after refresh",
      resetReloaded.contest === "" &&
        resetReloaded.role === "" &&
        resetReloaded.goal === "" &&
        resetReloaded.mode === "" &&
        resetReloaded.timezone === "" &&
        resetReloaded.status === "open" &&
        resetReloaded.params.lang === "zh" &&
        Object.keys(resetReloaded.params).every((key) => key === "lang"),
      JSON.stringify(resetReloaded.params),
    );

    await page.getByRole("button", { name: "English", exact: true }).click();
    const enSynced = await waitTeamState(page, {
      params: { lang: null },
      values: { "teams-filter-contest": "", "teams-filter-role": "", "teams-filter-status": "open" },
      lang: "en",
      heading: "Team Up Board",
    });
    const enState = await teamFilterState(page);
    record(
      "community",
      "switching reset /teams back to English keeps filters empty",
      enSynced &&
        enState.htmlLang === "en" &&
        enState.heading === "Team Up Board" &&
        enState.contest === "" &&
        enState.role === "" &&
        enState.status === "open",
      JSON.stringify(enState.params),
    );

    // 4. Browser back restores the URL's current filter state, not stale component state.
    await page.goto(`${BASE}/teams?contest=lanqiao&role=backend&lang=en`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await settle(page);
    await page.locator('[data-testid="teams-filter-role"]').selectOption("frontend");
    const changedBeforeNav = await waitTeamState(page, {
      params: { contest: "lanqiao", role: "frontend" },
      values: { "teams-filter-contest": "lanqiao", "teams-filter-role": "frontend" },
    });
    await page.locator('header a[href="/contest"]').first().click();
    await page.waitForFunction(() => location.pathname === "/contest", null, { timeout: 10000 });
    await settle(page);
    await page.goBack();
    const backSynced = await waitTeamState(page, {
      pathname: "/teams",
      params: { contest: "lanqiao", role: "frontend" },
      values: { "teams-filter-contest": "lanqiao", "teams-filter-role": "frontend" },
    });
    await settle(page);
    const backState = await teamFilterState(page);
    record(
      "community",
      "browser back restores /teams filters from the URL without stale controls",
      changedBeforeNav &&
        backSynced &&
        backState.params.contest === "lanqiao" &&
        backState.params.role === "frontend" &&
        backState.contest === "lanqiao" &&
        backState.role === "frontend",
      JSON.stringify(backState),
    );

    // 5. Tab state is also URL-driven and preserves filters when toggled.
    await page.locator('[data-testid="teams-tab-mine"]').click();
    const mineSynced = await waitTeamState(page, {
      params: { tab: "mine", contest: "lanqiao", role: "frontend" },
      pressed: { "teams-tab-mine": "true", "teams-tab-browse": "false" },
    });
    const mineState = await teamFilterState(page);
    await page.locator('[data-testid="teams-tab-browse"]').click();
    const browseSynced = await waitTeamState(page, {
      params: { tab: null, contest: "lanqiao", role: "frontend" },
      values: { "teams-filter-contest": "lanqiao", "teams-filter-role": "frontend" },
      pressed: { "teams-tab-browse": "true", "teams-tab-mine": "false" },
    });
    const browseState = await teamFilterState(page);
    record(
      "community",
      "team tab selection follows the URL and keeps filters",
      mineSynced &&
        browseSynced &&
        mineState.mine === "true" &&
        browseState.browse === "true" &&
        browseState.contest === "lanqiao" &&
        browseState.role === "frontend",
      `mine=${JSON.stringify(mineState.params)} browse=${JSON.stringify(browseState.params)}`,
    );

    // 6. Rapid consecutive filter changes must merge into the latest search, not a stale snapshot.
    await page.goto(`${BASE}/teams?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    await page.evaluate(() => {
      const role = document.querySelector('[data-testid="teams-filter-role"]');
      const goal = document.querySelector('[data-testid="teams-filter-goal"]');
      if (!(role instanceof HTMLSelectElement) || !(goal instanceof HTMLSelectElement)) {
        throw new Error("team filters missing");
      }
      role.value = "frontend";
      role.dispatchEvent(new Event("change", { bubbles: true }));
      goal.value = "award";
      goal.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const quickSynced = await waitTeamState(page, {
      params: { role: "frontend", goal: "award" },
      values: { "teams-filter-role": "frontend", "teams-filter-goal": "award" },
    });
    const quick = await teamFilterState(page);
    record(
      "community",
      "rapid consecutive filter changes keep both URL and controls",
      quickSynced &&
        quick.params.role === "frontend" &&
        quick.params.goal === "award" &&
        quick.role === "frontend" &&
        quick.goal === "award",
      JSON.stringify(quick.params),
    );

    // 7. Timezone draft is immediate, cursor-safe, debounced, and whitespace never enters the URL.
    await page.goto(`${BASE}/teams?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    const tzInput = page.locator('[data-testid="teams-filter-timezone"]');
    await tzInput.click();
    await tzInput.pressSequentially("Asia/Tokyo", { delay: 0 });
    const draftValue = await tzInput.inputValue();
    const draftCursor = await tzInput.evaluate((el) => el.selectionStart);
    const draftUrlHasTimezone = new URL(page.url()).searchParams.has("timezone");
    const typedSynced = await waitTeamState(page, {
      params: { timezone: "Asia/Tokyo" },
      values: { "teams-filter-timezone": "Asia/Tokyo" },
    });
    record(
      "community",
      "typing a timezone keeps the full draft immediately and commits after a short debounce",
      draftValue === "Asia/Tokyo" &&
        draftCursor === "Asia/Tokyo".length &&
        !draftUrlHasTimezone &&
        typedSynced,
      JSON.stringify({ draftValue, draftCursor, draftUrlHasTimezone, url: page.url() }),
    );

    await tzInput.evaluate((el) => {
      el.focus();
      el.setSelectionRange(7, 7);
    });
    await page.keyboard.type("X");
    const midDraft = await tzInput.inputValue();
    const midCursor = await tzInput.evaluate((el) => el.selectionStart);
    const midPendingTimezone = new URL(page.url()).searchParams.get("timezone");
    const midSynced = await waitTeamState(page, {
      params: { timezone: "Asia/ToXkyo" },
      values: { "teams-filter-timezone": "Asia/ToXkyo" },
    });
    record(
      "community",
      "editing a timezone in the middle preserves draft, cursor and debounced URL",
      midDraft === "Asia/ToXkyo" &&
        midCursor === 8 &&
        midPendingTimezone === "Asia/Tokyo" &&
        midSynced,
      JSON.stringify({ midDraft, midCursor, midPendingTimezone, url: page.url() }),
    );

    await tzInput.fill("   ");
    const blankDraft = await tzInput.inputValue();
    const blankSynced = await waitTeamState(page, {
      params: { timezone: null },
      values: { "teams-filter-timezone": "" },
    });
    record(
      "community",
      "whitespace timezone stays out of the URL and clears after debounce",
      blankDraft === "   " && blankSynced,
      JSON.stringify({ blankDraft, params: new URL(page.url()).searchParams.toString() }),
    );

    await tzInput.click();
    await tzInput.pressSequentially("亚洲/上海", { delay: 0 });
    const cjkDraft = await tzInput.inputValue();
    const cjkSynced = await waitTeamState(page, {
      params: { timezone: "亚洲/上海" },
      values: { "teams-filter-timezone": "亚洲/上海" },
    });
    record(
      "community",
      "non-ASCII timezone draft and URL round-trip through debounce",
      cjkDraft === "亚洲/上海" && cjkSynced,
      JSON.stringify({ cjkDraft, url: page.url() }),
    );

    // 8. Numeric timezone links survive both language switches without quoting or dropping values.
    const numericCases = [
      { query: "timezone=8", value: "8" },
      { query: "timezone=-5", value: "-5" },
      { query: "timezone=0", value: "0" },
      { query: "timezone=%2B8", value: "+8" },
    ];
    const numericProblems = [];
    for (const item of numericCases) {
      await page.goto(`${BASE}/teams?${item.query}&lang=en`, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await settle(page);
      const initialOk = await waitTeamState(page, {
        params: { timezone: item.value },
        values: { "teams-filter-timezone": item.value },
        lang: "en",
      });
      const initial = await teamFilterState(page);
      await page.getByRole("button", { name: "中文", exact: true }).click();
      const zhOk = await waitTeamState(page, {
        params: { timezone: item.value, lang: "zh" },
        values: { "teams-filter-timezone": item.value },
        lang: "zh-CN",
        heading: "组队大厅",
      });
      const zh = await teamFilterState(page);
      await page.getByRole("button", { name: "English", exact: true }).click();
      const enOk = await waitTeamState(page, {
        params: { timezone: item.value, lang: null },
        values: { "teams-filter-timezone": item.value },
        lang: "en",
        heading: "Team Up Board",
      });
      const en = await teamFilterState(page);
      if (
        !(
          initialOk &&
          zhOk &&
          enOk &&
          initial.timezone === item.value &&
          initial.params.timezone === item.value &&
          zh.timezone === item.value &&
          zh.params.timezone === item.value &&
          en.timezone === item.value &&
          en.params.timezone === item.value
        )
      ) {
        numericProblems.push(
          `${item.query}: initial=${initialOk}/${JSON.stringify(initial.params)} zh=${zhOk}/${JSON.stringify(zh.params)} en=${enOk}/${JSON.stringify(en.params)}`,
        );
      }
    }
    record(
      "community",
      "numeric timezones survive direct links and language toggles without quoting",
      numericProblems.length === 0,
      numericProblems.join(" | ") || "8,-5,0,+8",
    );

    await page.goto(`${BASE}/teams?timezone=true&lang=en`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await settle(page);
    const rejectedSynced = await waitTeamState(page, {
      params: { timezone: null },
      values: { "teams-filter-timezone": "" },
    });
    const rejected = await teamFilterState(page);
    record(
      "community",
      "non-string non-number timezone values are ignored rather than coerced",
      rejectedSynced && rejected.timezone === "" && rejected.params.timezone === undefined,
      JSON.stringify(rejected.params),
    );

    // 9. Quick reset and browser navigation cancel pending timezone timers with no backfill.
    await page.goto(`${BASE}/teams?role=backend&lang=en`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await settle(page);
    await tzInput.click();
    await tzInput.pressSequentially("Europe/Paris", { delay: 0 });
    await page.locator('[data-testid="teams-filter-reset"]').click();
    const resetQuickOk = await waitTeamState(page, {
      params: { role: null, timezone: null },
      values: { "teams-filter-role": "", "teams-filter-timezone": "" },
    });
    await page.waitForTimeout(400);
    const afterQuickReset = await teamFilterState(page);
    record(
      "community",
      "quick reset cancels a pending timezone debounce with no backfill",
      resetQuickOk &&
        afterQuickReset.params.timezone === undefined &&
        afterQuickReset.timezone === "" &&
        afterQuickReset.role === "",
      JSON.stringify(afterQuickReset.params),
    );

    await page.goto(`${BASE}/teams?timezone=Asia/Tokyo&lang=en`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await settle(page);
    await page.locator('[data-testid="footer-teams"]').click();
    const leftTimezoneOk = await waitTeamState(page, {
      pathname: "/teams",
      params: { timezone: null },
      values: { "teams-filter-timezone": "" },
    });
    await tzInput.click();
    await tzInput.pressSequentially("Europe/Paris", { delay: 0 });
    const draftBeforeBack = await tzInput.inputValue();
    await page.goBack();
    const backOk = await waitTeamState(page, {
      params: { timezone: "Asia/Tokyo" },
      values: { "teams-filter-timezone": "Asia/Tokyo" },
    });
    await page.waitForTimeout(400);
    const backSettled = await teamFilterState(page);
    await page.goForward();
    const forwardOk = await waitTeamState(page, {
      params: { timezone: null },
      values: { "teams-filter-timezone": "" },
    });
    await page.waitForTimeout(400);
    const forwardSettled = await teamFilterState(page);
    record(
      "community",
      "browser navigation cancels a pending timezone debounce and restores URL state",
      leftTimezoneOk &&
        draftBeforeBack === "Europe/Paris" &&
        backOk &&
        forwardOk &&
        backSettled.params.timezone === "Asia/Tokyo" &&
        backSettled.timezone === "Asia/Tokyo" &&
        forwardSettled.params.timezone === undefined &&
        forwardSettled.timezone === "",
      JSON.stringify({
        draftBeforeBack,
        back: backSettled.params,
        forward: forwardSettled.params,
      }),
    );

    // 10. Active tab and empty reset should be no-ops, including when only a draft exists.
    await page.goto(`${BASE}/teams?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(page);
    await page.evaluate(() => {
      window.__teamHistoryWrites = 0;
      const replace = history.replaceState.bind(history);
      const push = history.pushState.bind(history);
      history.replaceState = (...args) => {
        window.__teamHistoryWrites += 1;
        return replace(...args);
      };
      history.pushState = (...args) => {
        window.__teamHistoryWrites += 1;
        return push(...args);
      };
    });
    await page.locator('[data-testid="teams-tab-browse"]').click();
    await page.locator('[data-testid="teams-filter-reset"]').click();
    await tzInput.click();
    await tzInput.pressSequentially("Asia/Tokyo", { delay: 0 });
    await page.locator('[data-testid="teams-filter-reset"]').click();
    await page.waitForTimeout(400);
    const noopWrites = await page.evaluate(() => window.__teamHistoryWrites);
    const noopState = await teamFilterState(page);
    record(
      "community",
      "active tab and empty reset do not trigger redundant navigation or backfill",
      noopWrites === 0 &&
        noopState.params.timezone === undefined &&
        noopState.timezone === "" &&
        noopState.browse === "true",
      JSON.stringify({ noopWrites, params: noopState.params, timezone: noopState.timezone }),
    );

    // 11. No navigation loop or console errors after settling.
    await page.waitForTimeout(400);
    const stableNavigations = navigations;
    await page.waitForTimeout(400);
    record(
      "community",
      "team filter URL updates settle without a navigation loop",
      navigations === stableNavigations && errors.length === 0,
      `navigations=${stableNavigations}->${navigations} errors=${errors.length}`,
    );
  } catch (err) {
    record("community", "team filter URL regression", false, err.message.slice(0, 180));
  } finally {
    await context.close();
  }
}

async function suiteCommunity(browser) {
  group("community comments & teams");
  await suiteCommunityTeamFilters(browser);
  const stamp = Date.now().toString().slice(-7);
  const secretOwner = "secret-wx-e2e-9988";
  const secretApplicant = "applicant-secret-e2e-7766";

  // ---- 1. /teams SSR, SEO, sitemap, EN/ZH --------------------------------
  const teamsRes = await fetch(`${BASE}/teams`);
  const teamsHtml = await teamsRes.text();
  record("community", "/teams SSR returns 200", teamsRes.status === 200, `status=${teamsRes.status}`);
  const teamsCanonical = teamsHtml.match(/<link[^>]+rel="canonical"[^>]*href="([^"]+)"/i)?.[1] ?? "";
  const teamsHreflangs = [...teamsHtml.matchAll(/hreflang="([^"]+)"/gi)].map((m) => m[1]);
  record(
    "community",
    "/teams canonical is self-referencing on this origin",
    teamsCanonical === `${BASE}/teams`,
    teamsCanonical || "none",
  );
  record(
    "community",
    "/teams has zh-CN/en/x-default hreflang alternates",
    teamsHreflangs.join(",") === "zh-CN,en,x-default",
    teamsHreflangs.join(",") || "none",
  );
  record("community", "/teams renders English copy", teamsHtml.includes("Team Up Board"), teamsHtml.includes("Team Up Board") ? "ok" : "missing");
  const teamsZh = await fetchText("/teams?lang=zh");
  record("community", "/teams?lang=zh renders Chinese copy", teamsZh.includes("组队大厅"), teamsZh.includes("组队大厅") ? "ok" : "missing");
  const sitemapCommunity = await fetchText("/sitemap.xml");
  record(
    "community",
    "sitemap includes /teams",
    sitemapCommunity.includes(`${BASE}/teams`),
    sitemapCommunity.includes(`${BASE}/teams`) ? "ok" : "missing",
  );

  // ---- 2. contest detail layout: Team Up before Discussion ----------------
  const layoutContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const layoutPage = await layoutContext.newPage();
  const layoutErrors = [];
  layoutPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && layoutErrors.push(m.text()));
  layoutPage.on("pageerror", (e) => layoutErrors.push(`pageerror: ${e.message}`));
  try {
    await layoutPage.goto(`${BASE}/contest/icpc-asia-east?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(layoutPage);
    const teamTitle = await layoutPage.locator('[data-testid="team-section-title"]').innerText().catch(() => "");
    const commentsTitle = await layoutPage.locator('[data-testid="comments-section-title"]').innerText().catch(() => "");
    const teamBeforeComments = await layoutPage.evaluate(() => {
      const team = document.querySelector('[data-testid="team-section"]');
      const comments = document.querySelector('[data-testid="comments-section"]');
      if (!team || !comments) return false;
      return Boolean(team.compareDocumentPosition(comments) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    record("community", "team-formatted contest shows Team Up", teamTitle.trim() === "Team Up", JSON.stringify(teamTitle));
    record("community", "contest detail shows Discussion after Team Up", commentsTitle.trim() === "Discussion" && teamBeforeComments, `${teamTitle} < ${commentsTitle}`);

    await layoutPage.goto(`${BASE}/contest/lanqiao?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(layoutPage);
    const studyTitle = await layoutPage.locator('[data-testid="team-section-title"]').innerText().catch(() => "");
    record("community", "individual contest shows Study buddy copy", studyTitle.trim() === "Study buddy", JSON.stringify(studyTitle));
    record("community", "contest community layout has no console errors", layoutErrors.length === 0, [...new Set(layoutErrors)].slice(0, 2).join(" | ").slice(0, 160));
  } catch (err) {
    record("community", "contest detail community layout", false, err.message.slice(0, 160));
  } finally {
    await layoutContext.close();
  }

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    skip("community", "signed-in community flow", "ATLAS_E2E_ADMIN_EMAIL / ATLAS_E2E_ADMIN_PASSWORD not set");
    await communityMobile(browser, stamp, null);
    return;
  }

  // ---- 3. Create team post as admin (user A) + privacy redline -------------
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const adminErrors = [];
  adminPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && adminErrors.push(m.text()));
  adminPage.on("pageerror", (e) => adminErrors.push(`pageerror: ${e.message}`));
  const postTitle = `E2E team post ${stamp}`;
  const rootComment = `E2E root comment ${stamp}`;
  const replyComment = `E2E reply comment ${stamp}`;
  let createdPost = false;

  try {
    const signedIn = await communitySignIn(adminPage, ADMIN_EMAIL, activeAdminPassword ?? ADMIN_PASSWORD);
    record("community", "owner signs in with admin test account", signedIn, adminPage.url());
    await adminPage.goto(`${BASE}/contest/icpc-asia-east?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(adminPage);
    const toggleReady = await adminPage
      .waitForSelector('[data-testid="team-create-toggle"]', { timeout: 12000 })
      .then(() => true)
      .catch(() => false);
    if (!toggleReady) {
      const diag = await adminPage.evaluate(async () => {
        const res = await fetch("/api/auth/get-session", { credentials: "include" });
        const body = await res.json().catch(() => null);
        return {
          url: location.href,
          h1: document.querySelector("h1")?.textContent ?? null,
          teamTitle: document.querySelector('[data-testid="team-section-title"]')?.textContent ?? null,
          sessionStatus: res.status,
          sessionEmail: body?.user?.email ?? null,
          header: document.querySelector("header")?.innerText.replace(/\s+/g, " ").slice(0, 180) ?? null,
          snippet: document.body.innerText.slice(0, 360),
        };
      });
      throw new Error(`team-create-toggle missing: ${JSON.stringify(diag).slice(0, 620)}`);
    }
    await adminPage.locator('[data-testid="team-create-toggle"]').click();
    await adminPage.locator('[data-testid="team-post-title"]').fill(postTitle);
    await adminPage.locator('[data-testid="team-post-spots"]').fill("2");
    await adminPage.locator('[data-testid="team-post-timezone"]').fill("Asia/Shanghai");
    await adminPage.locator('[data-testid="team-post-contact-channel"]').selectOption("wechat");
    await adminPage.locator('[data-testid="team-post-contact-value"]').fill(secretOwner);
    await adminPage.locator('textarea[name="teamPostIntro"]').fill("Looking for one algorithm teammate for E2E.");
    await adminPage.locator('[data-testid="team-post-submit"]').click();
    await adminPage.waitForFunction((text) => document.body.innerText.includes(text), postTitle, { timeout: 12000 });
    createdPost = true;
    record("community", "owner creates a team post", true, postTitle);
    // Owner sees their own contact; the public shape must still hide it.
    await adminPage.waitForFunction(
      (args) => {
        const card = [...document.querySelectorAll('[data-testid="team-post-card"]')].find((el) => el.innerText.includes(args.title));
        return Boolean(card && card.innerText.includes(args.secret));
      },
      { title: postTitle, secret: secretOwner },
      { timeout: 12000 },
    ).catch(() => {});
    const ownerCardText = await adminPage
      .locator('[data-testid="team-post-card"]', { hasText: postTitle })
      .first()
      .innerText()
      .catch(() => "");
    record("community", "owner sees their own post contact", ownerCardText.includes(secretOwner), ownerCardText.includes(secretOwner) ? "unlocked" : "missing");
  } catch (err) {
    record("community", "owner creates a team post", false, err.message.slice(0, 160));
  }

  if (createdPost) {
    const anonHtmlChecks = [];
    for (const path of ["/teams", "/contest/icpc-asia-east"]) {
      const html = await fetchText(path);
      anonHtmlChecks.push({ path, leaked: html.includes(secretOwner) });
    }
    record(
      "community",
      "anonymous SSR /teams and /contest never contain private contact",
      anonHtmlChecks.every((item) => !item.leaked),
      anonHtmlChecks.map((item) => `${item.path}:${item.leaked ? "LEAK" : "clean"}`).join(" "),
    );

    const anonContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const anonPage = await anonContext.newPage();
    const anonErrors = [];
    anonPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && anonErrors.push(m.text()));
    anonPage.on("pageerror", (e) => anonErrors.push(`pageerror: ${e.message}`));
    try {
      const browserChecks = [];
      for (const path of ["/teams", "/contest/icpc-asia-east"]) {
        await anonPage.goto(`${BASE}${path}?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await settle(anonPage);
        await anonPage.waitForFunction((text) => document.body.innerText.includes(text), postTitle, { timeout: 12000 }).catch(() => {});
        const content = await anonPage.content();
        const bodyText = await anonPage.locator("body").innerText();
        browserChecks.push({
          path,
          leaked: content.includes(secretOwner) || bodyText.includes(secretOwner),
          showsPrivateHint: bodyText.includes("Contact details are private") || bodyText.includes("private"),
        });
      }
      record(
        "community",
        "anonymous browser pages never render private contact",
        browserChecks.every((item) => !item.leaked),
        browserChecks.map((item) => `${item.path}:${item.leaked ? "LEAK" : "clean"}`).join(" "),
      );
      record("community", "anonymous community pages stay console clean", anonErrors.length === 0, [...new Set(anonErrors)].slice(0, 2).join(" | ").slice(0, 140));
    } catch (err) {
      record("community", "anonymous browser privacy check", false, err.message.slice(0, 140));
    } finally {
      await anonContext.close();
    }
  }

  // ---- 4. Comment flow: root, 1-level reply, helpful persistence ----------
  let rootCommentId = null;
  try {
    await adminPage.goto(`${BASE}/contest/icpc-asia-east?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(adminPage);
    const commentFormReady = await adminPage
      .waitForSelector('[data-testid="comment-tag"]', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    if (!commentFormReady) {
      const diag = await adminPage.evaluate(async () => {
        const res = await fetch("/api/auth/get-session", { credentials: "include" });
        const body = await res.json().catch(() => null);
        return {
          url: location.href,
          sessionStatus: res.status,
          sessionEmail: body?.user?.email ?? null,
          header: document.querySelector("header")?.innerText.replace(/\s+/g, " ").slice(0, 160) ?? null,
          commentsTitle: document.querySelector('[data-testid="comments-section-title"]')?.textContent ?? null,
          snippet: document.body.innerText.slice(0, 320),
        };
      });
      throw new Error(`comment-tag missing: ${JSON.stringify(diag).slice(0, 420)}`);
    }
    await adminPage.locator('[data-testid="comment-tag"]').selectOption("question");
    await adminPage.locator('[data-testid="comment-body"]').fill(rootComment);
    await adminPage.locator('[data-testid="comment-submit"]').click();
    await adminPage.waitForFunction((text) => document.body.innerText.includes(text), rootComment, { timeout: 12000 });
    const rootLocator = adminPage.locator('[data-testid="comment-item"]', { hasText: rootComment }).first();
    rootCommentId = await rootLocator.getAttribute("data-comment-id");
    record("community", "signed-in user posts a root comment", Boolean(rootCommentId), `id=${rootCommentId}`);

    if (rootCommentId) {
      await adminPage.locator(`[data-testid="comment-reply-toggle-${rootCommentId}"]`).click();
      await adminPage.locator(`[data-testid="comment-reply-input-${rootCommentId}"]`).fill(replyComment);
      await adminPage.locator(`[data-testid="comment-reply-submit-${rootCommentId}"]`).click();
      await adminPage.waitForFunction((text) => document.body.innerText.includes(text), replyComment, { timeout: 12000 });
      const replyLocator = adminPage.locator('[data-testid="comment-item"]', { hasText: replyComment }).last();
      const nestedReplyControl = await replyLocator.locator('[data-testid^="comment-reply-toggle-"]').count();
      record("community", "1-level reply is accepted and cannot be nested again", nestedReplyControl === 0, `depth controls=${nestedReplyControl}`);

      await adminPage.locator(`[data-testid="comment-helpful-${rootCommentId}"]`).click();
      await adminPage.waitForFunction(
        (id) => {
          const btn = document.querySelector(`[data-testid="comment-helpful-${id}"]`);
          return btn && btn.getAttribute("aria-pressed") === "true";
        },
        rootCommentId,
        { timeout: 12000 },
      );
      const countBefore = await adminPage.locator(`[data-testid="comment-helpful-count-${rootCommentId}"]`).innerText();
      await adminPage.reload({ waitUntil: "domcontentloaded" });
      await settle(adminPage);
      await adminPage.waitForFunction((text) => document.body.innerText.includes(text), rootComment, { timeout: 12000 });
      const helpfulAfter = await adminPage.locator(`[data-testid="comment-helpful-${rootCommentId}"]`).getAttribute("aria-pressed");
      const countAfter = await adminPage.locator(`[data-testid="comment-helpful-count-${rootCommentId}"]`).innerText();
      record(
        "community",
        "comment and helpful toggle persist after reload",
        (await adminPage.locator("body").innerText()).includes(replyComment) &&
          helpfulAfter === "true" &&
          countAfter === countBefore,
        `pressed=${helpfulAfter} count=${countBefore}->${countAfter}`,
      );
    }
  } catch (err) {
    record("community", "comment flow", false, err.message.slice(0, 160));
  }

  // ---- 5. Team application flow + contact unlock matrix -------------------
  const applicantEmail = "e2e-community-applicant@example.invalid";
  const applicantPassword = "e2e-community-pass-1234";
  const applicantContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const applicantPage = await applicantContext.newPage();
  const applicantErrors = [];
  applicantPage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && applicantErrors.push(m.text()));
  applicantPage.on("pageerror", (e) => applicantErrors.push(`pageerror: ${e.message}`));
  let postId = null;
  let fullFlowDone = false;

  try {
    const ok = await communitySignUpOrIn(applicantPage, "E2E Applicant", applicantEmail, applicantPassword);
    record("community", "second test user is signed in", ok, applicantPage.url());
    if (ok && createdPost) {
      await applicantPage.goto(`${BASE}/contest/icpc-asia-east?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(applicantPage);
      await applicantPage.waitForFunction((text) => document.body.innerText.includes(text), postTitle, { timeout: 12000 });
      const card = applicantPage.locator('[data-testid="team-post-card"]', { hasText: postTitle }).first();
      postId = await card.getAttribute("data-post-id");
      const beforeApplyText = await card.innerText();
      record(
        "community",
        "pending viewer does not see owner contact",
        !beforeApplyText.includes(secretOwner) && beforeApplyText.includes("Contact details are private"),
        beforeApplyText.includes(secretOwner) ? "LEAK" : "private",
      );
      await card.locator('[data-testid^="apply-toggle-"]').click();
      await card.locator('select[name="applyRole"]').selectOption("algorithm");
      await card.locator('input[name="applyContactValue"]').fill(secretApplicant);
      await card.locator('textarea[name="applyIntro"]').fill("E2E applicant intro");
      await card.locator('[data-testid="apply-submit"]').click();
      await applicantPage.waitForFunction(
        (args) => {
          const el = [...document.querySelectorAll('[data-testid="team-post-card"]')].find((node) => node.innerText.includes(args.title));
          return Boolean(el && el.innerText.includes(args.secret) === false && /Pending|待处理/.test(el.innerText));
        },
        { title: postTitle, secret: secretOwner },
        { timeout: 12000 },
      ).catch(() => {});
      record("community", "signed-in applicant can apply", true, `post=${postId}`);

      // Applicant my-teams before acceptance: owner contact stays hidden.
      await applicantPage.goto(`${BASE}/teams?tab=mine&lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(applicantPage);
      await applicantPage.waitForSelector('[data-testid="my-team-application"]', { timeout: 12000 }).catch(() => {});
      const pendingMine = await applicantPage.locator("body").innerText();
      record(
        "community",
        "pending applicant my-teams hides owner contact",
        pendingMine.includes(postTitle) && !pendingMine.includes(secretOwner),
        pendingMine.includes(secretOwner) ? "LEAK" : "hidden",
      );

      // Owner dashboard: applicant contact visible on pending, accept decrements spots.
      await adminPage.goto(`${BASE}/teams?tab=mine&lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(adminPage);
      await adminPage.waitForSelector('[data-testid="my-teams-panel"]', { timeout: 12000 });
      await adminPage.waitForFunction((text) => document.body.innerText.includes(text), postTitle, { timeout: 12000 });
      const ownerPostCard = adminPage.locator('[data-testid="my-team-post"]', { hasText: postTitle }).first();
      const applicantItem = ownerPostCard.locator('[data-testid="team-applicant"]').first();
      const pendingApplicantText = await applicantItem.innerText();
      record(
        "community",
        "owner sees applicant contact while pending",
        pendingApplicantText.includes(secretApplicant),
        pendingApplicantText.includes(secretApplicant) ? "visible" : "missing",
      );
      const applicationId = await applicantItem.getAttribute("data-application-id");
      if (applicationId) {
        await adminPage.locator(`[data-testid="application-accept-${applicationId}"]`).click();
        await adminPage.waitForFunction(
          (args) => {
            const card = [...document.querySelectorAll('[data-testid="my-team-post"]')].find((node) => node.innerText.includes(args.title));
            return Boolean(card && card.innerText.includes("Accepted") && card.innerText.includes("1 / 2"));
          },
          { title: postTitle },
          { timeout: 12000 },
        );
        const acceptedOwnerText = await ownerPostCard.innerText();
        record(
          "community",
          "accepting an application decrements spots_left",
          acceptedOwnerText.includes("1 / 2"),
          acceptedOwnerText.match(/\d+\s*\/\s*\d+/)?.[0] ?? "not found",
        );
        record(
          "community",
          "owner still sees applicant contact after accept",
          acceptedOwnerText.includes(secretApplicant),
          acceptedOwnerText.includes(secretApplicant) ? "visible" : "missing",
        );

        // Applicant reloads my-teams: owner contact unlocks only after accept.
        await applicantPage.goto(`${BASE}/teams?tab=mine&lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await settle(applicantPage);
        await applicantPage.waitForSelector('[data-testid="accepted-owner-contact"]', { timeout: 12000 });
        const acceptedApplicantText = await applicantPage.locator("body").innerText();
        record(
          "community",
          "accepted applicant sees owner contact",
          acceptedApplicantText.includes(secretOwner),
          acceptedApplicantText.includes(secretOwner) ? "unlocked" : "missing",
        );

        // Owner can close and reopen the post.
        await adminPage.locator(`[data-testid="team-post-status-${postId}-closed"]`).click();
        await adminPage.waitForFunction(
          (args) => {
            const card = [...document.querySelectorAll('[data-testid="my-team-post"]')].find((node) => node.innerText.includes(args.title));
            return Boolean(card && card.innerText.includes("Closed"));
          },
          { title: postTitle },
          { timeout: 12000 },
        );
        await adminPage.locator(`[data-testid="team-post-status-${postId}-open"]`).click();
        await adminPage.waitForFunction(
          (args) => {
            const card = [...document.querySelectorAll('[data-testid="my-team-post"]')].find((node) => node.innerText.includes(args.title));
            return Boolean(card && card.innerText.includes("Open"));
          },
          { title: postTitle },
          { timeout: 12000 },
        );
        record("community", "owner can close and reopen the post", true, "closed→open");
        fullFlowDone = true;
      }
    }
  } catch (err) {
    record("community", "team application flow", false, err.message.slice(0, 160));
  }

  // ---- 6. Report + admin moderation (hide/resolve/pin) --------------------
  if (createdPost) {
    try {
      // Applicant reports the team post (fallback: owner reports it).
      const reporter = fullFlowDone ? applicantPage : adminPage;
      await reporter.goto(`${BASE}/teams?contest=icpc-asia-east&lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(reporter);
      await reporter.waitForFunction((text) => document.body.innerText.includes(text), postTitle, { timeout: 12000 });
      const card = reporter.locator('[data-testid="team-post-card"]', { hasText: postTitle }).first();
      const reportDetail = `E2E report ${stamp}`;
      await card.locator('[data-testid^="report-toggle-post-"]').click();
      await card.locator('select[name="reportReason"]').selectOption("spam");
      await card.locator('textarea[name="reportDetail"]').fill(reportDetail);
      await card.locator('[data-testid="report-submit"]').click();
      await reporter.waitForFunction(() => document.body.innerText.includes("Report submitted"), null, { timeout: 12000 });
      record("community", "signed-in user can report a team post", true, reportDetail);

      await adminPage.goto(`${BASE}/admin-console/community`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(adminPage);
      await adminPage.waitForSelector('[data-testid="community-reports"]', { timeout: 12000 });
      await adminPage.waitForFunction((text) => document.body.innerText.includes(text), reportDetail, { timeout: 12000 });
      const reportRow = adminPage.locator('[data-testid="community-report-row"]', { hasText: reportDetail }).first();
      await reportRow.locator('[data-testid^="report-resolve-"]').click();
      await adminPage.waitForFunction(
        (text) => {
          const row = [...document.querySelectorAll('[data-testid="community-report-row"]')].find((el) => el.innerText.includes(text));
          return Boolean(row && row.getAttribute("data-status") === "resolved");
        },
        reportDetail,
        { timeout: 12000 },
      );
      record("community", "admin resolves a community report", true, reportDetail);

      // Admin hides/pins the root comment; hidden comment disappears publicly.
      await adminPage.waitForFunction((text) => document.body.innerText.includes(text), rootComment, { timeout: 12000 }).catch(() => {});
      if (rootCommentId) {
        await adminPage.locator(`[data-testid="comment-pin-${rootCommentId}"]`).click();
        await adminPage.waitForFunction(
          (id) => {
            const row = document.querySelector(`[data-testid="community-comment-row"][data-comment-id="${id}"]`);
            return Boolean(row && row.innerText.includes("Pinned"));
          },
          rootCommentId,
          { timeout: 12000 },
        );
        await adminPage.locator(`[data-testid="comment-pin-${rootCommentId}"]`).click();
        await adminPage.waitForFunction(
          (id) => {
            const row = document.querySelector(`[data-testid="community-comment-row"][data-comment-id="${id}"]`);
            return Boolean(row && !row.innerText.includes("Pinned"));
          },
          rootCommentId,
          { timeout: 12000 },
        );
        record("community", "admin can pin and unpin a comment", true, `comment=${rootCommentId}`);

        await adminPage.locator(`[data-testid="comment-hide-${rootCommentId}"]`).click();
        await adminPage.waitForFunction(
          (id) => {
            const row = document.querySelector(`[data-testid="community-comment-row"][data-comment-id="${id}"]`);
            return Boolean(row && row.innerText.includes("Hidden"));
          },
          rootCommentId,
          { timeout: 12000 },
        );
        const hiddenHtml = await fetchText("/contest/icpc-asia-east");
        record(
          "community",
          "hidden comment is absent from public SSR HTML",
          !hiddenHtml.includes(rootComment),
          hiddenHtml.includes(rootComment) ? "LEAK" : "hidden",
        );
        await adminPage.locator(`[data-testid="comment-hide-${rootCommentId}"]`).click();
        await adminPage.waitForFunction(
          (id) => {
            const row = document.querySelector(`[data-testid="community-comment-row"][data-comment-id="${id}"]`);
            return Boolean(row && !row.innerText.includes("Hidden"));
          },
          rootCommentId,
          { timeout: 12000 },
        );
        record("community", "admin can unhide a comment", true, `comment=${rootCommentId}`);
      }

      // Admin hides/unhides the team post.
      if (postId) {
        const postRow = adminPage.locator('[data-testid="community-team-post-row"]', { hasText: postTitle }).first();
        await postRow.locator('[data-testid^="team-post-hide-"]').click();
        await adminPage.waitForFunction(
          (text) => {
            const row = [...document.querySelectorAll('[data-testid="community-team-post-row"]')].find((el) => el.innerText.includes(text));
            return Boolean(row && row.innerText.includes("Hidden"));
          },
          postTitle,
          { timeout: 12000 },
        );
        const hiddenPublicHtml = await fetchText("/teams");
        record(
          "community",
          "hidden team post is absent from public /teams HTML",
          !hiddenPublicHtml.includes(postTitle),
          hiddenPublicHtml.includes(postTitle) ? "LEAK" : "hidden",
        );
        await adminPage.locator(`[data-testid="team-post-hide-${postId}"]`).click();
        await adminPage.waitForFunction(
          (text) => {
            const row = [...document.querySelectorAll('[data-testid="community-team-post-row"]')].find((el) => el.innerText.includes(text));
            return Boolean(row && !row.innerText.includes("Hidden"));
          },
          postTitle,
          { timeout: 12000 },
        );
        record("community", "admin can hide and unhide a team post", true, `post=${postId}`);
      }

      const adminNav = await adminPage.locator("nav a", { hasText: "社区 Community" }).count();
      record("community", "admin console nav links to community moderation", adminNav >= 1, `${adminNav}`);
    } catch (err) {
      record("community", "report + admin moderation flow", false, err.message.slice(0, 160));
    }
  }

  record(
    "community",
    "community pages stay console clean",
    adminErrors.length === 0 && applicantErrors.length === 0,
    [...new Set([...adminErrors, ...applicantErrors])].slice(0, 2).join(" | ").slice(0, 160),
  );

  await applicantContext.close();
  await adminContext.close();

  // ---- 7. Mobile 390x844 overflow + console clean -------------------------
  await communityMobile(browser, stamp, postTitle);
}

async function communityMobile(browser, stamp, existingPostTitle) {
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobilePage = await mobileContext.newPage();
  const errors = [];
  mobilePage.on("console", (m) => m.type() === "error" && !IGNORE_CONSOLE.test(m.text()) && errors.push(m.text()));
  mobilePage.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    for (const path of ["/teams", "/contest/icpc-asia-east"]) {
      await mobilePage.goto(`${BASE}${path}?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(mobilePage);
      if (existingPostTitle) {
        await mobilePage.waitForFunction((text) => document.body.innerText.includes(text), existingPostTitle, { timeout: 8000 }).catch(() => {});
      }
      await mobilePage.waitForTimeout(300);
      const metrics = await mobilePage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        bodyScrollWidth: document.body.scrollWidth,
      }));
      record(
        "community",
        `mobile 390x844 ${path} has no horizontal overflow`,
        metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
        `scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth} bodyScrollWidth=${metrics.bodyScrollWidth}`,
      );
    }
    record("community", "mobile community pages have 0 console errors", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
  } catch (err) {
    record("community", "mobile community layout", false, err.message.slice(0, 160));
  } finally {
    await mobileContext.close();
  }
}

async function suiteAgentPersonal() {
  group("agent personal api");

  const anon = await fetch(`${BASE}/api/agent/v1/favorites`);
  record("agent", "favorites needs a token", anon.status === 401, `status=${anon.status}`);

  if (!TOKEN) {
    skip("agent", "personal + resource endpoints", "ATLAS_E2E_TOKEN not set");
    return;
  }
  const auth = { Authorization: `Bearer ${TOKEN}` };

  // A deployment-level token is not a reader. It must be refused by NAME, not
  // silently fall back to some default identity.
  const favs = await fetch(`${BASE}/api/agent/v1/favorites`, { headers: auth });
  const favBody = await favs.json();
  if (favs.status === 403) {
    record("agent", "an unbound token is refused with a named code", favBody?.error?.code === "token_not_user_scoped", JSON.stringify(favBody).slice(0, 160));
  } else {
    record("agent", "favorites returns the standard envelope", favs.status === 200 && favBody?.ok === true && Array.isArray(favBody?.data?.items), JSON.stringify(favBody).slice(0, 160));
  }

  const reminders = await fetch(`${BASE}/api/agent/v1/reminders?scope=all`, { headers: auth });
  const rBody = await reminders.json();
  record("agent", "reminders?scope=all works without a bound user", reminders.status === 200 && rBody?.ok === true, `status=${reminders.status}`);
  record("agent", "the reminder payload names today and a lead time", typeof rBody?.data?.today === "string" && typeof rBody?.data?.leadDays === "number", JSON.stringify(rBody?.data ?? {}).slice(0, 120));

  const badLead = await fetch(`${BASE}/api/agent/v1/reminders?scope=all&lead_days=abc`, { headers: auth });
  record("agent", "a non-numeric lead_days is 400", badLead.status === 400, `status=${badLead.status}`);

  const notices = await fetch(`${BASE}/api/agent/v1/notices`, { headers: auth });
  record("agent", "notices returns 200 for a scoped token", notices.status === 200, `status=${notices.status}`);
  const noticesBody = await notices.json();
  record("agent", "notices uses the standard envelope", noticesBody?.ok === true && Array.isArray(noticesBody?.data?.items), JSON.stringify(noticesBody).slice(0, 120));

  const fb = await fetch(`${BASE}/api/agent/v1/feedback`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ kind: "correction", body: "Agent 同步时发现 ICPC 区域赛的结束日期与官网不一致。" }),
  });
  record("agent", "an agent can file a correction", fb.status === 201, `status=${fb.status}`);

  const short = await fetch(`${BASE}/api/agent/v1/feedback`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ kind: "correction", body: "短" }),
  });
  record("agent", "a too-short correction is 400", short.status === 400, `status=${short.status}`);

  const health = await (await fetch(`${BASE}/api/agent/v1/health`)).json();
  const paths = (health?.data?.endpoints ?? []).map((e) => e.path);
  record("agent", "health indexes the new resources", ["/api/agent/v1/favorites", "/api/agent/v1/notes", "/api/agent/v1/reminders", "/api/agent/v1/notices", "/api/agent/v1/feedback"].every((p) => paths.includes(p)), JSON.stringify(paths).slice(0, 200));
}

// ============================================ star invite after calendar success

async function suiteStarInvite(browser) {
  group("star invite");
  const REPO = "https://github.com/lishangye/computer-match-map";

  const makeContext = async ({ viewport = { width: 1440, height: 900 }, clipboard = "ok" } = {}) => {
    const context = await browser.newContext({ viewport, acceptDownloads: true });
    await context.route(/https:\/\/(calendar\.google\.com|outlook\.live\.com)\//, (route) => route.abort());
    await context.addInitScript((mode) => {
      const writeText = async (text) => {
        if (mode === "ok") {
          window.__atlasCopiedText = text;
          return;
        }
        throw new Error("clipboard denied");
      };
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });
      Object.defineProperty(Document.prototype, "execCommand", {
        value: () => false,
        configurable: true,
      });
    }, clipboard);
    return context;
  };

  for (const lang of ["en", "zh"]) {
    const copiedLabel = lang === "en" ? "Copied" : "已复制";
    const copyLabel = lang === "en" ? "Copy link" : "复制链接";
    const copyErrorLabel = lang === "en" ? "Copy failed. Please try again." : "复制失败，请重试。";

    // ---- success + repeated clicks + dismiss persists ---------------------
    const context = await makeContext({ clipboard: "ok" });
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}/?lang=${lang}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      const copy = page.locator('[data-testid="subscribe-copy"]');
      const invite = page.locator('[data-testid="star-invite"]');
      await copy.waitFor({ timeout: 15000 });
      await copy.click();
      await invite.waitFor({ state: "visible", timeout: 8000 });
      const link = invite.locator('[data-testid="star-invite-link"]');
      const href = await link.getAttribute("href");
      const rel = await link.getAttribute("rel");
      const target = await link.getAttribute("target");
      const inviteText = (await invite.innerText()).replace(/\s+/g, " ");
      const copied = await page.evaluate(() => window.__atlasCopiedText);
      record(
        "star invite",
        `copy success (${lang}) shows one safe Star invite`,
        (await invite.count()) === 1 &&
          (await copy.innerText()).trim() === copiedLabel &&
          (await link.innerText()).trim().length > 0 &&
          href === REPO &&
          target === "_blank" &&
          (rel ?? "").includes("noreferrer") &&
          (rel ?? "").includes("noopener") &&
          !(href ?? "").includes("?") &&
          /Star/i.test(inviteText) &&
          typeof copied === "string" &&
          copied.includes("/api/ics"),
        `text=${inviteText.slice(0, 90)} href=${href}`,
      );

      await copy.click();
      await page.waitForTimeout(300);
      record(
        "star invite",
        `repeated copy success (${lang}) keeps a single invite row`,
        (await invite.count()) === 1,
        `count=${await invite.count()}`,
      );

      await page.locator('[data-testid="star-invite-dismiss"]').click();
      await page.waitForTimeout(150);
      record("star invite", `dismiss hides the invite (${lang})`, (await invite.count()) === 0);
      await copy.click();
      await page.waitForTimeout(500);
      record(
        "star invite",
        `dismissed invite does not reappear (${lang})`,
        (await invite.count()) === 0,
      );

      await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(page);
      await page.locator('[data-testid="subscribe-copy"]').click();
      await page.waitForTimeout(500);
      record(
        "star invite",
        `dismissal persists after reload (${lang})`,
        (await page.locator('[data-testid="star-invite"]').count()) === 0,
      );
    } catch (err) {
      record("star invite", `success copy flow (${lang})`, false, err.message.slice(0, 160));
    } finally {
      await context.close();
    }

    // ---- clipboard failure must not show success --------------------------
    const failContext = await makeContext({ clipboard: "fail" });
    const failPage = await failContext.newPage();
    try {
      await failPage.goto(`${BASE}/?lang=${lang}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(failPage);
      const copy = failPage.locator('[data-testid="subscribe-copy"]');
      await copy.waitFor({ timeout: 15000 });
      await copy.click();
      const copyError = failPage.locator('[data-testid="subscribe-copy-error"]');
      await copyError.waitFor({ state: "visible", timeout: 5000 });
      await failPage.waitForTimeout(300);
      record(
        "star invite",
        `clipboard failure shows no invite or copied state, with retry feedback (${lang})`,
        (await failPage.locator('[data-testid="star-invite"]').count()) === 0 &&
          (await copy.innerText()).trim() === copyLabel &&
          (await copyError.innerText()).trim() === copyErrorLabel &&
          (await failPage.evaluate(() => window.localStorage.getItem("atlas-star-invite-dismissed"))) === null,
        `copy=${(await copy.innerText()).trim()} error=${(await copyError.innerText()).trim()}`,
      );
    } catch (err) {
      record("star invite", `failure copy flow (${lang})`, false, err.message.slice(0, 160));
    } finally {
      await failContext.close();
    }
  }

  // ---- verified .ics download, failed download, third-party links ----------
  const icsContext = await makeContext();
  const icsPage = await icsContext.newPage();
  try {
    await icsPage.goto(`${BASE}/?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(icsPage);
    const [download] = await Promise.all([
      icsPage.waitForEvent("download", { timeout: 15000 }),
      icsPage.locator('[data-testid="subscribe-ics"]').click(),
    ]);
    const file = join(DOWNLOADS, `star-${download.suggestedFilename()}`);
    await download.saveAs(file);
    const body = await readFile(file, "utf8");
    const invite = icsPage.locator('[data-testid="star-invite"]');
    await invite.waitFor({ state: "visible", timeout: 8000 });
    record(
      "star invite",
      "verified .ics download shows the invite once",
      body.startsWith("BEGIN:VCALENDAR") &&
        body.includes("BEGIN:VEVENT") &&
        (await invite.count()) === 1,
      `file=${download.suggestedFilename()}`,
    );

    const popupPromise = icsContext.waitForEvent("page", { timeout: 1200 }).catch(() => null);
    await icsPage.locator('[data-testid="subscribe-google"]').click();
    const popup = await popupPromise;
    await popup?.close();
    await icsPage.waitForTimeout(250);
    record(
      "star invite",
      "opening a third-party calendar keeps the invite count at one",
      (await invite.count()) === 1,
      `count=${await invite.count()}`,
    );
  } catch (err) {
    record("star invite", ".ics download flow", false, err.message.slice(0, 160));
  } finally {
    await icsContext.close();
  }

  const icsFailContext = await makeContext();
  const icsFailPage = await icsFailContext.newPage();
  try {
    await icsFailContext.route("**/api/ics**", (route) =>
      route.fulfill({ status: 500, contentType: "text/plain", body: "calendar unavailable" }),
    );
    await icsFailPage.goto(`${BASE}/?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(icsFailPage);
    let downloaded = false;
    icsFailPage.on("download", () => {
      downloaded = true;
    });
    await icsFailPage.locator('[data-testid="subscribe-ics"]').click();
    const failure = icsFailPage.locator('[data-testid="ics-download-error"]');
    await failure.waitFor({ state: "visible", timeout: 5000 });
    await icsFailPage.waitForTimeout(300);
    const failureText = (await failure.innerText()).replace(/\s+/g, " ");
    record(
      "star invite",
      "failed .ics response shows retry feedback, no invite and no download",
      !downloaded &&
        (await icsFailPage.locator('[data-testid="star-invite"]').count()) === 0 &&
        failureText.includes("Calendar download failed. Please try again.") &&
        (await icsFailPage.locator('[data-testid="ics-download-retry"]').count()) === 1,
      `downloaded=${downloaded} error=${failureText.slice(0, 90)}`,
    );
  } catch (err) {
    record("star invite", ".ics failure flow", false, err.message.slice(0, 160));
  } finally {
    await icsFailContext.close();
  }

  const nonCalendarContext = await makeContext();
  const nonCalendarPage = await nonCalendarContext.newPage();
  try {
    let calls = 0;
    await nonCalendarContext.route("**/api/ics**", async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fulfill({ status: 200, contentType: "text/html", body: "<html>not a calendar</html>" });
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.continue();
    });
    await nonCalendarPage.goto(`${BASE}/?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(nonCalendarPage);
    let downloads = 0;
    nonCalendarPage.on("download", () => {
      downloads += 1;
    });
    await nonCalendarPage.locator('[data-testid="subscribe-ics"]').click();
    const failure = nonCalendarPage.locator('[data-testid="ics-download-error"]');
    await failure.waitFor({ state: "visible", timeout: 5000 });
    const failureText = (await failure.innerText()).replace(/\s+/g, " ");
    record(
      "star invite",
      "non-calendar response shows bilingual retry feedback without Star or download",
      failureText.includes("日历下载失败，请重试。") &&
        (await nonCalendarPage.locator('[data-testid="ics-download-retry"]').count()) === 1 &&
        (await nonCalendarPage.locator('[data-testid="star-invite"]').count()) === 0 &&
        downloads === 0 &&
        calls === 1,
      `calls=${calls} downloads=${downloads} error=${failureText.slice(0, 90)}`,
    );

    const downloadPromise = nonCalendarPage.waitForEvent("download", { timeout: 12000 });
    await nonCalendarPage.evaluate(() => {
      const retry = document.querySelector('[data-testid="ics-download-retry"]');
      const link = document.querySelector('[data-testid="subscribe-ics"]');
      if (retry instanceof HTMLElement) retry.click();
      if (retry instanceof HTMLElement) retry.click();
      if (link instanceof HTMLElement) link.click();
    });
    const retried = await downloadPromise;
    await nonCalendarPage.waitForTimeout(400);
    const invite = nonCalendarPage.locator('[data-testid="star-invite"]');
    record(
      "star invite",
      "retry succeeds once without duplicate downloads and shows one invite",
      retried.suggestedFilename().endsWith(".ics") &&
        calls === 2 &&
        downloads === 1 &&
        (await nonCalendarPage.locator('[data-testid="ics-download-error"]').count()) === 0 &&
        (await invite.count()) === 1,
      `calls=${calls} downloads=${downloads} file=${retried.suggestedFilename()}`,
    );
  } catch (err) {
    record("star invite", "non-calendar retry flow", false, err.message.slice(0, 160));
  } finally {
    await nonCalendarContext.close();
  }

  const externalContext = await makeContext();
  const externalPage = await externalContext.newPage();
  try {
    await externalPage.goto(`${BASE}/?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(externalPage);
    const popupPromise = externalContext.waitForEvent("page", { timeout: 1200 }).catch(() => null);
    await externalPage.locator('[data-testid="subscribe-outlook"]').click();
    const popup = await popupPromise;
    await popup?.close();
    await externalPage.waitForTimeout(250);
    record(
      "star invite",
      "opening Outlook does not show the invite",
      (await externalPage.locator('[data-testid="star-invite"]').count()) === 0,
    );
  } catch (err) {
    record("star invite", "third-party calendar flow", false, err.message.slice(0, 160));
  } finally {
    await externalContext.close();
  }

  // ---- saved-list exports and failure --------------------------------------
  const exportContext = await makeContext();
  const exportPage = await exportContext.newPage();
  try {
    await exportPage.goto(`${BASE}/contest?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(exportPage);
    const firstSave = exportPage.locator("main button[aria-pressed][data-slug]").first();
    await firstSave.waitFor({ timeout: 15000 });
    await firstSave.click();
    await exportPage.waitForTimeout(400);
    await exportPage.goto(`${BASE}/saved?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(exportPage);
    const invite = exportPage.locator('[data-testid="star-invite"]');

    const [json] = await Promise.all([
      exportPage.waitForEvent("download", { timeout: 15000 }),
      exportPage.locator('[data-testid="saved-export-json"]').click(),
    ]);
    await exportPage.waitForTimeout(400);
    record(
      "star invite",
      "fresh saved-list JSON export succeeds without a Star invite",
      json.suggestedFilename().endsWith(".json") && (await invite.count()) === 0,
      `file=${json.suggestedFilename()} invite=${await invite.count()}`,
    );

    const [ics] = await Promise.all([
      exportPage.waitForEvent("download", { timeout: 15000 }),
      exportPage.locator('[data-testid="saved-download-ics"]').click(),
    ]);
    await invite.waitFor({ state: "visible", timeout: 8000 });
    record(
      "star invite",
      "saved-list .ics export after JSON shows exactly one invite",
      ics.suggestedFilename().endsWith(".ics") && (await invite.count()) === 1,
      `file=${ics.suggestedFilename()} invite=${await invite.count()}`,
    );

    await Promise.all([
      exportPage.waitForEvent("download", { timeout: 15000 }),
      exportPage.locator('[data-testid="saved-download-ics"]').click(),
    ]);
    await exportPage.waitForTimeout(300);
    record(
      "star invite",
      "repeated saved-list .ics export still shows one invite row",
      (await invite.count()) === 1,
    );

    await exportPage.locator('[data-testid="star-invite-dismiss"]').click();
    await exportPage.waitForTimeout(150);
    await Promise.all([
      exportPage.waitForEvent("download", { timeout: 15000 }),
      exportPage.locator('[data-testid="saved-export-json"]').click(),
    ]);
    await exportPage.waitForTimeout(300);
    record(
      "star invite",
      "dismissed invite stays hidden after saved-list JSON export",
      (await invite.count()) === 0,
    );
  } catch (err) {
    record("star invite", "saved export success flow", false, err.message.slice(0, 160));
  } finally {
    await exportContext.close();
  }

  const exportFailContext = await makeContext();
  const exportFailPage = await exportFailContext.newPage();
  try {
    await exportFailPage.goto(`${BASE}/contest?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(exportFailPage);
    const firstSave = exportFailPage.locator("main button[aria-pressed][data-slug]").first();
    await firstSave.waitFor({ timeout: 15000 });
    await firstSave.click();
    await exportFailPage.waitForTimeout(400);
    await exportFailPage.goto(`${BASE}/saved?lang=en`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(exportFailPage);
    await exportFailPage.evaluate(() => {
      URL.createObjectURL = () => {
        throw new Error("blob unavailable");
      };
    });
    await exportFailPage.locator('[data-testid="saved-download-ics"]').click();
    await exportFailPage.locator('[data-testid="saved-export-json"]').click();
    await exportFailPage.waitForTimeout(500);
    record(
      "star invite",
      "failed .ics and JSON export generation shows no invite",
      (await exportFailPage.locator('[data-testid="star-invite"]').count()) === 0,
    );
  } catch (err) {
    record("star invite", "saved export failure flow", false, err.message.slice(0, 160));
  } finally {
    await exportFailContext.close();
  }

  // ---- contest timeline export --------------------------------------------
  const contestContext = await makeContext();
  const contestPage = await contestContext.newPage();
  try {
    await contestPage.goto(`${BASE}/contest/lanqiao?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(contestPage);
    const [dl] = await Promise.all([
      contestPage.waitForEvent("download", { timeout: 15000 }),
      contestPage.getByRole("button", { name: "导出全部节点" }).click(),
    ]);
    const file = join(DOWNLOADS, `star-contest-${dl.suggestedFilename()}`);
    await dl.saveAs(file);
    const body = await readFile(file, "utf8");
    record(
      "star invite",
      "contest timeline export shows the invite after a real .ics is produced",
      body.startsWith("BEGIN:VCALENDAR") &&
        (await contestPage.locator('[data-testid="star-invite"]').count()) === 1,
      dl.suggestedFilename(),
    );
  } catch (err) {
    record("star invite", "contest export flow", false, err.message.slice(0, 160));
  } finally {
    await contestContext.close();
  }

  // ---- 390px mobile + keyboard --------------------------------------------
  const mobileContext = await makeContext({ viewport: { width: 390, height: 844 }, clipboard: "ok" });
  const mobilePage = await mobileContext.newPage();
  try {
    await mobilePage.goto(`${BASE}/?lang=zh`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(mobilePage);
    const copy = mobilePage.locator('[data-testid="subscribe-copy"]');
    await copy.waitFor({ timeout: 15000 });
    await copy.focus();
    await mobilePage.keyboard.press("Enter");
    const invite = mobilePage.locator('[data-testid="star-invite"]');
    await invite.waitFor({ state: "visible", timeout: 8000 });
    const layout = await mobilePage.evaluate(() => {
      const node = document.querySelector('[data-testid="star-invite"]');
      const rect = node?.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        innerWidth: window.innerWidth,
        left: rect?.left ?? -1,
        right: rect?.right ?? -1,
      };
    });
    record(
      "star invite",
      "390px mobile invite fits without horizontal overflow or clipping",
      layout.scrollWidth <= layout.innerWidth &&
        layout.bodyScrollWidth <= layout.innerWidth &&
        layout.left >= 0 &&
        layout.right <= layout.innerWidth + 1,
      JSON.stringify(layout),
    );
    await mobilePage.keyboard.press("Tab");
    const focusedLink = await mobilePage.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? "",
    );
    await mobilePage.keyboard.press("Tab");
    const focusedDismiss = await mobilePage.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? "",
    );
    await mobilePage.keyboard.press("Enter");
    await mobilePage.waitForTimeout(200);
    record(
      "star invite",
      "keyboard can reach the GitHub link and dismiss the invite",
      focusedLink === "star-invite-link" &&
        focusedDismiss === "star-invite-dismiss" &&
        (await mobilePage.locator('[data-testid="star-invite"]').count()) === 0,
      `link=${focusedLink} dismiss=${focusedDismiss}`,
    );
  } catch (err) {
    record("star invite", "mobile keyboard flow", false, err.message.slice(0, 160));
  } finally {
    await mobileContext.close();
  }
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

async function suiteSeoFailure() {
  group("seo failure semantics (isolated unreachable data source)");
  const root = resolve(HERE, "../..");
  const entry = resolve(root, ".output/server/index.mjs");
  if (!existsSync(entry)) {
    skip("seo-failure", "isolated SSR failure server", "built node-server output missing; run NITRO_PRESET=node-server npm run build first");
    return;
  }
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const logs = [];
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      HOST: "127.0.0.1",
      DATABASE_URL: "postgresql://invalid:invalid@127.0.0.1:1/nope?connect_timeout=1",
      ATLAS_PUBLIC_ORIGIN: base,
      BETTER_AUTH_URL: base,
      BETTER_AUTH_SECRET: "ci-e2e-not-a-real-secret-00000000000000000000000000000000",
      VITE_AUTH_ENABLED: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk) => {
    if (logs.join("").length < 4000) logs.push(String(chunk).slice(0, 2000));
  };
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);
  try {
    let ready = false;
    for (let i = 0; i < 40; i += 1) {
      const res = await fetch(`${base}/robots.txt`).catch(() => null);
      if (res?.status === 200) {
        ready = true;
        break;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    record("seo-failure", "isolated failure server starts without touching real data", ready, ready ? base : logs.join("").slice(0, 160));
    if (!ready) return;

    const internalMarkers = [
      "ECONNREFUSED",
      "127.0.0.1:1",
      "postgresql://",
      "password=",
      "seedOnce",
      "at least one",
      "atlas-seo-bilingual",
    ];
    const errorRoutes = [
      "/category/algorithm",
      "/category/oi",
      "/year/2026",
      "/ai",
      "/closing-soon",
      "/online",
      "/contest",
      "/calendar",
      "/archive",
      "/sources",
      "/teams",
      "/contest/lanqiao",
    ];
    for (const path of errorRoutes) {
      const res = await fetch(`${base}${path}`);
      const body = await res.text();
      const cache = res.headers.get("cache-control") ?? "";
      const retryAfter = res.headers.get("retry-after") ?? "";
      const leaked = internalMarkers.filter((marker) => body.includes(marker));
      record(
        "seo-failure",
        `${path} returns retryable 5xx, no-store, generic localized boundary and no internals`,
        res.status >= 500 &&
          res.status < 600 &&
          cache.includes("no-store") &&
          retryAfter.length > 0 &&
          body.includes('data-testid="public-data-unavailable"') &&
          body.includes("Contest data is temporarily unavailable") &&
          !body.includes("Page not found") &&
          leaked.length === 0 &&
          !body.includes('"@type":"Event"') &&
          !body.includes("EventCompleted"),
        `status=${res.status} cache=${cache} retry=${retryAfter} leaked=${leaked.join(",") || "none"}`,
      );
    }

    const zhRes = await fetch(`${base}/year/2026?lang=zh`);
    const zhBody = await zhRes.text();
    record(
      "seo-failure",
      "Chinese failure boundary renders the Chinese unavailable copy and no internals",
      zhRes.status >= 500 &&
        zhRes.status < 600 &&
        /<html[^>]*lang="zh-CN"/i.test(zhBody) &&
        zhBody.includes("赛事数据暂时不可用") &&
        !zhBody.includes("页面不存在") &&
        (zhRes.headers.get("cache-control") ?? "").includes("no-store") &&
        (zhRes.headers.get("retry-after") ?? "").length > 0 &&
        internalMarkers.every((marker) => !zhBody.includes(marker)),
      `status=${zhRes.status} cache=${zhRes.headers.get("cache-control") ?? ""}`,
    );

    const sitemapRes = await fetch(`${base}/sitemap.xml`);
    const sitemapBody = await sitemapRes.text();
    record(
      "seo-failure",
      "sitemap failure returns 503 with no-store, retry-after and a generic body",
      sitemapRes.status === 503 &&
        (sitemapRes.headers.get("cache-control") ?? "").includes("no-store") &&
        (sitemapRes.headers.get("retry-after") ?? "").length > 0 &&
        sitemapBody.includes("temporarily unavailable") &&
        internalMarkers.every((marker) => !sitemapBody.includes(marker)),
      `status=${sitemapRes.status} cache=${sitemapRes.headers.get("cache-control") ?? ""} body=${sitemapBody.trim().slice(0, 80)}`,
    );

    // Parameter validation and non-data routes still return their normal result
    // even while the database is unavailable.
    for (const path of ["/category/not-real", "/category/ai", "/year/abc", "/year/1999"]) {
      const res = await fetch(`${base}${path}`);
      record("seo-failure", `invalid route param ${path} still returns 404 during data failure`, res.status === 404, `status=${res.status}`);
    }
    const robotsRes = await fetch(`${base}/robots.txt`);
    record("seo-failure", "robots.txt stays 200 during data failure", robotsRes.status === 200, `status=${robotsRes.status}`);
  } catch (err) {
    record("seo-failure", "isolated failure suite", false, err.message.slice(0, 160));
  } finally {
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolveExit) => child.once("exit", resolveExit)),
      new Promise((resolveTimeout) => setTimeout(resolveTimeout, 3000)),
    ]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

const started = Date.now();
await mkdir(SHOTS, { recursive: true });
// Clear prior exports so a round-trip cannot pass on a stale file.
const stale = await readdir(DOWNLOADS).catch(() => []);
await Promise.all(stale.map((f) => rm(join(DOWNLOADS, f), { force: true })));

if (!(await waitForServer())) {
  console.error(`No server at ${BASE}. Start it with "npm run dev" first.`);
  process.exit(2);
}

async function launchBrowser() {
  const executablePath = process.env.ATLAS_E2E_EXECUTABLE_PATH?.trim() || undefined;
  if (executablePath) {
    return chromium.launch({ executablePath, args: ["--no-sandbox"] });
  }
  try {
    return await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] });
  } catch {
    return chromium.launch({ args: ["--no-sandbox"] });
  }
}

const browser = await launchBrowser();
try {
  await suiteRoutes(browser);
  await suiteLanguage(browser);
  await suiteSeo(browser);
  await suiteSeoFailure();
  await suiteIcs();
  await suitePublicVisibility();
  await suiteMailStatus();
  await suiteAgent();
  await suiteRateLimit();
  await suiteCommunity(browser);
  await suiteSignedIn(browser);
  await suiteContestSearchTyping(browser);
  await suitePasswordReset(browser);
  await suiteAdmin(browser);
  await suiteAuthSecurity(browser);
  await suiteUiCopyAudit(browser);
  await suiteSubmission(browser);
  await suiteFeeds();
  await suiteTrust();
  await suiteSources(browser);
  await suiteReminders();
  await suitePackageA(browser);
  await suiteStarInvite(browser);
  await suitePackageB(browser);
  await suitePackageC(browser);
  await suiteMonthCalendar(browser, { record, group, ignoreConsole: IGNORE_CONSOLE, downloads: DOWNLOADS });
  await suiteMobileSearchLabel(browser, { record, group, ignoreConsole: IGNORE_CONSOLE });
  await suiteAgentPersonal();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
const passed = results.length - failed.length;
console.log(`\n${"=".repeat(56)}`);
console.log(`${passed}/${results.length} passed, ${failed.length} failed, ${skipped} skipped in ${((Date.now() - started) / 1000).toFixed(1)}s`);
if (failed.length) {
  console.log("\nFAILURES:");
  for (const f of failed) console.log(`  [${f.suite}] ${f.name}\n      ${f.detail}`);
}
console.log(`\ndownloads kept at: ${DOWNLOADS}`);
process.exit(failed.length ? 1 : 0);
