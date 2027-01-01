import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { langSearch } from "@/lib/site";

const links = [
  { to: "/", key: "navHome" },
  { to: "/contest", key: "navContests" },
  { to: "/calendar", key: "navCalendar" },
  { to: "/teams", key: "navTeams" },
  { to: "/archive", key: "navArchive" },
  { to: "/submit", key: "navSubmit" },
  { to: "/about", key: "navAbout" },
] as const;

const REPO_URL = "https://github.com/lishangye/computer-match-map";

const collectionLinks = [
  { to: "/closing-soon", key: "collectionClosingSoon" },
  { to: "/ai", key: "collectionAi" },
  { to: "/cash-prizes", key: "collectionCashPrizes" },
  { to: "/online", key: "collectionOnline" },
  { to: "/open-to-all", key: "collectionOpenToAll" },
] as const;

const categories = [
  { id: "oi", key: "catOi" },
  { id: "algorithm", key: "catAlgorithm" },
  { id: "ctf", key: "catCtf" },
  { id: "systems", key: "catSystems" },
  { id: "dev", key: "catDev" },
  { id: "online", key: "catOnline" },
  { id: "ai", key: "catAi" },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { lang, setLang, t } = useI18n();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const category = useRouterState({
    select: (state) => {
      const search = state.location.search as { category?: string };
      return typeof search.category === "string" ? search.category : undefined;
    },
  });
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const atlas = useAtlas();
  const user = useCurrentUser();

  // Admin console has its own layout — keep public shell chrome out of it.
  if (pathname.startsWith("/admin-console")) {
    return <>{children}</>;
  }

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    setOpen(false);
    void navigate({
      to: "/contest",
      search: { q: q.trim() || undefined, ...langSearch(lang) },
    });
  };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-20 border-b border-fg/10 bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to="/" search={langSearch(lang)} className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-lg border border-accent/60 text-accent" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M3 12h18M12 3v18" />
                <circle cx="16" cy="8" r="1.4" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <span className="text-base font-semibold">{t.brand}</span>
          </Link>

          <nav className="ml-4 hidden items-center gap-1 md:flex">
            {links.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                search={langSearch(lang)}
                className={cn(
                  "inline-flex h-11 items-center rounded-lg px-3 text-sm",
                  pathname === link.to ? "bg-surface text-fg" : "text-muted hover:text-fg",
                )}
              >
                {t[link.key]}
              </Link>
            ))}
          </nav>

          <form onSubmit={onSearch} className="ml-auto hidden min-w-0 flex-1 items-center justify-end gap-2 md:flex">
            <label className="sr-only" htmlFor="atlas-search">
              {t.search}
            </label>
            <input
              id="atlas-search"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-11 w-full max-w-xs rounded-lg border border-fg/15 bg-surface px-3 text-base text-fg placeholder:text-muted"
            />
          </form>

          <div className="ml-auto flex items-center gap-1 md:ml-2">
            <div className="hidden items-center gap-1 md:flex">
              <AuthLinks lang={lang} atlas={atlas} t={t} pathname={pathname} />
              {atlas.signedIn ? (
                <SignOutControl className="inline-flex h-11 items-center rounded-lg px-2 text-sm text-muted" />
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setLang(lang === "zh" ? "en" : "zh")}
              className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm font-medium"
            >
              {lang === "zh" ? "English" : "中文"}
            </button>
            <AuthMark
              lang={lang}
              pending={atlas.authPending}
              signedIn={atlas.signedIn}
              name={user?.displayName ?? user?.primaryEmail ?? t.navAccount}
              image={user?.profileImageUrl ?? null}
            />
            <button
              type="button"
              className="inline-flex size-11 items-center justify-center rounded-lg border border-fg/15 md:hidden"
              aria-expanded={open}
              aria-label={open ? t.close : t.menu}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {open ? (
          <div className="space-y-3 border-t border-fg/10 px-4 py-3 md:hidden">
            <form onSubmit={onSearch}>
              <label className="sr-only" htmlFor="atlas-search-mobile">
                {t.search}
              </label>
              <input
                id="atlas-search-mobile"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder={t.searchPlaceholder}
                className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3 text-base"
              />
            </form>
            <div className="grid grid-cols-2 gap-2">
              {links.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  search={langSearch(lang)}
                  onClick={() => setOpen(false)}
                  className="inline-flex h-11 items-center justify-center rounded-lg bg-surface text-sm"
                >
                  {t[link.key]}
                </Link>
              ))}
              <AuthLinks lang={lang} atlas={atlas} t={t} pathname={pathname} stacked onNavigate={() => setOpen(false)} />
              {atlas.signedIn ? (
                <SignOutControl
                  className="col-span-2 inline-flex h-11 items-center justify-center rounded-lg border border-fg/15 text-sm"
                  onDone={() => setOpen(false)}
                />
              ) : null}
            </div>
          </div>
        ) : null}

        <nav aria-label={t.category} className="border-t border-fg/10">
          <div className="chip-scroll mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-2">
            {categories.map((item) => {
              const active = pathname === "/contest" && category === item.id;
              return (
                <Link
                  key={item.id}
                  to="/contest"
                  search={{ category: item.id, ...langSearch(lang) }}
                  className={cn(
                    "inline-flex h-11 shrink-0 items-center rounded-lg border px-3 text-sm",
                    active ? "border-accent bg-accent text-bg" : "border-fg/15 text-muted hover:text-fg",
                  )}
                >
                  {t[item.key]}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-6">{children}</main>

      <footer className="border-t border-fg/10">
        <div className="mx-auto max-w-6xl space-y-3 px-4 py-6">
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            <Link to="/archive" search={langSearch(lang)} className="hover:text-fg">
              {t.navArchive}
            </Link>
            <Link to="/teams" search={langSearch(lang)} className="hover:text-fg" data-testid="footer-teams">
              {t.navTeams}
            </Link>
            <Link to="/submit" search={langSearch(lang)} className="hover:text-fg">
              {t.navSubmit}
            </Link>
            <Link to="/about" search={langSearch(lang)} className="hover:text-fg">
              {t.navAbout}
            </Link>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="text-accent underline-offset-4 hover:underline"
              data-testid="footer-github"
            >
              {t.navGithub} · {t.navContribute}
            </a>
          </nav>
          <nav
            aria-label={t.collectionsFooter}
            data-testid="footer-collections"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted"
          >
            <span className="text-xs uppercase tracking-wide text-muted">{t.collectionsFooter}</span>
            {collectionLinks.map((item) => (
              <Link key={item.to} to={item.to} search={langSearch(lang)} className="hover:text-fg">
                {t[item.key]}
              </Link>
            ))}
            <Link to="/sources" search={langSearch(lang)} className="hover:text-fg" data-testid="footer-sources">
              {t.navSources}
            </Link>
          </nav>
          <p className="text-sm leading-relaxed text-muted">{t.disclaimer}</p>
        </div>
      </footer>
    </div>
  );
}

function AuthLinks({
  lang,
  atlas,
  t,
  pathname,
  stacked = false,
  onNavigate,
}: {
  lang: "zh" | "en";
  atlas: ReturnType<typeof useAtlas>;
  t: ReturnType<typeof useI18n>["t"];
  pathname: string;
  stacked?: boolean;
  onNavigate?: () => void;
}) {
  const item = stacked
    ? "inline-flex h-11 items-center justify-center rounded-lg bg-surface px-3 text-sm"
    : "inline-flex h-11 items-center rounded-lg px-3 text-sm text-muted hover:text-fg";

  if (atlas.authPending) {
    return <span className={cn("h-11 animate-pulse rounded-lg bg-surface", stacked ? "col-span-2" : "w-16")} />;
  }

  const count = atlas.slugs.length;
  const badge =
    count > 0 ? (
      <span
        data-testid={stacked ? "saved-count-mobile" : "saved-count"}
        className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold leading-5 text-bg tabular-nums"
      >
        {count}
      </span>
    ) : null;

  if (!atlas.signedIn) {
    return (
      <>
        <Link
          to="/saved"
          search={langSearch(lang)}
          onClick={onNavigate}
          className={cn(item, stacked && "col-span-2", pathname === "/saved" && !stacked && "bg-surface text-fg")}
        >
          {t.navSaved}
          {badge}
        </Link>
        <Link
          to="/login"
          search={langSearch(lang)}
          onClick={onNavigate}
          className={cn(item, stacked && "col-span-2", pathname === "/login" && !stacked && "bg-surface text-fg")}
        >
          {t.signIn}
        </Link>
      </>
    );
  }

  const items = [
    { to: "/saved" as const, label: t.navSaved, badge },
    { to: "/account" as const, label: t.navAccount, badge: null },
    ...(atlas.role === "admin" ? [{ to: "/admin-console" as const, label: t.navAdmin, badge: null }] : []),
  ];

  return (
    <>
      {items.map((itemLink) => (
        <Link
          key={itemLink.to}
          to={itemLink.to}
          search={langSearch(lang)}
          onClick={onNavigate}
          className={cn(item, pathname === itemLink.to && !stacked && "bg-surface text-fg")}
        >
          {itemLink.label}
          {itemLink.badge}
        </Link>
      ))}
    </>
  );
}

function AuthMark({
  lang,
  pending,
  signedIn,
  name,
  image,
}: {
  lang: "zh" | "en";
  pending: boolean;
  signedIn: boolean;
  name: string;
  image: string | null;
}) {
  const { t } = useI18n();
  if (pending) {
    return <span className="size-11 animate-pulse rounded-full bg-surface" aria-hidden="true" />;
  }
  if (!signedIn) {
    return (
      <Link
        to="/login"
        search={langSearch(lang)}
        className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm font-medium md:hidden"
      >
        {t.signIn}
      </Link>
    );
  }
  const letter = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <Link
      to="/account"
      search={langSearch(lang)}
      aria-label={t.navAccount}
      className="grid size-11 place-items-center overflow-hidden rounded-full bg-accent text-sm font-semibold text-bg"
    >
      {image ? <img src={image} alt="" className="size-11 object-cover" /> : letter}
    </Link>
  );
}

function SignOutControl({ className, onDone }: { className: string; onDone?: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={className}
      onClick={() => {
        setBusy(true);
        onDone?.();
        void signOut().catch(() => setBusy(false));
      }}
    >
      {busy ? t.working : t.signOut}
    </button>
  );
}
