import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

export function IcsDownloadFeedback({
  failed,
  onRetry,
  className,
}: {
  failed: boolean;
  onRetry: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  if (!failed) return null;

  return (
    <div
      role="alert"
      data-testid="ics-download-error"
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-relaxed text-accent",
        className,
      )}
    >
      <span>{t.icsDownloadFailed}</span>
      <button
        type="button"
        onClick={onRetry}
        data-testid="ics-download-retry"
        className="font-medium underline underline-offset-4 hover:text-fg"
      >
        {t.icsDownloadRetry}
      </button>
    </div>
  );
}
