import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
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
 * calendar app can re-poll, so corrections land on their own.
 *
 * `webcal://` only resolves on an https origin, and the origin is not knowable
 * during SSR. So the webcal links appear only after mount, and the plain
 * download (a relative URL, valid anywhere) is what the first paint shows.
 */
export function SubscribeCard({ slug, year, month, compact = false, className }: Props) {
  const { lang, t } = useI18n();
  const [origin, setOrigin] = useState<string | null>(null);
  // `webcal://` is only resolvable over https — on plain http (localhost, LAN,
  // a file preview) a calendar app cannot fetch it, so the button is withheld
  // there instead of being offered and then failing.
  useEffect(() => {
    if (window.location.protocol === "https:") setOrigin(window.location.origin);
  }, []);

  const query = (extra: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams({ lang });
    if (slug) params.set("contest", slug);
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined) params.set(key, String(value));
    }
    return `/api/ics?${params.toString()}`;
  };

  const allHref = query({});
  const monthHref = slug ? undefined : query({ year, month });
  const webcalAll = origin ? `webcal://${origin.replace(/^https?:\/\//, "")}${allHref}` : null;
  const webcalMonth = origin && monthHref ? `webcal://${origin.replace(/^https?:\/\//, "")}${monthHref}` : null;

  return (
    <section className={cn(compact ? "" : "rounded-card border border-fg/10 bg-surface p-4", className)}>
      {compact ? null : (
        <>
          <h2 className="text-base font-semibold">{t.subscribeTitle}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">{t.subscribeBody}</p>
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {webcalAll ? (
          <a
            href={webcalAll}
            className="inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
          >
            {t.subscribeAll}
          </a>
        ) : null}
        {webcalMonth ? (
          <a
            href={webcalMonth}
            className="inline-flex h-11 items-center rounded-lg border border-accent/50 px-4 text-sm font-medium text-accent"
          >
            {t.subscribeMonth}
          </a>
        ) : null}
        {/* Always available: a relative URL works over plain http too, which is
            where `webcal://` is unavailable (localhost, LAN, file previews). */}
        <a
          href={slug ? allHref : (monthHref ?? allHref)}
          className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm"
          download
        >
          {t.downloadIcs}
        </a>
      </div>
    </section>
  );
}
