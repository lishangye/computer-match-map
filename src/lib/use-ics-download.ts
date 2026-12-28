import { useCallback, useRef, useState, type MouseEvent } from "react";
import { downloadIcsLink, isSameOriginUrl } from "@/lib/calendar-download";

type IcsDownloadOptions = {
  href: string;
  fallbackFilename: string;
  onSuccess: () => void;
};

/**
 * Shared handler for direct `/api/ics` download links.
 *
 * Keeps the native anchor semantics for modifier clicks and cross-origin
 * links, confirms the calendar response before showing success, surfaces a
 * retryable failure state, and ignores repeat clicks while a request is in
 * flight so one click cannot start duplicate downloads.
 */
export function useIcsDownloadLink({ href, fallbackFilename, onSuccess }: IcsDownloadOptions) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const pendingRef = useRef(false);

  const start = useCallback(() => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setFailed(false);
    void downloadIcsLink(href, fallbackFilename).then((ok) => {
      pendingRef.current = false;
      setPending(false);
      if (ok) {
        setFailed(false);
        onSuccess();
      } else {
        setFailed(true);
      }
    });
  }, [href, fallbackFilename, onSuccess]);

  const onClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !isSameOriginUrl(href)
      ) {
        return;
      }
      event.preventDefault();
      start();
    },
    [href, start],
  );

  return { pending, failed, onClick, retry: start };
}
