import { Link, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useAtlas } from "@/lib/atlas-state";
import { cn } from "@/lib/cn";

export const Route = createFileRoute("/admin-console")({
  component: AdminConsoleLayout,
});

const nav = [
  { to: "/admin-console", label: "总览 Overview" },
  { to: "/admin-console/contests", label: "赛事 Contests" },
  { to: "/admin-console/notices", label: "公告 Notices" },
  { to: "/admin-console/favorites", label: "收藏 Favorites" },
  { to: "/admin-console/users", label: "用户 Users" },
  { to: "/admin-console/sessions", label: "会话 Sessions" },
  { to: "/admin-console/api-tokens", label: "API Tokens" },
  { to: "/admin-console/logs", label: "日志 Logs" },
  { to: "/admin-console/backup", label: "备份 Backup" },
] as const;

function AdminConsoleLayout() {
  const { user, isPending } = useCurrentUserState();
  const { ready, role } = useAtlas();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (isPending || (user && !ready)) {
    return (
      <div className="min-h-screen bg-[#0a0e14] p-8 text-slate-100">
        <div className="h-40 animate-pulse rounded-xl border border-white/10 bg-white/5" />
      </div>
    );
  }
  if (!user) return <RedirectToSignIn />;
  if (role !== "admin") {
    return (
      <div className="min-h-screen bg-[#0a0e14] px-6 py-16 text-slate-100">
        <div className="mx-auto max-w-lg rounded-xl border border-white/10 bg-white/5 p-8">
          <h1 className="text-2xl font-semibold">管理控制台</h1>
          <p className="mt-2 text-sm text-slate-400">需要管理员权限。Forbidden — admin role required.</p>
          <Link to="/" className="mt-6 inline-flex h-11 items-center text-sm text-cyan-400">
            返回站点 / Back to site
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0e14] text-slate-100">
      <header className="border-b border-white/10 bg-[#0c121a]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-400/80">Admin Console</p>
            <h1 className="text-lg font-semibold">赛图管理后台</h1>
          </div>
          <div className="ml-auto flex items-center gap-2 text-sm text-slate-400">
            <span className="truncate max-w-[12rem]">{user.displayName ?? user.primaryEmail}</span>
            <Link to="/" className="inline-flex h-10 items-center rounded-lg border border-white/15 px-3 text-slate-200 hover:bg-white/5">
              站点
            </Link>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-3">
          {nav.map((item) => {
            const exact = item.to === "/admin-console";
            const active = exact
              ? pathname === item.to || pathname === `${item.to}/`
              : pathname === item.to || pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center rounded-lg px-3 text-sm",
                  active ? "bg-cyan-500/20 text-cyan-200" : "text-slate-400 hover:bg-white/5 hover:text-slate-200",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
      <footer className="border-t border-white/10 px-4 py-4 text-center text-xs text-slate-500">
        赛图管理后台 · 部署前请确认引导管理员已改密
      </footer>
    </div>
  );
}
