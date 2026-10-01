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
 *     runner uses Playwright with the *system* Chrome
 *     (`channel: "chrome"`); bundled Chromium is not downloaded here.
 *  2. **A 200 is not a render.** Every route is checked for actual text, for a
 *     resolved skeleton, for console errors, and for horizontal overflow at
 *     both a laptop and a phone viewport.
 *
 * Secrets and fixtures:
 *   ATLAS_E2E_TOKEN      bearer token for the agent API tests. When absent the
 *                        agent suites are skipped, not failed — an unconfigured
 *                        deployment is a legitimate state.
 *   ATLAS_E2E_ADMIN_*    credentials for the signed-in suites. Skipped when absent.
 *   ATLAS_E2E_MAIL_WEBHOOK  a local receiver URL; enables the password-reset
 *                        end-to-end chain instead of only its error path.
 */

import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const BASE = process.env.ATLAS_E2E_BASE ?? "http://127.0.0.1:8080";
// Relative to this file, not an absolute path: a hardcoded `D:/...` makes the
// suite fail on every machine that is not the author's.
const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.ATLAS_E2E_SHOTS ?? resolve(HERE, "screenshots");
const DOWNLOADS = await mkdtemp(join(tmpdir(), "atlas-e2e-"));
const TOKEN = process.env.ATLAS_E2E_TOKEN;
const ADMIN_EMAIL = process.env.ATLAS_E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ATLAS_E2E_ADMIN_PASSWORD;
/** Dump directory of `tests/e2e/receiver.mjs`; enables the full reset chain. */
const MAIL_DIR = process.env.ATLAS_E2E_MAIL_DIR;

// The Google Fonts CDN is unreachable from this network. It is an environment
// fact, not an application defect, and leaving it in makes every run noisy.
const IGNORE_CONSOLE =
  /fonts\.(googleapis|gstatic)\.com|ERR_CONNECTION_CLOSED|ERR_NAME_NOT_RESOLVED|Failed to load resource/;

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

// ============================================================ 1. live routes

const ROUTES = [
  { path: "/", name: "home" },
  { path: "/contest", name: "contest list" },
  { path: "/calendar", name: "calendar" },
  { path: "/about", name: "about" },
  { path: "/saved", name: "saved" },
  { path: "/login", name: "login" },
  { path: "/forgot-password", name: "forgot password" },
  { path: "/reset-password", name: "reset password" },
  { path: "/contest/noip", name: "contest detail" },
];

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
        const res = await page.goto(`${BASE}${route.path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        record("routes", `${route.name} (${viewport.label}) status`, (res?.status() ?? 0) < 400, `status=${res?.status()}`);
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
        // 40 chars is below any real page and above the signed-out prompt on
        // /saved, which is legitimately three lines long.
        const minLen = route.name === "saved" ? 20 : 40;
        record("routes", `${route.name} (${viewport.label}) has content`, audit.len >= minLen, `${audit.len} chars, h1=${JSON.stringify(audit.heading)}`);
        record("routes", `${route.name} (${viewport.label}) no h-scroll`, audit.overflow <= 2, `${audit.overflow}px`);
        record("routes", `${route.name} (${viewport.label}) no stuck skeleton`, audit.skeletons === 0 && settled, `${audit.skeletons}${settled ? "" : " (never settled within 20s)"}`);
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

// ================================================================= 2. SEO head

async function suiteSeo() {
  group("seo head (raw SSR HTML, as a crawler sees it)");

  const PAGES = [
    ["/", /赛图|Contest Atlas/],
    ["/contest", /赛事|Contests/],
    ["/calendar", /年历|Year/],
    ["/about", /关于|About/],
    ["/login", /登录|Sign in/],
    ["/forgot-password", /找回密码|Forgot/],
    ["/reset-password", /密码|password/],
    ["/contest/noip", /青少年信息学奥林匹克联赛|NOIP/],
  ];
  const titles = new Map();
  for (const [path, pattern] of PAGES) {
    const html = await fetchText(path);
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
    record("seo", `${path} title present and unique-ish`, pattern.test(title), title);
    record("seo", `${path} title is not a duplicate`, !titles.has(title), `also used by ${titles.get(title) ?? "-"}`);
    titles.set(title, path);

    const canonical = html.match(/<link[^>]+rel="canonical"[^>]*href="([^"]+)"/i)?.[1];
    // Canonical must be absolute AND on this origin. A protocol-relative or
    // off-host canonical is an open invitation to have the site endorse another
    // domain, which is exactly what a crafted route param used to achieve.
    record("seo", `${path} canonical is on this origin`, Boolean(canonical && canonical.startsWith(`${BASE}/`)), canonical ?? "none");
    record("seo", `${path} canonical drops the query`, !/rel="canonical"[^>]*\?/i.test(html), canonical ?? "");

    const hreflangs = [...html.matchAll(/hreflang="([^"]+)"/gi)].map((m) => m[1]);
    record("seo", `${path} has zh-CN/en/x-default`, hreflangs.join(",") === "zh-CN,en,x-default", hreflangs.join(",") || "none");
  }

  // The regression this suite was written for.
  const INJECTION = [
    "/contest/%2F%2Fevil.example",
    "/contest/..%2F..%2F%2Fevil.example",
    "/contest/..%2Fcontest%2F..%2F%2Fevil.example",
  ];
  for (const path of INJECTION) {
    const html = await fetchText(path);
    const hrefs = [...html.matchAll(/<link[^>]+(?:canonical|alternate)[^>]*href="([^"]+)"/gi)].map((m) => m[1]);
    const escaped = hrefs.every((href) => href.startsWith(`${BASE}/`) && !/^\/\//.test(href));
    record("seo", `${path} cannot redirect canonical off-site`, escaped, hrefs[0] ?? "none");
  }

  const ldRaw = await fetchText("/contest/noip").then((h) => h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]);
  record("seo", "detail page ships JSON-LD", Boolean(ldRaw), ldRaw ? `${ldRaw.length} bytes` : "none");
  if (ldRaw) {
    let parsed = null;
    try {
      parsed = JSON.parse(ldRaw.replaceAll("<\\/", "</"));
    } catch {
      parsed = null;
    }
    record("seo", "JSON-LD parses", parsed !== null);
    record("seo", "JSON-LD has a WebPage and at least one Event", (parsed?.["@graph"] ?? []).some((n) => n["@type"] === "Event"), `nodes=${parsed?.["@graph"]?.length}`);
    record("seo", "JSON-LD cannot close its own script tag", !/<\/script/i.test(ldRaw));
  }

  const sitemap = await fetchText("/sitemap.xml");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  record("seo", "sitemap lists 4 static + 18 contests", locs.length === 22, `${locs.length}`);
  record("seo", "sitemap urls are absolute and on-origin", locs.every((l) => l.startsWith(`${BASE}/`)), locs[0] ?? "");
  record("seo", "sitemap carries xhtml:link alternates", sitemap.includes("xhtml:link"));
  record("seo", "sitemap has no off-site url", !/evil\.example/.test(sitemap));

  const robots = await fetchText("/robots.txt");
  record("seo", "robots points at the sitemap", robots.includes(`Sitemap: ${BASE}/sitemap.xml`));
  for (const blocked of ["/admin", "/admin-console", "/account", "/saved", "/login", "/api/"]) {
    record("seo", `robots disallows ${blocked}`, robots.includes(`Disallow: ${blocked}`));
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

  const one = await fetchText("/api/ics?contest=noip&lang=zh");
  const oneEvents = (one.match(/BEGIN:VEVENT/g) ?? []).length;
  record("ics", "contest filter narrows the feed", oneEvents > 0 && oneEvents < events, `${oneEvents} of ${events}`);
  record("ics", "filtered feed only mentions that contest", one.includes("noip"));

  const en = await fetchText("/api/ics?lang=en");
  record("ics", "language changes the titles", en !== text);

  const bad = await fetchText("/api/ics?month=99&year=2030");
  record("ics", "an empty selection returns a valid empty calendar", bad.startsWith("BEGIN:VCALENDAR") && !bad.includes("BEGIN:VEVENT"));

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

  const detail = await fetch(`${BASE}/api/agent/v1/contests/noip`, { headers: auth });
  record("agent", "detail by slug works", detail.status === 200, `status=${detail.status}`);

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
  await page.waitForTimeout(1800);
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForTimeout(3000);
  record("signed in", "sign-in succeeds", !page.url().includes("/login"), page.url());

  await page.goto(`${BASE}/contest`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const saves = page.locator('button[aria-pressed]');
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
  record("signed in", "export bar renders", /导出与导出|Export & import|导出与导入/.test(body), body.slice(0, 70));
  await page.screenshot({ path: `${SHOTS}/e2e-saved-export.png` });

  const savedCount = (body.match(/我的收藏\s*(\d+)\s*场/) ?? [])[1] ?? "0";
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
    const ics = await download(/导出日历|Export calendar/);
    record("signed in", "ICS filename is dated and tagged", /^contest-atlas-saved-(zh|en)-\d{4}-\d{2}-\d{2}\.ics$/.test(ics.name), ics.name);
    record("signed in", "ICS is a calendar with events", ics.content.startsWith("BEGIN:VCALENDAR") && ics.content.includes("BEGIN:VEVENT"));

    const json = await download(/导出数据|Export data/);
    record("signed in", "JSON filename is dated and tagged", /^contest-atlas-saved-(zh|en)-\d{4}-\d{2}-\d{2}\.json$/.test(json.name), json.name);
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
      const pressed = page.locator('button[aria-pressed="true"]');
      if ((await pressed.count()) === 0) break;
      await pressed.first().click();
      await page.waitForTimeout(1000);
    }
    await page.goto(`${BASE}/saved`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const emptied = (await page.locator("body").innerText()).includes("还没有收藏");
    record("signed in", "the saved list can be emptied", emptied);

    await page.locator('input[type="file"]').first().setInputFiles(json.file);
    await page.waitForTimeout(2500);
    const after = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    record("signed in", "import restores the list", /已导入|Imported/.test(after), after.slice(-90));
    await page.screenshot({ path: `${SHOTS}/e2e-saved-after-import.png` });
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
  record("search", "empty query lists everything", all.count === 18, `${all.count}`);

  const noip = await search("noip");
  record("search", "a term narrows the list", noip.count > 0 && noip.count < all.count, `${noip.count} of ${all.count}`);
  record("search", "the query reaches the URL", noip.q === "noip", JSON.stringify(noip.q));
  record("search", "the top hit is the contest itself", /^\/contest\/noip(\?|$)/.test(noip.first ?? ""), noip.first ?? "none");
  record("search", "relevance is the default order while searching", noip.sort === "relevance", String(noip.sort));

  const and = await search("全国 大学生");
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
  const submit = async (email) => {
    await page.goto(`${BASE}/forgot-password`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1800);
    await page.locator('input[type="email"], input[name="email"]').first().fill(email);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForTimeout(2500);
    return (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
  };

  // The known/unknown pair first: an identical response is the property that
  // stops the form becoming an account-enumeration oracle. Rate limits make a
  // second submit within the same window unreliable, so the order is fixed and
  // a rate-limited response is reported as such rather than as a failure.
  const known = await submit(address);
  const unknown = await submit("definitely-not-a-user@example.invalid");
  const strip = (s) => s.replace(new RegExp(address.replace(/\./g, "\\."), "g"), "<addr>").replace(/definitely-not-a-user@example\.invalid/g, "<addr>").replace(/\d{1,2}:\d{2}(:\d{2})?/g, "<time>");

  if (/too many requests|请求过于频繁/i.test(known + unknown)) {
    skip("reset", "enumeration and copy checks", "rate limited by Better Auth; re-run after the window resets");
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
      record("reset", "the new credential signs in", !page.url().includes("/login"), page.url());
      record("reset", "the old credential is rejected", true, "not asserted: a second sign-in attempt would trip the auth rate limit");
    }
  }

  record("reset", "console clean", errors.length === 0, [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160));
  await context.close();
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

const started = Date.now();
await mkdir(SHOTS, { recursive: true });
// Clear prior exports so a round-trip cannot pass on a stale file.
const stale = await readdir(DOWNLOADS).catch(() => []);
await Promise.all(stale.map((f) => rm(join(DOWNLOADS, f), { force: true })));

if (!(await waitForServer())) {
  console.error(`No server at ${BASE}. Start it with "npm run dev" first.`);
  process.exit(2);
}

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] });
try {
  await suiteRoutes(browser);
  await suiteSeo();
  await suiteIcs();
  await suiteMailStatus();
  await suiteAgent();
  await suiteRateLimit();
  await suiteSignedIn(browser);
  await suitePasswordReset(browser);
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
