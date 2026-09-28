import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { getMyAtlas, toggleFavorite } from "@/lib/atlas.functions";
import { listHiddenContestSlugs } from "@/lib/admin/console.functions";

type Role = "admin" | "user" | null;

type AtlasValue = {
  authPending: boolean;
  signedIn: boolean;
  ready: boolean;
  role: Role;
  slugs: string[];
  hiddenSlugs: string[];
  toggle: (slug: string) => void;
};

const AtlasContext = createContext<AtlasValue | null>(null);

export function AtlasProvider({ children }: { children: ReactNode }) {
  const { user, isPending } = useCurrentUserState();
  const [role, setRole] = useState<Role>(null);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [hiddenSlugs, setHiddenSlugs] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancel = false;
    listHiddenContestSlugs()
      .then((list) => {
        if (!cancel) setHiddenSlugs(list);
      })
      .catch(() => {
        if (!cancel) setHiddenSlugs([]);
      });
    return () => {
      cancel = true;
    };
  }, []);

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
      toggle,
    }),
    [hiddenSlugs, isPending, ready, role, slugs, toggle, user],
  );

  return <AtlasContext.Provider value={value}>{children}</AtlasContext.Provider>;
}

export function useAtlas(): AtlasValue {
  const value = useContext(AtlasContext);
  if (!value) throw new Error("useAtlas must be used inside AtlasProvider");
  return value;
}
