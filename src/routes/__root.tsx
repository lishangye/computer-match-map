import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Contest } from "@/data/types";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { I18nProvider } from "@/lib/i18n";
import { AtlasProvider } from "@/lib/atlas-state";
import { listHiddenContestSlugs, listPublicContests } from "@/lib/admin/console.functions";
import { Shell } from "@/components/shell";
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
  loader: async ({ location }): Promise<{ catalog: Contest[] | null; hiddenSlugs: string[] }> => {
    if (location.pathname.startsWith("/api/")) {
      return { catalog: null, hiddenSlugs: [] };
    }
    try {
      const [catalog, hiddenSlugs] = await Promise.all([
        listPublicContests(),
        listHiddenContestSlugs(),
      ]);
      return { catalog, hiddenSlugs };
    } catch (err) {
      console.error("[catalog] public read failed", err);
      return { catalog: null, hiddenSlugs: [] };
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "赛图 Contest Atlas" },
      { name: "description", content: "计算机竞赛介绍与赛程。Contest introductions and schedules." },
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
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
    ],
  }),
  component: RootDocument,
});

function RootDocument() {
  const data = Route.useLoaderData();
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <I18nProvider>
              <AtlasProvider storeCatalog={data.catalog} initialHiddenSlugs={data.hiddenSlugs}>
                <Shell>
                  <Outlet />
                </Shell>
              </AtlasProvider>
            </I18nProvider>
          </AuthProvider>
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  );
}
