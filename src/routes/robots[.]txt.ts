import { createFileRoute } from "@tanstack/react-router";
import { requestOrigin } from "@/lib/site.server";

/**
 * `robots.txt` — points crawlers at the sitemap and keeps the auth/admin
 * surfaces out of the index. Without it, `/login` and `/admin-console/*` are
 * just as discoverable as the contest pages.
 */
export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async () => {
        const origin = requestOrigin();
        const body = [
          "User-agent: *",
          "Allow: /",
          "Disallow: /admin",
          "Disallow: /admin-console",
          "Disallow: /account",
          "Disallow: /saved",
          "Disallow: /login",
          "Disallow: /api/",
          "",
          `Sitemap: ${origin}/sitemap.xml`,
          "",
        ].join("\n");

        return new Response(body, {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
