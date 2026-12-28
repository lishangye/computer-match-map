/**
 * One-shot `.ics` download links on the site point at `/api/ics`.
 *
 * A plain `<a download>` click tells us nothing about whether the server
 * actually returned a calendar: a 500 page or a cancelled request looks the
 * same as a download from JavaScript's point of view. Fetching the feed first
 * lets us confirm it is a real `text/calendar` response before handing the
 * generated Blob to the browser, so callers only treat verified exports as
 * success.
 */

/** Extract a safe filename from a `Content-Disposition` header. */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const quoted = /filename="([^"]*)"/i.exec(header);
  const raw = (quoted ? quoted[1] : (/filename=([^;\s]+)/i.exec(header)?.[1] ?? "")).trim();
  if (!raw) return fallback;
  const base = raw.split(/[\\/]/).pop() ?? "";
  return base && base !== "." && base !== ".." ? base : fallback;
}

/** Leave cross-origin links to the browser so an unusual origin config never blocks a download. */
export function isSameOriginUrl(target: string): boolean {
  try {
    return new URL(target, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

export async function downloadIcsLink(url: string, fallbackFilename: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "text/calendar" },
    });
    if (!response.ok) return false;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/calendar")) return false;
    const body = await response.text();
    if (!body.startsWith("BEGIN:VCALENDAR") || !body.includes("END:VCALENDAR")) return false;
    const filename = filenameFromDisposition(
      response.headers.get("content-disposition"),
      fallbackFilename,
    );
    const blob = new Blob([body], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(href);
    return true;
  } catch {
    return false;
  }
}
