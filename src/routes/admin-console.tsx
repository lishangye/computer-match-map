import { Link, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useAtlas } from "@/lib/atlas-state";
import { cn } from "@/lib/cn";

export const Route = createFileRoute("/admin-console")({
  head: () => ({
    meta: [
      { title: "Admin Console · Contest Atlas" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminConsoleLayout,
});

const nav = [
  { to: "/admin-console", label: "总览 Overview" },
  { to: "/admin-console/contests", label: "赛事 Contests" },
  { to: "/admin-console/sources", label: "源头 Sources" },
  { to: "/admin-console/notices", label: "公告 Notices" },
  { to: "/admin-console/feedback", label: "纠错 Feedback" },
  { to: "/admin-console/community", label: "社区 Community" },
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
      <MailProviderBanner />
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
        {/* No credential, not even the default one. The bootstrap password is
            the one secret in this app with a public default, and a footer is
            the first thing a screenshot of this screen shares. Say what has to
            be set; the value lives in the environment. */}
        赛图管理后台 · 部署前请设置 BOOTSTRAP_ADMIN_PASSWORD（≥8 位），否则引导账号会沿用弱默认口令
      </footer>
    </div>
  );
}

/**
 * Operator-side warning that no mail provider is configured.
 *
 * `sendMail` never throws: with nothing configured it logs and returns
 * `delivered: false`. A reader who asks for a password reset is therefore told
 * the same neutral "if the account exists, we sent a link" either way — which is
 * correct for anti-enumeration and completely invisible to the person who can
 * actually fix it. Telling the READER would leak whether an account exists, so
 * the signal belongs here, on the one screen the operator already opens.
 */
function MailProviderBanner() {
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let cancel = false;
    void fetch("/api/mail-status")
      .then((res) => res.json())
      .then((body: { configured?: boolean }) => {
        if (!cancel) setConfigured(body?.configured === true);
      })
      .catch(() => {
        if (!cancel) setConfigured(null);
      });
    return () => {
      cancel = true;
    };
  }, []);

  // `null` means "unknown" — a failed probe must not render a confident claim
  // that mail is broken.
  if (configured !== false) return null;
  return (
    <div
      role="alert"
      data-testid="admin-mail-warning"
      className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
    >
      <p className="mx-auto max-w-6xl">
        <strong>发信服务未配置。</strong>
        「忘记密码」的重置邮件、以及报名截止的邮件摘要都会静默失败——读者看到的是一切正常的提示，
        实际什么都没发出去。设置环境变量 <code>ATLAS_MAIL_WEBHOOK</code> 指向一个接受{" "}
        <code>{"{ to, subject, text }"}</code> 的端点即可开启。站内提醒与日历订阅不受影响。
      </p>
    </div>
  );
}
