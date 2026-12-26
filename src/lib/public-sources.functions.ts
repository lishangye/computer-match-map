import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { todayISO } from "@/lib/contest";
import { listPublic } from "@/lib/contests-store.server";
import {
  buildPublicSourcesDashboard,
  type PublicSourcesDashboard,
} from "@/lib/public-sources";

type SourceDbRow = {
  id: number;
  contest_slug: string;
  kind: string;
  label_zh: string;
  label_en: string;
  href: string;
  checked_at: string | null;
  broken: boolean;
};

/**
 * Public read-only data for `/sources`.
 *
 * Both queries select only the columns the public dashboard needs: admin
 * contest notes, `verified_by` / `updated_by`, user IDs and emails are never
 * selected into this handler, and `buildPublicSourcesDashboard` whitelists the
 * final payload again. Hidden and ended contests are excluded by `listPublic`
 * and by the pure builder.
 */
export const getPublicSourcesDashboard = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicSourcesDashboard> => {
    const today = todayISO();
    const rows = await listPublic({ today });
    const sql = await getSql();
    const sources = await sql.query<SourceDbRow>(
      `select s.id, s.contest_slug, s.kind, s.label_zh, s.label_en, s.href,
              s.checked_at::text as checked_at, s.broken
         from contest_sources s
         join contests c on c.slug = s.contest_slug
        where c.hidden = false
        order by s.contest_slug, s.sort_order, s.id`,
      [],
    );
    return buildPublicSourcesDashboard(
      {
        contests: rows.map((contest) => ({
          slug: contest.slug,
          name_zh: contest.name_zh,
          name_en: contest.name_en,
          short_zh: contest.short_zh,
          short_en: contest.short_en,
          periodic: contest.periodic,
          season: contest.season,
          hidden: false,
          updatedAt: contest.updated_at,
          verifiedAt: contest.verified_at ?? undefined,
        })),
        sources: sources.map((source) => ({
          id: Number(source.id),
          contestSlug: source.contest_slug,
          kind: source.kind,
          labelZh: source.label_zh,
          labelEn: source.label_en,
          href: source.href,
          checkedAt: source.checked_at,
          broken: Boolean(source.broken),
        })),
      },
      today,
    );
  },
);
