import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Star, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/** Link to the repository landing page; no personal feed URL or token is ever attached. */
export const REPOSITORY_URL = "https://github.com/lishangye/computer-match-map";

/** Remember a dismissal across visits so the invitation does not nag. */
const DISMISSED_KEY = "atlas-star-invite-dismissed";

type StarInviteContextValue = {
  activeId: string | null;
  dismissed: boolean;
  notify: (id: string) => void;
  dismiss: (id: string) => void;
};

const StarInviteContext = createContext<StarInviteContextValue | null>(null);

/**
 * One global slot for the post-calendar Star invitation.
 *
 * Several controls can complete a calendar action on the same page (the
 * subscribe card, the per-phase download buttons, the saved-list export bar).
 * Keeping the active row in one provider means only the control the reader just
 * used renders the invite: no duplicate rows, no stacking, and dismissing it
 * suppresses later invitations.
 */
export function StarInviteProvider({ children }: { children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const dismissedRef = useRef(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(DISMISSED_KEY) === "1";
      dismissedRef.current = stored;
      setDismissed(stored);
    } catch {
      // Storage can be unavailable (private mode / blocked cookies). The
      // in-memory state still prevents repeat prompts during this visit.
    }
  }, []);

  const notify = useCallback((id: string) => {
    if (dismissedRef.current) return;
    setActiveId(id);
  }, []);

  const dismiss = useCallback((id: string) => {
    dismissedRef.current = true;
    try {
      window.localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Keep the dismissal in memory when storage is unavailable.
    }
    setDismissed(true);
    setActiveId((current) => (current === id ? null : current));
  }, []);

  const value = useMemo(
    () => ({ activeId, dismissed, notify, dismiss }),
    [activeId, dismissed, notify, dismiss],
  );

  return <StarInviteContext.Provider value={value}>{children}</StarInviteContext.Provider>;
}

export type StarInviteController = {
  visible: boolean;
  notify: () => void;
  dismiss: () => void;
};

// The provider, hook and row belong together: splitting them just to satisfy
// Fast Refresh would add a module for no runtime benefit.
// eslint-disable-next-line react-refresh/only-export-components
export function useStarInvite(): StarInviteController {
  const id = useId();
  const context = useContext(StarInviteContext);
  if (!context) throw new Error("useStarInvite must be used inside StarInviteProvider");
  return useMemo(
    () => ({
      visible: !context.dismissed && context.activeId === id,
      notify: () => context.notify(id),
      dismiss: () => context.dismiss(id),
    }),
    [context, id],
  );
}

export function StarInvite({
  invite,
  className,
}: {
  invite: StarInviteController;
  className?: string;
}) {
  const { t } = useI18n();
  if (!invite.visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="star-invite"
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm leading-relaxed",
        className,
      )}
    >
      <Star className="size-4 shrink-0 text-accent" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-fg">{t.starInvite}</span>
      <a
        href={REPOSITORY_URL}
        target="_blank"
        rel="noreferrer noopener"
        data-testid="star-invite-link"
        className="shrink-0 font-medium text-accent underline underline-offset-4 hover:text-fg"
      >
        {t.starInviteLink}
      </a>
      <button
        type="button"
        onClick={invite.dismiss}
        aria-label={t.starInviteDismiss}
        data-testid="star-invite-dismiss"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:text-fg"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
