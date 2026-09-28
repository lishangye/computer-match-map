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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));
  }, []);

  const cards = [
    { label: "用户 Users", value: stats?.userCount, to: "/admin-console/users" },
    { label: "管理员 Admins", value: stats?.adminCount, to: "/admin-console/users" },
    { label: "活跃会话 Sessions", value: stats?.sessionCount, to: "/admin-console/sessions" },
    { label: "公告 Notices", value: stats?.noticeCount, to: "/admin-console/notices" },
    { label: "收藏 Favorites", value: stats?.favoriteCount, to: "/admin-console/contests" },
    { label: "审计日志 Audits", value: stats?.auditCount, to: "/admin-console/logs" },
    { label: "隐藏赛事 Hidden", value: stats?.hiddenContestCount, to: "/admin-console/contests" },
  ] as const;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">系统总览</h2>
        <p className="mt-1 text-sm text-slate-400">
          与前台站点分离的管理面：用户、会话、公告、赛事覆盖与审计日志。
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
      <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-100/90">
        <p className="font-medium">临时引导管理员</p>
        <p className="mt-1 text-amber-100/70">
          登录邮箱/用户名 <code className="rounded bg-black/30 px-1">admin</code>，密码{" "}
          <code className="rounded bg-black/30 px-1">admin</code>。这是种子账号，不是「第一个注册的人」。
          共享或部署环境请立刻改密或禁用。
        </p>
      </section>
    </div>
  );
}
