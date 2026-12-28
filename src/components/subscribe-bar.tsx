import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Copy } from "lucide-react";
import { buildFeedLinks } from "@/lib/calendar-links";
import { useIcsDownloadLink } from "@/lib/use-ics-download";
import { IcsDownloadFeedback } from "@/components/ics-download-feedback";
import { StarInvite, useStarInvite } from "@/components/star-invite";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { langSearch } from "@/lib/site";

type Props = {
  /** Absolute origin from the route loader; SSR can render real feed links. */
  origin?: string;
  className?: string;
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the selection-based fallback (http or denied permission).
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/**
 * Compact one-click subscribe bar for the home page.
 *
 * Google and Outlook subscriptions need an absolute feed URL, so the route
 * loader supplies the origin; `webcal://` is derived from the same URL so every
 * action points at the exact same `/api/ics` query (including `?lang=zh`).
 */
export function SubscribeBar({ origin = "", className }: Props) {
  const { lang, t } = useI18n();
  const [clientOrigin, setClientOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const star = useStarInvite();

  useEffect(() => {
    if (!origin) setClientOrigin(window.location.origin);
  }, [origin]);

  const effectiveOrigin = origin || clientOrigin;
  const links = buildFeedLinks({
    origin: effectiveOrigin,
    lang,
    name: t.siteName,
  });
  const icsDownload = useIcsDownloadLink({
    href: links.ics,
    fallbackFilename: `atlas-${lang}.ics`,
    onSuccess: star.notify,
  });

  const onCopy = () => {
    setCopyFailed(false);
    void copyText(links.ics).then((ok) => {
      if (!ok) {
        setCopyFailed(true);
        return;
      }
      setCopied(true);
      setCopyFailed(false);
      star.notify();
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  const action =
    "inline-flex h-11 shrink-0 items-center justify-center rounded-lg border border-fg/15 px-4 text-sm font-medium text-fg hover:border-fg/30";

  return (
    <section
      aria-labelledby="subscribe-bar-title"
      data-testid="subscribe-bar"
      className={cn("rounded-card border border-fg/10 bg-surface p-4", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="subscribe-bar-title" className="text-base font-semibold">
            {t.subscribeBarTitle}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t.subscribeBarBody}</p>
        </div>
        <Link
          to="/calendar"
          search={langSearch(lang)}
          className="inline-flex h-11 shrink-0 items-center text-sm font-medium text-accent"
        >
          {t.subscribeViewCalendar} →
        </Link>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={links.google}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="subscribe-google"
          className={cn(action, "border-accent bg-accent text-bg hover:border-accent")}
        >
          {t.calendarGoogle}
        </a>
        <a href={links.apple} data-testid="subscribe-apple" className={action}>
          {t.calendarApple}
        </a>
        <a
          href={links.outlook}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="subscribe-outlook"
          className={action}
        >
          {t.calendarOutlook}
        </a>
        <a
          href={links.ics}
          download
          onClick={icsDownload.onClick}
          aria-busy={icsDownload.pending || undefined}
          aria-disabled={icsDownload.pending}
          data-testid="subscribe-ics"
          className={cn(action, icsDownload.pending && "opacity-60")}
        >
          {t.downloadIcs}
        </a>
        <button
          type="button"
          onClick={onCopy}
          data-testid="subscribe-copy"
          className={cn(action, "gap-1.5")}
        >
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? t.calendarCopied : t.calendarCopyLink}
        </button>
      </div>
      <IcsDownloadFeedback
        failed={icsDownload.failed}
        onRetry={icsDownload.retry}
        className="mt-2"
      />
      {copyFailed ? (
        <p role="alert" data-testid="subscribe-copy-error" className="mt-2 text-sm text-accent">
          {t.calendarCopyFailed}
        </p>
      ) : null}
      <StarInvite invite={star} className="mt-3" />
    </section>
  );
}
