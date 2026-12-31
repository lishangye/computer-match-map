import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import type { Contest } from "@/data/types";
import { MonthCalendar } from "@/components/month-calendar";
import { I18nProvider, langFromSearchStr } from "@/lib/i18n";
import "@/styles.css";
import fixture from "./month-calendar.json";

const year = new Date().getFullYear() + 1;
const month = fixture.month;

const contests: Contest[] = fixture.days.flatMap((spec) =>
  spec.en.map((shortEn, index) => {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(spec.day).padStart(2, "0")}`;
    const shortZh = spec.zh[index]!;
    return {
      id: `fixture-${spec.day}-${index}`,
      slug: `fixture-${spec.day}-${index}`,
      name_zh: shortZh,
      name_en: shortEn,
      short_zh: shortZh,
      short_en: shortEn,
      category: "algorithm",
      audience: "open",
      format: { team: "individual", venue: "online" },
      organizer_zh: "合成夹具",
      organizer_en: "Synthetic fixture",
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
      official_url: "https://example.com/",
      extra_links: [],
      sites_zh: [],
      sites_en: [],
      season: [
        {
          year,
          phase: "contest",
          start: iso,
          end: iso,
          note_zh: "",
          note_en: "",
        },
      ],
      periodic: false,
      featured: false,
      popularity: 90 - index,
      tags: [],
    };
  }),
);

function FixturePage() {
  return (
    <main className="p-4">
      <div data-testid="month-calendar-fixture" data-year={year} data-month={month}>
        <MonthCalendar year={year} month={month} contests={contests} />
      </div>
    </main>
  );
}

const initialLang = langFromSearchStr(window.location.search);
const rootRoute = createRootRoute({
  component: () => (
    <I18nProvider initialLang={initialLang}>
      <Outlet />
    </I18nProvider>
  ),
});
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: FixturePage,
});
const contestRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/contest/$slug",
  component: () => <p>Contest</p>,
});
const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, contestRoute]),
  history: createMemoryHistory({ initialEntries: [`/${window.location.search}`] }),
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
