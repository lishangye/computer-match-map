import { Link } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

export type Crumb = { name: string; path?: string };

/** Visible breadcrumb trail; the last item is the current page. */
export function Breadcrumbs({ items, testId = "breadcrumb" }: { items: Crumb[]; testId?: string }) {
  const { lang, t } = useI18n();
  return (
    <nav aria-label={t.breadcrumb} data-testid={testId} className="min-w-0">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.path ?? item.name}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              {!last && item.path ? (
                <Link
                  to={item.path as "/"}
                  search={langSearch(lang)}
                  className="max-w-full truncate underline-offset-4 hover:text-fg hover:underline"
                >
                  {item.name}
                </Link>
              ) : (
                <span
                  aria-current={last ? "page" : undefined}
                  className="max-w-full truncate text-fg"
                >
                  {item.name}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
