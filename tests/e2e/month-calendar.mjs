import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Month calendar overflow regression, rendered from a local component fixture.
 *
 * The fixture runs its own loopback-only Vite server and mounts the real
 * `MonthCalendar` with synthetic contests, so this suite never writes to the
 * business API, never needs a token, and never depends on the seed catalog's
 * dates. It covers the 2/3/4-contest days at 390px and 1440px, resizing the
 * same page in both directions, Chinese and English aria-labels, and the real
 * click that opens a day agenda.
 */
export async function suiteMonthCalendar(browser, { record, group, ignoreConsole, downloads }) {
  group("month calendar");
  let fixtureServer;
  try {
    const fixture = JSON.parse(await readFile(join(HERE, "fixtures", "month-calendar.json"), "utf8"));
    const [{ createServer }, { default: tailwindcss }] = await Promise.all([
      import("vite"),
      import("@tailwindcss/vite"),
    ]);
    fixtureServer = await createServer({
      root: ROOT,
      configFile: false,
      logLevel: "error",
      cacheDir: join(downloads, "vite-month-calendar-fixture"),
      optimizeDeps: {
        noDiscovery: true,
        include: ["react", "react/jsx-runtime", "react-dom/client", "@tanstack/react-router", "clsx", "tailwind-merge"],
      },
      server: { host: "127.0.0.1", port: 0, strictPort: false },
      resolve: { alias: { "@": resolve(ROOT, "src") } },
      plugins: [tailwindcss()],
    });
    await fixtureServer.listen();
    const address = fixtureServer.httpServer?.address();
    if (!address || typeof address === "string") throw new Error("fixture server did not bind a loopback port");
    const fixtureUrl = `http://127.0.0.1:${address.port}/tests/e2e/fixtures/month-calendar.html`;

    const ariaFor = (year, spec, lang) => {
      const count = spec[lang].length;
      const date =
        lang === "zh"
          ? `${year}年${fixture.month}月${spec.day}日`
          : `${EN_MONTHS[fixture.month - 1]} ${spec.day}, ${year}`;
      return `${date} · ${lang === "zh" ? `${count} 场赛事` : `${count} events`}`;
    };

    const openFixture = async (page, lang, viewport) => {
      await page.setViewportSize(viewport);
      await page.goto(`${fixtureUrl}?lang=${lang}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.locator('[data-testid="month-calendar"]').waitFor({ state: "visible", timeout: 20000 });
      await page.waitForFunction(
        (expected) => document.documentElement.lang === expected,
        lang === "zh" ? "zh-CN" : "en",
        { timeout: 5000 },
      );
      return page.locator('[data-testid="month-calendar-fixture"]').getAttribute("data-year");
    };

    const resize = async (page, width, height) => {
      await page.setViewportSize({ width, height });
      await page.waitForFunction((expected) => window.innerWidth === expected, width, { timeout: 5000 });
    };

    const cellSnapshot = (page, day) =>
      page.evaluate((dayNumber) => {
        const root = document.querySelector('[data-testid="month-calendar"]');
        if (!root) return null;
        const button = [...root.querySelectorAll("button")].find(
          (candidate) => candidate.firstElementChild?.textContent?.trim() === String(dayNumber),
        );
        if (!button) return null;
        const visible = (el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
        };
        const names = [...button.querySelectorAll("span.truncate")]
          .filter(visible)
          .map((el) => el.textContent?.trim() ?? "");
        const overflow = [...button.querySelectorAll("span")]
          .filter((el) => /^\+\d+$/.test(el.textContent?.trim() ?? "") && visible(el))
          .map((el) => el.textContent?.trim() ?? "");
        return { aria: button.getAttribute("aria-label") ?? "", names, overflow };
      }, day);

    const checkDay = async (page, lang, spec, year, viewport, state, maxNames) => {
      const snapshot = await cellSnapshot(page, spec.day);
      const names = spec[lang];
      const expectedNames = names.slice(0, maxNames);
      const expectedOverflow = names.length > maxNames ? `+${names.length - maxNames}` : null;
      const expectedAria = ariaFor(year, spec, lang);
      const actualOverflow = snapshot?.overflow[0] ?? null;
      const ok =
        Boolean(snapshot) &&
        snapshot.aria === expectedAria &&
        snapshot.names.join("|") === expectedNames.join("|") &&
        snapshot.overflow.length === (expectedOverflow ? 1 : 0) &&
        actualOverflow === expectedOverflow &&
        snapshot.names.length + Number(actualOverflow?.slice(1) ?? 0) === names.length;
      record(
        "month calendar",
        `${lang} ${viewport} ${state} day with ${names.length} contests`,
        ok,
        JSON.stringify({ snapshot, expectedNames, expectedOverflow, expectedAria }),
      );
    };

    const checkAgenda = async (page, lang, spec, year) => {
      const button = page.getByRole("button", { name: ariaFor(year, spec, lang), exact: true });
      await button.click();
      const rows = page.locator('[data-testid="month-calendar"] ul li');
      await rows.nth(spec[lang].length - 1).waitFor({ state: "visible", timeout: 5000 });
      const texts = await rows.allInnerTexts();
      const pressed = await button.getAttribute("aria-pressed");
      record(
        "month calendar",
        `${lang} clicking the 4-contest day opens an agenda listing all four names`,
        pressed === "true" &&
          texts.length === spec[lang].length &&
          spec[lang].every((name) => texts.join(" ").includes(name)),
        JSON.stringify({ pressed, rows: texts.length, names: texts.map((text) => text.split("\n")[0]) }),
      );
    };

    const captureErrors = (page, errors) => {
      page.on("console", (message) => {
        if (message.type() === "error" && !ignoreConsole.test(message.text())) errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    };

    const zhContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const zhPage = await zhContext.newPage();
    const zhErrors = [];
    captureErrors(zhPage, zhErrors);
    try {
      const year = await openFixture(zhPage, "zh", { width: 1440, height: 900 });
      for (const spec of fixture.days) await checkDay(zhPage, "zh", spec, year, "desktop 1440", "initial load", 3);

      await resize(zhPage, 390, 844);
      for (const spec of fixture.days) await checkDay(zhPage, "zh", spec, year, "mobile 390", "same page after resize", 2);

      await resize(zhPage, 1440, 900);
      for (const spec of fixture.days) await checkDay(zhPage, "zh", spec, year, "desktop 1440", "same page after resize back", 3);

      await checkAgenda(zhPage, "zh", fixture.days[2], year);
      record("month calendar", "Chinese fixture has no console errors", zhErrors.length === 0, [...new Set(zhErrors)].slice(0, 2).join(" | ").slice(0, 160));
    } finally {
      await zhContext.close();
    }

    const enContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const enPage = await enContext.newPage();
    const enErrors = [];
    captureErrors(enPage, enErrors);
    try {
      const year = await openFixture(enPage, "en", { width: 390, height: 844 });
      for (const spec of fixture.days) await checkDay(enPage, "en", spec, year, "mobile 390", "fresh load", 2);

      await resize(enPage, 1440, 900);
      for (const spec of fixture.days) await checkDay(enPage, "en", spec, year, "desktop 1440", "same page after resize", 3);

      await checkAgenda(enPage, "en", fixture.days[2], year);
      record("month calendar", "English fixture has no console errors", enErrors.length === 0, [...new Set(enErrors)].slice(0, 2).join(" | ").slice(0, 160));
    } finally {
      await enContext.close();
    }
  } catch (error) {
    record("month calendar", "suite", false, error.message.slice(0, 160));
  } finally {
    if (fixtureServer) await fixtureServer.close();
  }
}
