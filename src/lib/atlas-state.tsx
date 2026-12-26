import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { contests as seedContests } from "@/data/contests";
import type { Contest } from "@/data/types";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { addFavorite, getMyAtlas, toggleFavorite } from "@/lib/atlas.functions";
import { listHiddenContestSlugs, listPublicContests } from "@/lib/admin/console.functions";
import { catalogAfterRefreshFailure, catalogForRender } from "@/lib/catalog-source";
import { publicContests } from "@/lib/contest";
import {
  addGuestFavorite,
  clearGuestFavorites,
  guestFavoritesStorage,
  mergeFavoriteSlugs,
  readGuestFavorites,
  toggleGuestFavorite,
  writeGuestFavorites,
} from "@/lib/guest-favorites";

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

export function AtlasProvider({
  children,
  storeCatalog,
  initialHiddenSlugs,
}: {
  children: ReactNode;
  /** Database catalog from the root loader. `null` means that read failed. */
  storeCatalog: Contest[] | null;
  initialHiddenSlugs: string[];
}) {
  const { user, isPending } = useCurrentUserState();
  const initialRender = catalogForRender(storeCatalog, seedContests);
  // Server reads already drop ended contests; filter again here so the seed
  // fallback used on a failed store read cannot paint a finished season either.
  const initial = { ...initialRender, catalog: publicContests(initialRender.catalog) };
  const fromStoreRef = useRef(initial.fromStore);
  const [role, setRole] = useState<Role>(null);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [guestSlugs, setGuestSlugs] = useState<string[]>([]);
  const [guestLoaded, setGuestLoaded] = useState(false);
  const [hiddenSlugs, setHiddenSlugs] = useState<string[]>(initialHiddenSlugs);
  const [catalog, setCatalog] = useState<Contest[]>(initial.catalog);
  const [catalogReady, setCatalogReady] = useState(initial.fromStore);
  const [ready, setReady] = useState(false);
  const [catalogTick, setCatalogTick] = useState(0);

  const catalogSlugsRef = useRef<Set<string>>(new Set(initial.catalog.map((contest) => contest.slug)));
  const guestSlugsRef = useRef<string[]>([]);

  const refreshCatalog = useCallback(() => setCatalogTick((n) => n + 1), []);

  useEffect(() => {
    catalogSlugsRef.current = new Set(catalog.map((contest) => contest.slug));
  }, [catalog]);

  // Guest favorites are browser state, so they load only after mount. The
  // initial state is deliberately empty so SSR and the first client paint agree.
  useEffect(() => {
    const loaded = readGuestFavorites(guestFavoritesStorage(), catalogSlugsRef.current);
    guestSlugsRef.current = loaded;
    setGuestSlugs(loaded);
    setGuestLoaded(true);
  }, []);

  useEffect(() => {
    let cancel = false;
    Promise.all([listPublicContests(), listHiddenContestSlugs()])
      .then(([list, hidden]) => {
        if (cancel) return;
        fromStoreRef.current = true;
        setCatalog(publicContests(list));
        setHiddenSlugs(hidden);
        setCatalogReady(true);
      })
      .catch(() => {
        if (cancel) return;
        // A store catalog we already painted stays. Falling back to the seed
        // here is what put last season's deadline back on screen after a
        // refresh blip.
        setCatalog((current) =>
          publicContests(catalogAfterRefreshFailure(current, fromStoreRef.current, seedContests)),
        );
        if (!fromStoreRef.current) setHiddenSlugs([]);
        setCatalogReady(true);
      });
    return () => {
      cancel = true;
    };
  }, [catalogTick]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (isPending || !guestLoaded) return;
    if (!userId) {
      setRole(null);
      setSlugs([]);
      setReady(true);
      return;
    }
    let cancel = false;
    setReady(false);
    const storage = guestFavoritesStorage();

    const loadAndMerge = async () => {
      const me = await getMyAtlas();
      if (cancel) return;
      // Read guest favorites at sign-in time, not from initial state: another
      // tab or the pre-login click may have written them after mount. Each add
      // is idempotent (`on conflict do nothing`), and the storage key is
      // cleared as soon as the merge succeeds so later signed-in removals are
      // never resurrected by a reload of an empty list.
      const guest = readGuestFavorites(storage, catalogSlugsRef.current);
      let merged: string[] = [];
      if (guest.length > 0) {
        const results = await Promise.allSettled(
          guest.map((slug) => addFavorite({ data: slug })),
        );
        if (cancel) return;
        const succeeded: string[] = [];
        const failed: string[] = [];
        guest.forEach((slug, index) => {
          if (results[index]?.status === "fulfilled") succeeded.push(slug);
          else failed.push(slug);
        });
        if (succeeded.length > 0) {
          merged = succeeded;
          if (failed.length === 0) clearGuestFavorites(storage);
          else writeGuestFavorites(storage, failed, catalogSlugsRef.current);
          guestSlugsRef.current = failed;
          setGuestSlugs(failed);
        }
      }
      setRole(me.role);
      setSlugs(mergeFavoriteSlugs(me.slugs, merged));
      setReady(true);
    };

    void loadAndMerge().catch(() => {
      if (cancel) return;
      setRole(null);
      setSlugs([]);
      setReady(true);
    });
    return () => {
      cancel = true;
    };
  }, [guestLoaded, isPending, userId]);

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
      if (!userId) {
        const next = addGuestFavorite(guestSlugsRef.current, slug, catalogSlugsRef.current);
        const saved = writeGuestFavorites(guestFavoritesStorage(), next, catalogSlugsRef.current);
        guestSlugsRef.current = saved;
        setGuestSlugs(saved);
        return;
      }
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
      if (!userId) {
        const next = toggleGuestFavorite(guestSlugsRef.current, slug, catalogSlugsRef.current);
        const saved = writeGuestFavorites(guestFavoritesStorage(), next, catalogSlugsRef.current);
        guestSlugsRef.current = saved;
        setGuestSlugs(saved);
        return;
      }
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

  const effectiveSlugs = userId ? slugs : guestSlugs;
  const effectiveReady = isPending ? false : userId ? ready : guestLoaded;

  const value = useMemo<AtlasValue>(
    () => ({
      authPending: isPending,
      signedIn: Boolean(user),
      ready: effectiveReady,
      role,
      slugs: effectiveSlugs,
      hiddenSlugs,
      catalog,
      catalogReady,
      addSaved,
      toggle,
      refreshCatalog,
    }),
    [addSaved, catalog, catalogReady, effectiveReady, effectiveSlugs, hiddenSlugs, isPending, refreshCatalog, role, toggle, user],
  );

  return <AtlasContext.Provider value={value}>{children}</AtlasContext.Provider>;
}

// The provider and its consumer hook belong together; splitting them just to
// satisfy Fast Refresh would add a module for no runtime benefit.
// eslint-disable-next-line react-refresh/only-export-components
export function useAtlas(): AtlasValue {
  const value = useContext(AtlasContext);
  if (!value) throw new Error("useAtlas must be used inside AtlasProvider");
  return value;
}
