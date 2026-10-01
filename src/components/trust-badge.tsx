import type { Lang } from "@/data/types";
import { trustSignals, needsTrustWarning, type TrustSignals } from "@/lib/trust";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/**
 * "How much should I trust these dates?"
 *
 * The catalog is typed by hand from official sites, and the detail page used to
 * print one line — "数据最后更新 2026年7月1日" — which reads exactly the same
 * whether a human checked the record yesterday or nobody has opened it since
 * the seed. `updated_at` cannot answer that question, because re-checking a
 * contest and finding nothing changed does not write the row.
 *
 * So this renders BOTH stamps, and the "not checked" case is stated rather than
 * implied. A verified date and a merely-recent one must not look alike.
 *
 * Presentation rules worth keeping:
 *  - a neutral line for `fresh`. Badges that appear on nearly every record stop
 *    being read, so the warning is reserved for `stale` and `unknown`.
 *  - the verified date is always shown, even when the record is old, because the
 *    reader can judge a date they are given and not one they are not.
 */
export function TrustBadge({
  updatedAt,
  verifiedAt,
  lang,
  className,
}: {
  updatedAt?: string;
  verifiedAt?: string;
  lang?: Lang;
  className?: string;
}) {
  const i18n = useI18n();
  const signals = trustSignals({ updatedAt, verifiedAt }, lang ?? i18n.lang);
  const { t } = i18n;
  return (
    <p className={cn("text-xs text-muted", className)} data-trust={signals.verdict}>
      {renderLine(signals, t, i18n.lang)}
    </p>
  );
}

function renderLine(
  signals: TrustSignals,
  t: ReturnType<typeof useI18n>["t"],
  lang: Lang,
): string {
  if (signals.verdict === "verified") {
    // Prefer the verification date. Falling back to the write date would claim
    // a check happened on a day it may not have.
    const when = signals.verifiedLabel ?? signals.updatedLabel ?? "—";
    return `${t.trustVerified} · ${t.trustVerifiedOn.replace("{n}", when)}`;
  }
  if (signals.verdict === "stale") {
    return `${t.trustStale} · ${t.trustStaleBody.replace("{n}", String(signals.staleDays ?? 0))}`;
  }
  if (signals.verdict === "unknown") {
    return `${t.trustUnknown} · ${lang === "en" ? t.trustUnknownBody : t.trustUnknownBody}`;
  }
  // `fresh` — plus an explicit "not verified", because a recent write is not a
  // check and the reader is here to decide whether to register.
  const when = signals.updatedLabel ?? "—";
  return `${t.lastUpdated} ${when} · ${t.trustUnverified}`;
}

/**
 * A prominent block for the top of a detail page.
 *
 * Only renders for `stale` and `unknown` — see `needsTrustWarning`. On a
 * verified or recent record this returns `null`, so callers can mount it
 * unconditionally.
 */
export function TrustWarning({
  updatedAt,
  verifiedAt,
  lang,
  className,
}: {
  updatedAt?: string;
  verifiedAt?: string;
  lang?: Lang;
  className?: string;
}) {
  const i18n = useI18n();
  const signals = trustSignals({ updatedAt, verifiedAt }, lang ?? i18n.lang);
  if (!needsTrustWarning(signals)) return null;
  const warn = signals.verdict === "stale";
  return (
    <div
      role="note"
      data-trust-warning={signals.verdict}
      className={cn(
        "rounded-card border px-4 py-3 text-sm",
        warn ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-fg/15 bg-surface text-muted",
        className,
      )}
    >
      <p className="font-medium">{warn ? i18n.t.trustStale : i18n.t.trustUnknown}</p>
      <p className="mt-1 leading-relaxed">
        {warn
          ? i18n.t.trustStaleBody.replace("{n}", String(signals.staleDays ?? 0))
          : i18n.t.trustUnknownBody}
      </p>
    </div>
  );
}
