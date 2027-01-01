const BASE = process.env.ATLAS_E2E_BASE ?? "http://127.0.0.1:8080";

const CASES = [
  {
    lang: "zh",
    label: "搜索",
    placeholder: "搜名称、简称或标签",
    menu: "菜单",
    close: "关闭",
    toggle: "English",
    htmlLang: "zh-CN",
    expectedLangParam: "zh",
  },
  {
    lang: "en",
    label: "Search",
    placeholder: "Search name, short name, or tag",
    menu: "Menu",
    close: "Close",
    toggle: "中文",
    htmlLang: "en",
    expectedLangParam: null,
  },
];

const SETTLE = () =>
  document.querySelectorAll(".animate-pulse").length === 0;

const HEADER_INPUT_INFO = () => {
  const input = [...document.querySelectorAll("header form input")].find((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
  });
  if (!input) return null;
  const allIds = [...document.querySelectorAll("[id]")].map((el) => el.id);
  const duplicates = [...new Set(allIds.filter((id, index) => allIds.indexOf(id) !== index))];
  return {
    id: input.id,
    labels: [...input.labels].map((label) => ({
      text: label.textContent?.trim() ?? "",
      htmlFor: label.htmlFor,
      className: label.className,
    })),
    placeholder: input.placeholder,
    ariaLabel: input.getAttribute("aria-label"),
    ariaLabelledBy: input.getAttribute("aria-labelledby"),
    duplicates,
  };
};

async function headerTextboxNames(page) {
  const snapshot = await page.locator("header").ariaSnapshot();
  return [...snapshot.matchAll(/^\s*- textbox(?: "([^"]*)")?/gm)].map((match) => match[1] ?? "");
}

async function waitForSettled(page) {
  await page.waitForFunction(SETTLE, null, { timeout: 20000 });
}

async function waitForSearchResult(page, expectedLangParam) {
  await page.waitForFunction(
    (expectedLang) => {
      if (location.pathname !== "/contest") return false;
      const params = new URLSearchParams(location.search);
      return params.get("q") === "lanqiao" && params.get("lang") === expectedLang;
    },
    expectedLangParam,
    { timeout: 15000 },
  );
}

export async function suiteMobileSearchLabel(browser, { record, group, ignoreConsole }) {
  group("mobile search label");

  for (const spec of CASES) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (message) => {
      if (message.type() === "error" && !ignoreConsole.test(message.text())) errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    const header = page.locator("header");
    try {
      await page.goto(`${BASE}/?lang=${spec.lang}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await waitForSettled(page);
      await header.getByRole("button", { name: spec.menu, exact: true }).click();
      await page.waitForFunction(
        () => document.querySelector('header button[aria-expanded="true"]') !== null,
        null,
        { timeout: 5000 },
      );

      const dom = await page.evaluate(HEADER_INPUT_INFO);
      const labelLinked =
        Boolean(dom) &&
        dom.id.length > 0 &&
        dom.labels.length === 1 &&
        dom.labels[0].text === spec.label &&
        dom.labels[0].htmlFor === dom.id &&
        dom.ariaLabel === null &&
        dom.ariaLabelledBy === null;
      record(
        "mobile search label",
        `${spec.lang} 390px open menu links an explicit label to the mobile search input`,
        labelLinked,
        JSON.stringify(dom),
      );

      const beforeNames = await headerTextboxNames(page);
      record(
        "mobile search label",
        `${spec.lang} 390px accessible name is the explicit label, not placeholder fallback`,
        beforeNames.length === 1 && beforeNames[0] === spec.label && beforeNames[0] !== spec.placeholder,
        JSON.stringify({ accessibleNames: beforeNames, label: spec.label, placeholder: spec.placeholder }),
      );

      const labelled = header.getByLabel(spec.label, { exact: true });
      const visibleLabelled = labelled.and(page.locator("input:visible"));
      const visibleCount = await visibleLabelled.count();
      const labelledTotal = await labelled.count();
      const visibleId = visibleCount === 1 ? await visibleLabelled.evaluate((el) => el.id) : null;
      record(
        "mobile search label",
        `${spec.lang} 390px explicit label locates one visible mobile search box`,
        visibleCount === 1 && labelledTotal >= 1 && visibleId === dom?.id,
        JSON.stringify({ visibleCount, labelledTotal, visibleId, expectedId: dom?.id }),
      );

      record(
        "mobile search label",
        `${spec.lang} 390px open mobile menu has no duplicate ids`,
        Array.isArray(dom?.duplicates) && dom.duplicates.length === 0,
        JSON.stringify({ duplicates: dom?.duplicates ?? ["missing-dom"] }),
      );

      await header.getByRole("button", { name: spec.close, exact: true }).focus();
      await page.keyboard.press("Tab");
      const focused = await page
        .waitForFunction(
          (expectedId) => {
            const input = [...document.querySelectorAll("header form input")].find((el) => {
              const rect = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
            });
            return Boolean(input) && document.activeElement === input && input.id === expectedId;
          },
          dom?.id ?? "",
          { timeout: 5000 },
        )
        .then(() => true)
        .catch(() => false);
      record(
        "mobile search label",
        `${spec.lang} 390px keyboard Tab focuses the labelled mobile search input`,
        focused,
        JSON.stringify({ activeId: await page.evaluate(() => document.activeElement?.id ?? "") }),
      );

      await page.keyboard.type("lanqiao");
      const afterFillNames = await headerTextboxNames(page);
      const filledValue = await visibleLabelled.inputValue().catch(() => null);
      record(
        "mobile search label",
        `${spec.lang} 390px accessible name remains the explicit label after typing`,
        filledValue === "lanqiao" &&
          afterFillNames.length === 1 &&
          afterFillNames[0] === spec.label &&
          afterFillNames[0] !== spec.placeholder,
        JSON.stringify({ value: filledValue, accessibleNames: afterFillNames }),
      );

      await page.keyboard.press("Enter");
      const submitted = await waitForSearchResult(page, spec.expectedLangParam)
        .then(() => true)
        .catch(() => false);
      const afterSubmit = await page.evaluate(() => {
        const params = new URLSearchParams(location.search);
        const toggle = [...document.querySelectorAll("header button")].find((button) => {
          const text = button.textContent?.trim();
          return text === "English" || text === "中文";
        });
        return {
          pathname: location.pathname,
          q: params.get("q"),
          lang: params.get("lang"),
          htmlLang: document.documentElement.lang,
          toggle: toggle?.textContent?.trim() ?? "",
          menuExpanded: document.querySelector("header button[aria-expanded]")?.getAttribute("aria-expanded") ?? null,
        };
      });
      record(
        "mobile search label",
        `${spec.lang} 390px Enter submits the query and preserves the language`,
        submitted &&
          afterSubmit.pathname === "/contest" &&
          afterSubmit.q === "lanqiao" &&
          afterSubmit.lang === spec.expectedLangParam &&
          afterSubmit.htmlLang === spec.htmlLang &&
          afterSubmit.toggle === spec.toggle &&
          afterSubmit.menuExpanded === "false",
        JSON.stringify(afterSubmit),
      );

      record(
        "mobile search label",
        `${spec.lang} 390px mobile search checks have no console errors`,
        errors.length === 0,
        [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160),
      );
    } catch (error) {
      record("mobile search label", `${spec.lang} 390px mobile search label`, false, error.message.slice(0, 160));
    } finally {
      await context.close();
    }

    const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktopContext.newPage();
    const desktopErrors = [];
    desktopPage.on("console", (message) => {
      if (message.type() === "error" && !ignoreConsole.test(message.text())) desktopErrors.push(message.text());
    });
    desktopPage.on("pageerror", (error) => desktopErrors.push(`pageerror: ${error.message}`));
    const desktopHeader = desktopPage.locator("header");
    try {
      await desktopPage.goto(`${BASE}/?lang=${spec.lang}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await waitForSettled(desktopPage);

      const dom = await desktopPage.evaluate(HEADER_INPUT_INFO);
      const desktopNames = await headerTextboxNames(desktopPage);
      const desktopLabelled = desktopHeader.getByLabel(spec.label, { exact: true });
      const desktopVisible = desktopLabelled.and(desktopPage.locator("input:visible"));
      const visibleCount = await desktopVisible.count();
      const labelLinked =
        Boolean(dom) &&
        dom.id.length > 0 &&
        dom.labels.length === 1 &&
        dom.labels[0].text === spec.label &&
        dom.labels[0].htmlFor === dom.id &&
        dom.ariaLabel === null &&
        dom.ariaLabelledBy === null;
      record(
        "mobile search label",
        `${spec.lang} desktop keeps the labelled search input and unique ids`,
        labelLinked &&
          visibleCount === 1 &&
          desktopNames.length === 1 &&
          desktopNames[0] === spec.label &&
          desktopNames[0] !== spec.placeholder &&
          Array.isArray(dom.duplicates) &&
          dom.duplicates.length === 0,
        JSON.stringify({ dom, visibleCount, accessibleNames: desktopNames }),
      );

      await desktopVisible.fill("lanqiao");
      const desktopAfterFill = await headerTextboxNames(desktopPage);
      await desktopVisible.press("Enter");
      const desktopSubmitted = await waitForSearchResult(desktopPage, spec.expectedLangParam)
        .then(() => true)
        .catch(() => false);
      const desktopAfterSubmit = await desktopPage.evaluate(() => {
        const params = new URLSearchParams(location.search);
        return {
          pathname: location.pathname,
          q: params.get("q"),
          lang: params.get("lang"),
          htmlLang: document.documentElement.lang,
        };
      });
      record(
        "mobile search label",
        `${spec.lang} desktop search still submits and preserves language`,
        desktopAfterFill.length === 1 &&
          desktopAfterFill[0] === spec.label &&
          desktopSubmitted &&
          desktopAfterSubmit.pathname === "/contest" &&
          desktopAfterSubmit.q === "lanqiao" &&
          desktopAfterSubmit.lang === spec.expectedLangParam &&
          desktopAfterSubmit.htmlLang === spec.htmlLang,
        JSON.stringify({ accessibleNamesAfterFill: desktopAfterFill, afterSubmit: desktopAfterSubmit }),
      );

      record(
        "mobile search label",
        `${spec.lang} desktop search checks have no console errors`,
        desktopErrors.length === 0,
        [...new Set(desktopErrors)].slice(0, 2).join(" | ").slice(0, 160),
      );
    } catch (error) {
      record("mobile search label", `${spec.lang} desktop search regression`, false, error.message.slice(0, 160));
    } finally {
      await desktopContext.close();
    }
  }
}
