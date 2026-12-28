import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useAtlas } from "@/lib/atlas-state";
import { StarInvite, useStarInvite } from "@/components/star-invite";
import { cn } from "@/lib/cn";
import type { PhaseKey } from "@/data/types";
import {
  buildSavedJson,
  downloadText,
  exportFilename,
  importSavedJson,
  savedIcsEvents,
} from "@/lib/export";
import { buildIcs } from "@/lib/contest";

type Props = { className?: string };

/**
 * Export / import controls for the saved list.
 *
 * Everything here is client-side on purpose: the saved list is already browser
 * state, so a round trip through the server would add a failure mode and buy
 * nothing. The import is validated against the live catalog before any slug is
 * applied, so a stale or hand-edited file cannot push an arbitrary string into
 * a route parameter.
 */
export function SavedExportBar({ className }: Props) {
  const { lang, t } = useI18n();
  const { slugs, catalog, addSaved } = useAtlas();
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const star = useStarInvite();

  const phaseLabel = (phase: PhaseKey) => t.phase[phase] ?? phase;

  const exportJson = () => {
    const ok = downloadText(
      exportFilename("json", lang),
      "application/json",
      buildSavedJson(slugs, catalog, lang),
    );
    setNotice(null);
    if (ok) star.notify();
  };

  const exportIcs = () => {
    const events = savedIcsEvents(slugs, catalog, lang, phaseLabel);
    const body = buildIcs(events, { name: `${t.siteName} · ${t.savedTitle}`, refresh: "P1D" });
    const ok = downloadText(exportFilename("ics", lang), "text/calendar", body);
    setNotice(null);
    if (ok) star.notify();
  };

  const onFile = async (file: File) => {
    const result = importSavedJson(await file.text(), catalog);
    if (result.slugs.length) {
      for (const slug of result.slugs) addSaved(slug);
    }
    const parts: string[] = [];
    if (result.slugs.length) parts.push(t.importedCount.replace("{n}", String(result.slugs.length)));
    if (result.unknown.length) parts.push(t.importUnknown.replace("{n}", String(result.unknown.length)));
    if (result.errors.length) parts.push(t.importInvalid.replace("{n}", String(result.errors.length)));
    setNotice({
      tone: result.errors.length || result.unknown.length ? "warn" : "ok",
      text: parts.length ? parts.join(" ") : t.importNothing,
    });
  };

  const button =
    "inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm font-medium hover:border-fg/30";

  return (
    <div className={cn("rounded-card border border-fg/10 bg-surface p-4", className)}>
      <h2 className="text-base font-semibold">{t.exportTitle}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{t.exportBody}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" data-testid="saved-download-ics" className={button} onClick={exportIcs} disabled={slugs.length === 0}>
          {t.exportIcs}
        </button>
        <button type="button" data-testid="saved-export-json" className={button} onClick={exportJson} disabled={slugs.length === 0}>
          {t.exportJson}
        </button>
        <button type="button" data-testid="saved-import-json" className={button} onClick={() => fileRef.current?.click()}>
          {t.importJson}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void onFile(file);
          }}
        />
      </div>
      {notice ? (
        <p
          className={cn(
            "mt-3 text-sm",
            notice.tone === "ok" ? "text-muted" : "text-accent",
          )}
          role="status"
        >
          {notice.text}
        </p>
      ) : null}
      <StarInvite invite={star} className="mt-3" />
    </div>
  );
}
