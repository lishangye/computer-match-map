import { Link, type ErrorComponentProps } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

const FALLBACK_MESSAGE = "Something went wrong. Try reloading the page. / 页面出错了，请刷新重试。";

/**
 * Default boundary for unexpected errors outside the explicit public-data
 * boundaries. Never render `error.message`: loader/database errors can contain
 * SQL, hostnames or connection details.
 */
export function AppErrorComponent(_props: ErrorComponentProps) {
  return (
    <main
      className={
        "flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center " +
        "bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50"
      }
    >
      <span className="text-red-500" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm break-words text-zinc-500 dark:text-zinc-400">
        {FALLBACK_MESSAGE}
      </p>
    </main>
  );
}

/**
 * Safe, retry-friendly boundary for public data reads (collections, topics,
 * directory, calendar, archive, sources, teams, detail).
 */
export function PublicDataErrorComponent() {
  const { lang, t } = useI18n();
  return (
    <main
      data-testid="public-data-unavailable"
      className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <span className="text-red-500" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-xl font-semibold">{t.catalogUnavailableTitle}</h1>
      <p className="max-w-md text-sm leading-relaxed text-muted">{t.catalogUnavailableBody}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
        >
          {t.catalogUnavailableRetry}
        </button>
        <Link
          to="/"
          search={langSearch(lang)}
          className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm"
        >
          {t.catalogUnavailableHome}
        </Link>
      </div>
    </main>
  );
}
