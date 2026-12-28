import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Contest, Lang } from "@/data/types";
import { AuthProvider } from "@/lib/auth/provider";
import { I18nProvider } from "@/lib/i18n";
import { dictionary } from "@/i18n/dictionary";
import { AtlasProvider } from "@/lib/atlas-state";
import { listHiddenContestSlugs, listPublicContests } from "@/lib/admin/console.functions";
import { fetchSiteOrigin } from "@/lib/seo-loader";
import { Shell } from "@/components/shell";
import { StarInviteProvider } from "@/components/star-invite";
import appCss from "../styles.css?url";

/**
 * One client for the app's lifetime.
 *
 * Module scope, not component state: a client built inside the component would
 * be a NEW cache on every render, which turns `useQuery` into an infinite
 * refetch loop. `staleTime` is generous because the contest catalog and the
 * reminder list change on the operator's schedule, not the reader's — a
 * re-mount should not re-hit the server.
 *
 * This provider was missing until the reminder panel and the account settings
 * adopted react-query; without it every one of those routes threw
 * "No QueryClient set" and rendered the error boundary.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false },
  },
});

export const Route = createRootRoute({
  // The public schedule is the database catalog. Loading it here, instead of
  // painting the seed file and correcting it in an effect, is what keeps the
  // server HTML and the hydrated page on the same dates.
  loader: async ({
    location,
  }): Promise<{ catalog: Contest[] | null; hiddenSlugs: string[]; origin: string; initialLang: Lang }> => {
    // Read `?lang` on the server too, so the SSR body and <html lang> match the
    // URL before hydration instead of flashing the default language first.
    const queryLang = new URLSearchParams(location.searchStr).get("lang");
    const initialLang: Lang = queryLang === "zh" ? "zh" : "en";
    if (location.pathname.startsWith("/api/")) {
      return { catalog: null, hiddenSlugs: [], origin: "", initialLang };
    }
    const origin = await fetchSiteOrigin().catch(() => "");
    try {
      const [catalog, hiddenSlugs] = await Promise.all([
        listPublicContests(),
        listHiddenContestSlugs(),
      ]);
      return { catalog, hiddenSlugs, origin, initialLang };
    } catch (err) {
      console.error("[catalog] public read failed", err);
      return { catalog: null, hiddenSlugs: [], origin, initialLang };
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: dictionary.en.seo.home.title },
      { name: "description", content: dictionary.en.seo.home.desc },
      { name: "theme-color", content: "#0b0f14" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  component: RootDocument,
});

function RootDocument() {
  const data = Route.useLoaderData();
  const htmlLang = data.initialLang === "zh" ? "zh-CN" : "en";
  return (
    <html lang={htmlLang} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <I18nProvider initialLang={data.initialLang}>
              <AtlasProvider storeCatalog={data.catalog} initialHiddenSlugs={data.hiddenSlugs}>
                <StarInviteProvider>
                  <Shell>
                    <Outlet />
                  </Shell>
                </StarInviteProvider>
              </AtlasProvider>
            </I18nProvider>
          </AuthProvider>
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  );
}
