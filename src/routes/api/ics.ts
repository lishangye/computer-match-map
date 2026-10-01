import { createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { catalogIcsEvents, buildIcs, overlapsMonth } from "@/lib/contest";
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
 *   `category=<key>`  only one category (oi | algorithm | ctf | systems | dev | online)
 *   `year=YYYY`       only phases starting in this year
 *   `month=1..12`     only phases overlapping this month (implies `year`)
 */
export const Route = createFileRoute("/api/ics")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const lang: Lang = url.searchParams.get("lang") === "en" ? "en" : "zh";
        const slug = url.searchParams.get("contest");
        const category = url.searchParams.get("category");
        const year = Number(url.searchParams.get("year"));
        const month = Number(url.searchParams.get("month"));

        let contests = await listPublicContests();
        if (slug) {
          contests = contests.filter((contest) => contest.slug === slug);
        } else if (category && category !== "all") {
          contests = contests.filter((contest) => contest.category === category);
        }
        if (!slug && month >= 1 && month <= 12 && Number.isInteger(year)) {
          contests = contests.filter((contest) =>
            contest.season.some((phase) => overlapsMonth(phase, year, month)),
          );
        } else if (!slug && Number.isInteger(year) && year >= 2000) {
          contests = contests.filter((contest) =>
            contest.season.some((phase) => phase.start.startsWith(`${year}-`)),
          );
        }

        const t = dictionary[lang];
        const events = catalogIcsEvents(contests, lang, (phase) => t.phase[phase] ?? phase);
        const body = buildIcs(events, { name: lang.toUpperCase(), refresh: "P1D" });

        return new Response(body, {
          headers: {
            "content-type": "text/calendar; charset=utf-8",
            "content-disposition": `inline; filename="atlas-${lang}.ics"`,
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
