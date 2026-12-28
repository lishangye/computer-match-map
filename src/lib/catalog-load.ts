// Relative imports, not `@/`: exercised by `node --test` via catalog-load.test.ts.
import type { Lang } from "../data/types.ts";
import { dictionary } from "../i18n/dictionary.ts";

/**
 * Retryable failure semantics for public catalog/data reads.
 *
 * A real empty catalog is a valid 200/empty state (and for data-driven topic
 * routes a normal 404); a transient database/read failure is not. Routes must
 * let this error reach the route error boundary, which returns a 5xx response
 * with `Cache-Control: no-store` and `Retry-After` instead of caching an empty
 * page or pretending the topic does not exist.
 */
export const PUBLIC_DATA_UNAVAILABLE_RETRY_SECONDS = 60;

export const PUBLIC_DATA_UNAVAILABLE_MESSAGE =
  "Contest Atlas public data is temporarily unavailable. Please retry shortly.";

export class PublicDataUnavailableError extends Error {
  readonly status = 503;
  readonly statusText = "Service Unavailable";

  constructor(cause?: unknown) {
    super(PUBLIC_DATA_UNAVAILABLE_MESSAGE, cause === undefined ? undefined : { cause });
    this.name = "PublicDataUnavailableError";
  }
}

export function isPublicDataUnavailableError(error: unknown): error is PublicDataUnavailableError {
  return error instanceof PublicDataUnavailableError;
}

/**
 * Run a public data reader and translate any rejection into a safe, retryable
 * error. The original error (SQL text, connection details, hostnames) is kept
 * only as `cause` for server-side logs and is never used as the response text.
 */
export async function loadPublicDataOrThrow<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    console.error("[atlas] public data read failed", error);
    throw new PublicDataUnavailableError(error);
  }
}

/** Bilingual UI copy for the route error boundary; pure so tests cover both locales. */
export function catalogUnavailableCopy(lang: Lang): {
  title: string;
  body: string;
  retry: string;
  home: string;
} {
  const dict = dictionary[lang];
  return {
    title: dict.catalogUnavailableTitle,
    body: dict.catalogUnavailableBody,
    retry: dict.catalogUnavailableRetry,
    home: dict.catalogUnavailableHome,
  };
}

/**
 * Headers for SSR route error responses. TanStack Start invokes a route's
 * `headers` hook with `match.status === "error"` for a loader failure; only
 * that case gets no-store/retry guidance so successful pages keep default
 * caching.
 */
export function catalogErrorHeaders(context: {
  match?: { status?: string };
}): Record<string, string> | undefined {
  if (context.match?.status !== "error") return undefined;
  return {
    "cache-control": "no-store, max-age=0",
    "retry-after": String(PUBLIC_DATA_UNAVAILABLE_RETRY_SECONDS),
  };
}

/**
 * Explicit 503 response for server routes (the sitemap) when public data cannot
 * be read. Never includes the underlying error or its message.
 */
export function publicDataUnavailableResponse(): Response {
  return new Response("Service temporarily unavailable. Please retry shortly.\n", {
    status: 503,
    statusText: "Service Unavailable",
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "retry-after": String(PUBLIC_DATA_UNAVAILABLE_RETRY_SECONDS),
    },
  });
}
