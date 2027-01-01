const BASE = process.env.ATLAS_E2E_BASE ?? "http://127.0.0.1:8080";
const QUERY = "lanqiao";

const CASES = [
  { lang: "zh", label: "搜索", menu: "菜单", close: "关闭", htmlLang: "zh-CN", expectedLangParam: "zh" },
  { lang: "en", label: "Search", menu: "Menu", close: "Close", htmlLang: "en", expectedLangParam: null },
];

function trackErrors(page, ignoreConsole) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !ignoreConsole.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function readSearchState(header, spec) {
  const textbox = header.getByRole("textbox", { name: spec.label, exact: true });
  const count = await textbox.count();
  const visibleByLabel = header.getByLabel(spec.label, { exact: true }).and(header.locator("input:visible"));
  const labelledVisibleCount = await visibleByLabel.count();
  const labelledVisibleId = labelledVisibleCount === 1 ? await visibleByLabel.getAttribute("id") : null;
  const info =
    count === 1
      ? await textbox.evaluate((input) => {
          const searchIds = [...document.querySelectorAll("header form input")].map((el) => el.id);
          return {
            id: input.id,
            labels: [...input.labels].map((label) => ({
              text: label.textContent?.trim() ?? "",
              htmlFor: label.htmlFor,
            })),
            ariaLabel: input.getAttribute("aria-label"),
            ariaLabelledBy: input.getAttribute("aria-labelledby"),
            searchIds,
            uniqueSearchIds: searchIds.every((id) => id.length > 0) && new Set(searchIds).size === searchIds.length,
          };
        })
      : null;
  return { textbox, count, labelledVisibleCount, labelledVisibleId, info };
}

function labelOk(state, spec) {
  const info = state.info;
  return (
    state.count === 1 &&
    state.labelledVisibleCount === 1 &&
    state.labelledVisibleId === info?.id &&
    Boolean(info) &&
    info.id.length > 0 &&
    info.labels.length === 1 &&
    info.labels[0].text === spec.label &&
    info.labels[0].htmlFor === info.id &&
    info.ariaLabel === null &&
    info.ariaLabelledBy === null &&
    info.uniqueSearchIds
  );
}

async function waitForSearchResult(page, expectedLangParam) {
  await page.waitForFunction(
    ({ expectedLang, query }) => {
      if (location.pathname !== "/contest") return false;
      const params = new URLSearchParams(location.search);
      return params.get("q") === query && params.get("lang") === expectedLang;
    },
    { expectedLang: expectedLangParam, query: QUERY },
    { timeout: 15000 },
  );
}

async function collectSubmission(page, spec) {
  const submitted = await waitForSearchResult(page, spec.expectedLangParam)
    .then(() => true)
    .catch(() => false);
  const state = await page.evaluate(() => {
    const params = new URLSearchParams(location.search);
    return {
      pathname: location.pathname,
      q: params.get("q"),
      lang: params.get("lang"),
      htmlLang: document.documentElement.lang,
    };
  });
  return {
    submitted,
    state,
    ok:
      submitted &&
      state.pathname === "/contest" &&
      state.q === QUERY &&
      state.lang === spec.expectedLangParam &&
      state.htmlLang === spec.htmlLang,
  };
}

async function runScenario(browser, { record, ignoreConsole }, { spec, viewport, name, run }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = trackErrors(page, ignoreConsole);
  try {
    await page.goto(`${BASE}/?lang=${spec.lang}`, { waitUntil: "networkidle", timeout: 30000 });
    await run(page);
    record(
      "mobile search label",
      `${spec.lang} ${name} checks have no console errors`,
      errors.length === 0,
      [...new Set(errors)].slice(0, 2).join(" | ").slice(0, 160),
    );
  } catch (error) {
    record("mobile search label", `${spec.lang} ${name} search checks`, false, error.message.slice(0, 160));
  } finally {
    await context.close();
  }
}

export async function suiteMobileSearchLabel(browser, { record, group, ignoreConsole }) {
  group("mobile search label");

  for (const spec of CASES) {
    await runScenario(
      browser,
      { record, ignoreConsole },
      {
        spec,
        viewport: { width: 390, height: 844 },
        name: "390px mobile",
        run: async (page) => {
          const header = page.locator("header");
          await header.getByRole("button", { name: spec.menu, exact: true }).click();
          await header.locator("form input:visible").waitFor({ state: "visible", timeout: 10000 });

          const state = await readSearchState(header, spec);
          record(
            "mobile search label",
            `${spec.lang} 390px explicit label locates the unique visible mobile search box`,
            labelOk(state, spec),
            JSON.stringify({
              count: state.count,
              labelledVisibleCount: state.labelledVisibleCount,
              labelledVisibleId: state.labelledVisibleId,
              info: state.info,
            }),
          );

          const textbox = state.textbox;
          await header.getByRole("button", { name: spec.close, exact: true }).focus();
          await page.keyboard.press("Tab");
          const focused = await textbox.evaluate((input) => document.activeElement === input).catch(() => false);
          record(
            "mobile search label",
            `${spec.lang} 390px keyboard Tab focuses the labelled mobile search input`,
            focused,
            JSON.stringify({ activeId: await page.evaluate(() => document.activeElement?.id ?? "") }),
          );

          await page.keyboard.type(QUERY);
          const afterTyping = {
            count: await textbox.count(),
            value: await textbox.inputValue().catch(() => null),
          };
          record(
            "mobile search label",
            `${spec.lang} 390px accessible name remains the explicit label after typing`,
            afterTyping.count === 1 && afterTyping.value === QUERY,
            JSON.stringify(afterTyping),
          );

          await page.keyboard.press("Enter");
          const result = await collectSubmission(page, spec);
          record(
            "mobile search label",
            `${spec.lang} 390px Enter submits the query and preserves the language`,
            result.ok,
            JSON.stringify(result),
          );
        },
      },
    );

    await runScenario(
      browser,
      { record, ignoreConsole },
      {
        spec,
        viewport: { width: 1440, height: 900 },
        name: "desktop",
        run: async (page) => {
          const header = page.locator("header");
          await header.locator("form input:visible").waitFor({ state: "visible", timeout: 10000 });

          const state = await readSearchState(header, spec);
          record(
            "mobile search label",
            `${spec.lang} desktop keeps the explicit label and unique search input ids`,
            labelOk(state, spec),
            JSON.stringify({
              count: state.count,
              labelledVisibleCount: state.labelledVisibleCount,
              labelledVisibleId: state.labelledVisibleId,
              info: state.info,
            }),
          );

          const textbox = state.textbox;
          await textbox.fill(QUERY);
          const afterFill = {
            count: await textbox.count(),
            value: await textbox.inputValue().catch(() => null),
          };
          await textbox.press("Enter");
          const result = await collectSubmission(page, spec);
          record(
            "mobile search label",
            `${spec.lang} desktop search still submits the query and preserves the language`,
            afterFill.count === 1 && afterFill.value === QUERY && result.ok,
            JSON.stringify({ afterFill, result }),
          );
        },
      },
    );
  }
}
