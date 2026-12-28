import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getReminders } from "@/lib/reminders.functions";
import { deadlineLabel, type Reminder } from "@/lib/reminders";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { langSearch } from "@/lib/site";

/**
 * "Closing soon" — the on-site half of the notification feature.
 *
 * Before this, the only mechanism was a calendar the reader had to remember to
 * subscribe to, and `nextDeadline` existed purely as a sort key: nothing on the
 * site ever said a deadline was approaching. This panel is that missing half.
 *
 * Renders nothing at all when there is no deadline in the window. A permanently
 * visible empty module is worse than no module — it teaches readers to scroll
 * past it.
 */
export function ReminderPanel({ className }: { className?: string }) {
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const { data, isPending } = useQuery({
    queryKey: ["reminders", lang],
    queryFn: () => getReminders(),
    // The catalog changes on the operator's schedule, not the reader's. A short
    // stale window keeps a page open across an edit from showing a deadline
    // that has already moved, without hammering the server.
    staleTime: 60_000,
  });

  if (isPending) {
    return <div className="h-24 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }
  // Disabled is a real state, not an error: the reader turned it off, and
  // saying so is more useful than rendering an empty list.
  if (data && !data.enabled) {
    return (
      <section className={cn("rounded-card border border-fg/10 bg-surface p-4 text-sm text-muted", className)}>
        {t.remindersOff}
      </section>
    );
  }
  const rows = data?.reminders ?? [];
  if (rows.length === 0) return null;

  const shown = open ? rows : rows.slice(0, 4);

  return (
    <section
      aria-labelledby="reminders-title"
      data-testid="reminder-panel"
      className={cn("rounded-card border border-accent/40 bg-accent/5 p-4", className)}
    >
      <h2 id="reminders-title" className="text-lg font-semibold">
        {t.remindersTitle}
      </h2>
      <p className="mt-1 text-sm text-muted">{t.remindersBody}</p>
      <ul className="mt-3 space-y-2">
        {shown.map((row) => (
          <ReminderRow key={`${row.slug}-${row.phase}-${row.date}`} row={row} />
        ))}
      </ul>
      {rows.length > 4 ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-3 cursor-pointer text-sm font-medium text-accent underline-offset-4 hover:underline"
        >
          {open ? t.close : t.viewAllWithCount.replace("{n}", String(rows.length))}
        </button>
      ) : null}
    </section>
  );
}

function ReminderRow({ row }: { row: Reminder }) {
  const { lang, t } = useI18n();
  const name = lang === "zh" ? row.name.zh : row.name.en;
  const what = row.kind === "registration" ? t.reminderRegistration : t.reminderStart;
  return (
    <li
      data-testid="reminder-row"
      data-days-left={row.daysLeft}
      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg border border-fg/10 bg-surface px-3 py-2"
    >
      <div className="min-w-0">
        <Link
          to="/contest/$slug"
          params={{ slug: row.slug }}
          search={langSearch(lang)}
          className="font-medium underline-offset-4 hover:underline"
        >
          {name}
        </Link>
        <p className="text-xs text-muted">
          {what} · {row.date}
        </p>
      </div>
      <span
        className={cn(
          "shrink-0 text-sm font-medium",
          row.daysLeft <= 3 ? "text-accent" : "text-muted",
        )}
      >
        {deadlineLabel(row, lang)}
      </span>
    </li>
  );
}
