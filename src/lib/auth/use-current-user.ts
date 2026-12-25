import { useEffect, useState } from "react";
import { authClient, authEnabled } from "./client";

/** Normalized user shape used across the app, auth on or off. */
export type AppUser = {
  id: string;
  displayName: string | null;
  primaryEmail: string | null;
  profileImageUrl: string | null;
  /** True when this is the local dev fallback (auth disabled). */
  isDevFallback: boolean;
};

/**
 * Stable fallback user, used ONLY when auth is disabled
 * (`VITE_AUTH_ENABLED=false`). Its id is `"dev-user"` — the SAME id
 * `verify.server.ts` returns server-side — so per-user rows written in that
 * mode belong to one consistent owner.
 */
export const DEV_USER: AppUser = {
  id: "dev-user",
  displayName: "Dev User",
  primaryEmail: "dev@example.com",
  profileImageUrl: null,
  isDevFallback: true,
};

/** `useCurrentUserState()` result: the user plus the session-loading flag. */
export type CurrentUserState = {
  /** The user — `null` BOTH while the session loads and when signed out. */
  user: AppUser | null;
  /** True while the session is still resolving — don't treat `user: null` as signed out yet. */
  isPending: boolean;
};

/**
 * True only after the first client render.
 *
 * The session lives in the browser cookie, so the server cannot know it before
 * hydration. Reporting "still loading" until mount makes the server's skeleton
 * and the client's first paint the SAME tree — without this the client renders
 * the signed-out form over the server's skeleton and React throws a hydration
 * mismatch. Once mounted, defer to the real query state.
 */
function useHasMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/**
 * Current user + loading state:
 *   - Auth enabled -> the real signed-in user; `user` is `null` while the
 *     session resolves (`isPending: true`) and when signed out (`isPending: false`).
 *     Session comes from Better Auth `useSession()` → `/api/auth/get-session`.
 *   - Auth disabled (`VITE_AUTH_ENABLED=false`) -> `DEV_USER`, never pending.
 *
 * `isPending` stays true for the server render AND the matching first client
 * render (see `useHasMounted`), so hydration always agrees with the markup the
 * server sent. It settles one tick after mount.
 */
export function useCurrentUserState(): CurrentUserState {
  // Called before the `authEnabled` branch so hook order never depends on it.
  const mounted = useHasMounted();
  if (!authEnabled) return { user: DEV_USER, isPending: false };
  const { data, isPending } = authClient.useSession();
  const user = data?.user;
  return {
    user: user
      ? {
          id: user.id,
          displayName: user.name ?? null,
          primaryEmail: user.email ?? null,
          profileImageUrl: user.image ?? null,
          isDevFallback: false,
        }
      : null,
    isPending: !mounted || isPending,
  };
}

/**
 * Convenience view of `useCurrentUserState().user` for display (e.g.
 * `user?.displayName ?? "Guest"`). NOTE: `null` means *loading OR signed out* —
 * for redirects/guards use `useCurrentUserState()` and check `isPending`.
 */
export function useCurrentUser(): AppUser | null {
  return useCurrentUserState().user;
}
