import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { consoleStats, type ConsoleStats } from "@/lib/admin/console.functions";

export const Route = createFileRoute("/admin-console/")({
  component: ConsoleOverview,
});

function ConsoleOverview() {
  const [stats, setStats] = useState<ConsoleStats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void consoleStats()
      .then(setStats)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"));
  }, []);

  const cards = [
    { label: "用户 Users", value: stats?.userCount, to: "/admin-console/users" },
    { label: "管理员 Admins", value: stats?.adminCount, to: "/admin-console/users" },
    { label: "活跃会话 Sessions", value: stats?.sessionCount, to: "/admin-console/sessions" },
    { label: "公告 Notices", value: stats?.noticeCount, to: "/admin-console/notices" },
    // Favorites gets its own page: the dashboard card used to link to the
    // contest list, which shows per-contest counts but not the favorites
    // themselves — so clicking it answered a different question than the one
    // the card name implies.
    { label: "收藏 Favorites", value: stats?.favoriteCount, to: "/admin-console/favorites" },
    { label: "审计日志 Audits", value: stats?.auditCount, to: "/admin-console/logs" },
    { label: "隐藏赛事 Hidden", value: stats?.hiddenContestCount, to: "/admin-console/contests" },
  ] as const;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">系统总览</h2>
        <p className="mt-1 text-sm text-slate-400">
          与前台站点分离的管理面：赛事、公告、收藏、用户、会话、API 令牌与审计日志。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <Link
            key={card.label}
            to={card.to}
            className="rounded-xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-cyan-500/40 hover:bg-cyan-500/5"
          >
            <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">
              {stats ? card.value : "—"}
            </p>
          </Link>
        ))}
      </div>
      {/*
        No credential is printed here. This box used to render the bootstrap
        account's username and password in plain text, on every page load, in
        the most screenshot-able part of the console — a screen share or a bug
        report leaked the admin login. The account is configured by environment
        variables; neither the default email guess nor any password is shown.
      */}
      <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-100/90">
        <p className="font-medium">引导管理员账号</p>
        <p className="mt-1 text-amber-100/70">
          系统会根据环境变量 <code className="rounded bg-black/30 px-1">BOOTSTRAP_ADMIN_EMAIL</code> 与{" "}
          <code className="rounded bg-black/30 px-1">BOOTSTRAP_ADMIN_PASSWORD</code>{" "}
          内置一个引导管理员账号，用于首次部署，不是「第一个注册的人」。它会在用户页显示为 bootstrap 账号，可在那里修改资料和密码；密码不会显示在任何界面里。
          部署到公网前请确认已设置强密码。
        </p>
      </section>
    </div>
  );
}
