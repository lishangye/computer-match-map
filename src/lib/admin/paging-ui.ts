/**
 * Non-component console helpers.
 *
 * Split out of `ui.tsx` so that file only exports components — a `.tsx` module
 * that also exports hooks and functions breaks React Fast Refresh, which costs
 * a full reload on every edit during console work.
 */
import { useCallback, useState } from "react";

export const PAGE_SIZES = [20, 50, 100, 200] as const;

/**
 * Offset/limit state for one list.
 *
 * `reset` exists because changing a filter must return to page 1: staying on
 * offset 120 with a narrower filter is how you get an empty list that looks
 * like "no results".
 */
export function usePaging(initialLimit = 50) {
  const [limit, setLimitState] = useState(initialLimit);
  const [offset, setOffset] = useState(0);
  const reset = useCallback(() => setOffset(0), []);
  const setLimit = useCallback((next: number) => {
    setLimitState(next);
    setOffset(0);
  }, []);
  return { limit, offset, setLimit, setOffset, reset };
}

/**
 * Hand a generated file to the browser.
 *
 * The body arrives as a string from a server fn, so the export path is a Blob
 * plus a synthetic anchor click rather than a real download URL — which also
 * means no server route has to exist to serve it, and the payload never lands
 * in a log or a referer header.
 */
export function downloadText(filename: string, contentType: string, body: string): void {
  const blob = new Blob([body], { type: contentType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Release the object URL; without this the blob stays pinned until unload.
  URL.revokeObjectURL(url);
}
