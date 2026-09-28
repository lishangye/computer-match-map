import type { ContestStatus } from "@/data/types";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

const style: Record<ContestStatus, string> = {
  open: "bg-accent text-bg",
  ongoing: "bg-fg text-bg",
  upcoming: "border border-accent/50 text-accent",
  ended: "border border-fg/15 text-muted",
  periodic: "border border-fg/15 text-fg",
};

export function StatusChip({ status }: { status: ContestStatus }) {
  const { t } = useI18n();
  const label = {
    open: t.statusOpen,
    upcoming: t.statusUpcoming,
    ongoing: t.statusOngoing,
    ended: t.statusEnded,
    periodic: t.statusPeriodic,
  }[status];
  return (
    <span
      suppressHydrationWarning
      className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium", style[status])}
    >
      {label}
    </span>
  );
}
