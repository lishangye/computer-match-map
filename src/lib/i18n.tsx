import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { dictionary, type Dict } from "@/i18n/dictionary";

const STORAGE_KEY = "atlas-lang";

type I18nValue = {
  lang: Lang;
  t: Dict;
  setLang: (lang: Lang) => void;
};

const I18nContext = createContext<I18nValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function langFromSearchStr(searchStr: string | undefined): Lang {
  const query = new URLSearchParams(searchStr ?? "").get("lang");
  return query === "zh" ? "zh" : "en";
}

/**
 * Language is derived from the URL, not from localStorage.
 *
 * `?lang=zh` is the Chinese canonical URL and English is the bare path. Reading
 * a saved preference during mount made the server HTML (English) and the first
 * client paint (saved Chinese) disagree — and made the same URL render two
 * different languages to a crawler and a returning reader. The URL wins; the
 * saved key is kept only as a compatibility write for existing readers.
 */
export function I18nProvider({ children, initialLang = "en" }: { children: ReactNode; initialLang?: Lang }) {
  const location = useRouterState({ select: (state) => state.location });
  const navigate = useNavigate();
  const searchStr = location.searchStr;
  const lang: Lang = searchStr === undefined ? initialLang : langFromSearchStr(searchStr);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  const setLang = useCallback(
    (next: Lang) => {
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          /* private mode / storage disabled: language still follows the URL */
        }
      }
      const params = new URLSearchParams(location.searchStr ?? "");
      if (next === "zh") params.set("lang", "zh");
      else params.delete("lang");
      const search: Record<string, string> = {};
      for (const [key, value] of params.entries()) search[key] = value;
      void navigate({
        to: location.pathname,
        search: search as never,
        replace: true,
      });
    },
    [location.pathname, location.searchStr, navigate],
  );

  const value = useMemo<I18nValue>(() => ({ lang, t: dictionary[lang], setLang }), [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// The provider and its consumer hook belong together; splitting them just to
// satisfy Fast Refresh would add a module for no runtime benefit.
// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
