import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { buildFeedLinks } from "@/lib/calendar-links";
import { useIcsDownloadLink } from "@/lib/use-ics-download";
import { IcsDownloadFeedback } from "@/components/ics-download-feedback";
import { StarInvite, useStarInvite } from "@/components/star-invite";
import { cn } from "@/lib/cn";

type Props = {
  /** Narrow the feed to one contest instead of the whole catalog. */
  slug?: string;
  year?: number;
  month?: number;
  /** Buttons only — for sitting inside an existing header row. */
  compact?: boolean;
  className?: string;
};

/**
 * Subscribe-to-schedule card.
 *
 * The `.ics` buttons elsewhere are one-shot downloads — a corrected date never
 * reaches anyone who already exported. This points at `/api/ics`, which a
 * calendar app can re-poll, so corrections land on their own. The same link
 * feeds Google, Apple and Outlook so the calendar page, contest detail and home
 * subscribe bar never disagree.
 *
 * The absolute origin is only known in the browser here, so the external
 * subscription links appear after mount; the plain download (a relative URL,
 * valid anywhere) is what the first paint shows.
 */
export function SubscribeCard({ slug, year, month, compact = false, className }: Props) {
  const { lang, t } = useI18n();
  const [origin, setOrigin] = useState<string | null>(null);
  const star = useStarInvite();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const allLinks = buildFeedLinks({ origin: origin ?? "", lang, name: t.siteName, slug });
  const monthLinks =
    !slug && year !== undefined && month !== undefined
      ? buildFeedLinks({
          origin: origin ?? "",
          lang,
          name: `${t.siteName} · ${t.months[month - 1]} ${year}`,
          year,
          month,
        })
      : null;
  const downloadHref = monthLinks ? monthLinks.ics : allLinks.ics;
  const icsDownload = useIcsDownloadLink({
    href: downloadHref,
    fallbackFilename: `atlas-${lang}.ics`,
    onSuccess: star.notify,
  });

  const primary =
    "inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg";
  const secondary =
    "inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm text-fg";

  return (
    <section className={cn(compact ? "" : "rounded-card border border-fg/10 bg-surface p-4", className)}>
      {compact ? null : (
        <>
          <h2 className="text-base font-semibold">{t.subscribeTitle}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">{t.subscribeBody}</p>
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {origin ? (
          <>
            <a
              href={allLinks.google}
              target="_blank"
              rel="noreferrer noopener"
              className={primary}
            >
              {t.calendarGoogle}
            </a>
            <a href={allLinks.apple} className={secondary}>
              {t.calendarApple}
            </a>
            <a
              href={allLinks.outlook}
              target="_blank"
              rel="noreferrer noopener"
              className={secondary}
            >
              {t.calendarOutlook}
            </a>
          </>
        ) : null}
        {origin && monthLinks ? (
          <a
            href={monthLinks.apple}
            className="inline-flex h-11 items-center rounded-lg border border-accent/50 px-4 text-sm font-medium text-accent"
          >
            {t.subscribeMonth}
          </a>
        ) : null}
        {/* Always available: a relative URL works over plain http too, which is
            where `webcal://` is unavailable (localhost, LAN, file previews). */}
        <a
          href={downloadHref}
          className={cn(secondary, icsDownload.pending && "opacity-60")}
          download
          onClick={icsDownload.onClick}
          aria-busy={icsDownload.pending || undefined}
          aria-disabled={icsDownload.pending}
          data-testid="subscribe-card-ics"
        >
          {t.downloadIcs}
        </a>
      </div>
      <IcsDownloadFeedback
        failed={icsDownload.failed}
        onRetry={icsDownload.retry}
        className="mt-2"
      />
      <StarInvite invite={star} className={compact ? "mt-2" : "mt-3"} />
    </section>
  );
}
