import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { contests as seedContests } from "@/data/contests";
import type { Contest } from "@/data/types";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { addFavorite, getMyAtlas, toggleFavorite } from "@/lib/atlas.functions";
import { listHiddenContestSlugs, listPublicContests } from "@/lib/admin/console.functions";

type Role = "admin" | "user" | null;

type AtlasValue = {
  authPending: boolean;
  signedIn: boolean;
  ready: boolean;
  role: Role;
  slugs: string[];
  hiddenSlugs: string[];
  /** Public contest catalog from DB (hidden excluded). */
  catalog: Contest[];
  catalogReady: boolean;
  toggle: (slug: string) => void;
  /** Idempotent bulk add, used by the saved-list import. */
  addSaved: (slug: string) => void;
  refreshCatalog: () => void;
};

const AtlasContext = createContext<AtlasValue | null>(null);

export function AtlasProvider({ children }: { children: ReactNode }) {
  const { user, isPending } = useCurrentUserState();
  const [role, setRole] = useState<Role>(null);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [hiddenSlugs, setHiddenSlugs] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<Contest[]>(seedContests);
  const [catalogReady, setCatalogReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [catalogTick, setCatalogTick] = useState(0);

  const refreshCatalog = useCallback(() => setCatalogTick((n) => n + 1), []);

  useEffect(() => {
    let cancel = false;
    setCatalogReady(false);
    Promise.all([listPublicContests(), listHiddenContestSlugs()])
      .then(([list, hidden]) => {
        if (cancel) return;
        setCatalog(list);
        setHiddenSlugs(hidden);
        setCatalogReady(true);
      })
      .catch(() => {
        if (cancel) return;
        // Keep seed fallback if DB catalog is unavailable.
        setCatalog(seedContests);
        setHiddenSlugs([]);
        setCatalogReady(true);
      });
    return () => {
      cancel = true;
    };
  }, [catalogTick]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (isPending) return;
    if (!userId) {
      setRole(null);
      setSlugs([]);
      setReady(true);
      return;
    }
    let cancel = false;
    setReady(false);
    getMyAtlas()
      .then((me) => {
        if (cancel) return;
        setRole(me.role);
        setSlugs(me.slugs);
        setReady(true);
      })
      .catch(() => {
        if (cancel) return;
        setRole(null);
        setSlugs([]);
        setReady(true);
      });
    return () => {
      cancel = true;
    };
  }, [isPending, userId]);

  /**
   * Idempotent add, for bulk operations like importing an exported saved list.
   *
   * `toggle` is the wrong primitive there for two reasons: re-importing a file
   * would flip every already-saved contest back off, and a slug present in the
   * database but missing from local state would be removed rather than added.
   * `addFavorite` is `on conflict do nothing`, so it is safe to repeat.
   *
   * The write is fired **unconditionally**. An earlier version decided whether
   * to write by setting a flag from inside the `setSlugs` updater, on the
   * assumption that the updater runs synchronously during the `setState` call.
   * That is not a React guarantee — updaters are invoked during the subsequent
   * render — so the flag was still `false` on the line after, the write never
   * fired, and importing a file silently updated the UI without persisting a
   * single row. Deriving intent from an updater's side effect is the bug; the
   * write now always goes out and the server decides.
   */
  const addSaved = useCallback(
    (slug: string) => {
      if (!userId) return;
      setSlugs((current) => (current.includes(slug) ? current : [slug, ...current]));
      void addFavorite({ data: slug })
        .then(() => setSlugs((current) => (current.includes(slug) ? current : [slug, ...current])))
        .catch(() => {
          // Roll the optimistic update back to whatever the server actually has.
          void getMyAtlas()
            .then((me) => setSlugs(me.slugs))
            .catch(() => undefined);
        });
    },
    [userId],
  );

  const toggle = useCallback(
    (slug: string) => {
      if (!userId) return;
      setSlugs((current) => (current.includes(slug) ? current.filter((item) => item !== slug) : [slug, ...current]));
      void toggleFavorite({ data: slug })
        .then((result) => {
          setSlugs((current) => {
            const without = current.filter((item) => item !== slug);
            return result.favorited ? [slug, ...without] : without;
          });
        })
        .catch(() => {
          void getMyAtlas()
            .then((me) => setSlugs(me.slugs))
            .catch(() => undefined);
        });
    },
    [userId],
  );

  const value = useMemo<AtlasValue>(
    () => ({
      authPending: isPending,
      signedIn: Boolean(user),
      ready: isPending ? false : ready,
      role,
      slugs,
      hiddenSlugs,
      catalog,
      catalogReady,
      addSaved,
      toggle,
      refreshCatalog,
    }),
    [addSaved, catalog, catalogReady, hiddenSlugs, isPending, ready, refreshCatalog, role, slugs, toggle, user],
  );

  return <AtlasContext.Provider value={value}>{children}</AtlasContext.Provider>;
}

export function useAtlas(): AtlasValue {
  const value = useContext(AtlasContext);
  if (!value) throw new Error("useAtlas must be used inside AtlasProvider");
  return value;
}
