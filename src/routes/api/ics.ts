import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { buildIcs } from "@/lib/contest";
import { selectIcsEvents } from "@/lib/ics-filter";
import { PUBLIC_ICS_CACHE_CONTROL, personalIcsFeedResponse } from "@/lib/personal-ics-response";
import { listPublicContests } from "@/lib/admin/console.functions";
import { dictionary } from "@/i18n/dictionary";

/**
 * Subscribable calendar feed: `webcal://<host>/api/ics`.
 *
 * The per-contest `.ics` buttons are one-shot downloads, so a date correction
 * never reaches anyone who already exported. A calendar app polling this URL
 * re-reads it on `REFRESH-INTERVAL` and picks the change up on its own — that
 * is the difference between a file and a feed.
 *
 * Query (all optional):
 *   `lang=zh|en`      which language the summaries are written in
 *   `contest=<slug>`  only this contest (overrides `category`/`year`/`month`)
 *   `category=<key>`  only one category (oi | algorithm | ctf | systems | dev | online | ai)
 *   `year=YYYY`       only phases starting in this year
 *   `month=1..12`     only phases overlapping this month (defaults to the current year)
 *                     Period filters apply per phase after full-season event
 *                     generation, so UIDs stay stable across filters.
 *   `token=<token>`   personal feed: only the token owner's public favorites.
 *                     Invalid tokens return 401. Private responses carry
 *                     `Cache-Control: private, no-store` so a shared CDN never
 *                     caches one reader's calendar for another.
 */
export const Route = createFileRoute("/api/ics")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const lang: Lang = url.searchParams.get("lang") === "zh" ? "zh" : "en";
        const t = dictionary[lang];
        const phaseLabel = (phase: keyof typeof t.phase) => t.phase[phase] ?? phase;
        const catalog = await listPublicContests();

        if (url.searchParams.has("token")) {
          const { lookupPersonalIcsToken } = await import("@/lib/personal-ics.server");
          const personal = await personalIcsFeedResponse({
            token: url.searchParams.get("token"),
            lang,
            catalog,
            phaseLabel,
            lookup: lookupPersonalIcsToken,
          });
          return new Response(personal.body, {
            status: personal.status,
            headers: personal.headers,
          });
        }

        const events = selectIcsEvents(
          catalog,
          {
            contest: url.searchParams.get("contest"),
            category: url.searchParams.get("category"),
            year: url.searchParams.get("year"),
            month: url.searchParams.get("month"),
          },
          lang,
          (phase) => t.phase[phase] ?? phase,
        );
        const body = buildIcs(events, { name: lang.toUpperCase(), refresh: "P1D" });

        return new Response(body, {
          headers: {
            "content-type": "text/calendar; charset=utf-8",
            "content-disposition": `inline; filename="atlas-${lang}.ics"`,
            "cache-control": PUBLIC_ICS_CACHE_CONTROL,
          },
        });
      },
    },
  },
});
