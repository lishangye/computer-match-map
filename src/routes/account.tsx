import { Link, createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { RedirectToSignIn, UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  component: AccountPage,
});

function AccountPage() {
  const { lang, t } = useI18n();
  const { user, isPending } = useCurrentUserState();
  const { ready, role, slugs } = useAtlas();

  if (isPending) return <div className="h-40 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  if (!user) return <RedirectToSignIn />;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.navAccount}</h1>
        <p className="mt-2 text-sm text-muted">{t.accountLead}</p>
      </div>
      <div className="rounded-card border border-fg/10 bg-surface p-4">
        <p className="text-lg font-semibold">{user.displayName ?? t.displayName}</p>
        <p className="mt-1 text-sm text-muted">{user.primaryEmail}</p>
        <p className="mt-3 text-sm">
          {!ready || !role ? t.working : role === "admin" ? t.roleAdmin : t.roleUser}
          <span className="text-muted"> · {slugs.length} {t.navSaved}</span>
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link to="/saved" search={{ lang }} className="inline-flex h-11 items-center text-sm font-medium text-accent">
            {t.navSaved}
          </Link>
          {role === "admin" ? (
            <Link to="/admin" search={{ lang }} className="inline-flex h-11 items-center text-sm font-medium text-accent">
              {t.navAdmin}
            </Link>
          ) : null}
        </div>
      </div>
      <div className="rounded-card border border-fg/10 bg-surface p-4">
        <UserButton />
      </div>
    </div>
  );
}
