import { Link } from "@tanstack/react-router";
import type { ContestQuery, Lang } from "@/data/types";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { langSearch } from "@/lib/site";

type PillId = "online" | "prize10k" | "cash" | "closing7" | "open" | "ai" | "saved";

type Pill = {
  id: PillId;
  label: string;
  params: Partial<ContestQuery>;
  active: (search: ContestQuery) => boolean;
  toggle: (search: ContestQuery) => Partial<ContestQuery>;
};

export function QuickFilterPills({
  lang,
  mode,
  search = {},
  onToggle,
  className,
}: {
  lang: Lang;
  mode: "link" | "toggle";
  search?: ContestQuery;
  onToggle?: (partial: Partial<ContestQuery>) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const pills: Pill[] = [
    {
      id: "online",
      label: t.qfOnline,
      params: { venue: "online" },
      active: (value) => value.venue === "online",
      toggle: (value) => ({ venue: value.venue === "online" ? undefined : "online" }),
    },
    {
      id: "prize10k",
      label: t.qfPrize10k,
      params: { minPrize: 10000 },
      active: (value) => (value.minPrize ?? 0) >= 10000,
      toggle: (value) => ({
        minPrize: (value.minPrize ?? 0) >= 10000 ? undefined : 10000,
      }),
    },
    {
      id: "cash",
      label: t.qfCash,
      params: { minPrize: 1 },
      active: (value) => (value.minPrize ?? 0) >= 1,
      toggle: (value) => ({
        minPrize: (value.minPrize ?? 0) >= 1 ? undefined : 1,
      }),
    },
    {
      id: "closing7",
      label: t.qfClosing7,
      params: { closingDays: 7 },
      active: (value) => value.closingDays === 7,
      toggle: (value) => ({ closingDays: value.closingDays === 7 ? undefined : 7 }),
    },
    {
      id: "open",
      label: t.qfOpen,
      params: { audience: "open" },
      active: (value) => value.audience === "open",
      toggle: (value) => ({ audience: value.audience === "open" ? undefined : "open" }),
    },
    {
      id: "ai",
      label: t.qfAi,
      params: { category: "ai" },
      active: (value) => value.category === "ai",
      toggle: (value) => ({ category: value.category === "ai" ? undefined : "ai" }),
    },
    {
      id: "saved",
      label: t.qfSaved,
      params: { saved: true },
      active: (value) => Boolean(value.saved),
      toggle: (value) => ({ saved: value.saved ? undefined : true }),
    },
  ];

  return (
    <div data-testid="quick-filter-pills" className={cn("flex flex-wrap gap-2", className)}>
      {pills.map((pill) => {
        const base =
          "inline-flex h-11 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium transition-colors";
        if (mode === "link") {
          return (
            <Link
              key={pill.id}
              to="/contest"
              search={{ ...pill.params, ...langSearch(lang) }}
              data-testid={`quick-filter-${pill.id}`}
              className={cn(base, "border-fg/15 text-fg hover:border-accent/50 hover:text-accent")}
            >
              {pill.label}
            </Link>
          );
        }
        const pressed = pill.active(search);
        return (
          <button
            key={pill.id}
            type="button"
            aria-pressed={pressed}
            data-testid={`quick-filter-${pill.id}`}
            onClick={() => onToggle?.(pill.toggle(search))}
            className={cn(
              base,
              pressed
                ? "border-accent bg-accent text-bg"
                : "border-fg/15 text-fg hover:border-accent/50",
            )}
          >
            {pill.label}
          </button>
        );
      })}
    </div>
  );
}
