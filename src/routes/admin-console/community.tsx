import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  adminListCommunityModeration,
  adminResolveReport,
  adminSetCommentFlags,
  adminSetTeamPostHidden,
  type AdminCommunityModeration,
} from "@/lib/community.functions";
import { PageMeta, Panel } from "@/lib/admin/ui";

export const Route = createFileRoute("/admin-console/community")({
  component: AdminCommunityPage,
});

const REASON_LABELS: Record<string, string> = {
  spam: "垃圾广告 Spam",
  harassment: "骚扰 Harassment",
  scam: "诈骗 Scam",
  off_topic: "无关 Off topic",
  other: "其他 Other",
};

const TARGET_LABELS: Record<string, string> = {
  comment: "评论 Comment",
  team_post: "组队招募 Team post",
};

function AdminCommunityPage() {
  const [data, setData] = useState<AdminCommunityModeration | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const reload = () =>
    adminListCommunityModeration()
      .then((result) => {
        setData(result);
        setError("");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"));

  useEffect(() => {
    void reload();
  }, []);

  const run = (key: string, fn: () => Promise<unknown>, message: string) => {
    setBusy(key);
    setError("");
    setNotice("");
    void fn()
      .then(() => {
        setNotice(message);
        return reload();
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"))
      .finally(() => setBusy(null));
  };

  const openReports = data?.reports.filter((report) => report.status === "open").length ?? 0;

  return (
    <div className="space-y-6" data-testid="admin-community-page">
      <div>
        <h2 className="text-2xl font-semibold">社区审核 / Community moderation</h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-400">
          评论与组队招募默认先发布、后审核。处理举报，隐藏或置顶评论，隐藏组队招募。所有操作都会写入审计日志。
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-rose-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-cyan-300">
          {notice}
        </p>
      ) : null}
      {!data && !error ? (
        <div className="h-32 animate-pulse rounded-xl border border-white/10 bg-white/5" />
      ) : null}

      {data ? (
        <>
          <Panel title={`待处理举报 Open reports (${openReports})`}>
            <div data-testid="community-reports" className="space-y-2">
              {data.reports.length === 0 ? (
                <p className="text-sm text-slate-400">暂无举报。 No reports.</p>
              ) : null}
              {data.reports.map((report) => (
                <article
                  key={report.id}
                  data-testid="community-report-row"
                  data-report-id={report.id}
                  data-status={report.status}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span
                      className={
                        report.status === "open"
                          ? "rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200"
                          : report.status === "resolved"
                            ? "rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-200"
                            : "rounded bg-white/10 px-1.5 py-0.5 text-slate-400"
                      }
                    >
                      {report.status}
                    </span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                      {TARGET_LABELS[report.targetType] ?? report.targetType} #{report.targetId}
                    </span>
                    <span>{REASON_LABELS[report.reason] ?? report.reason}</span>
                    <span>#{report.id}</span>
                    <span>{report.createdAt.slice(0, 19)}</span>
                    <span>举报人：{report.reporterLabel}</span>
                  </div>
                  {report.detail ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-200">{report.detail}</p>
                  ) : null}
                  {report.targetSummary ? (
                    <p className="mt-2 break-words rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-300">
                      对象内容：{report.targetSummary}
                      {report.targetHidden ? "（已隐藏 / hidden）" : ""}
                    </p>
                  ) : null}
                  {report.status === "open" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid={`report-resolve-${report.id}`}
                        disabled={busy === `resolve-${report.id}`}
                        onClick={() =>
                          run(
                            `resolve-${report.id}`,
                            () => adminResolveReport({ data: { id: report.id, status: "resolved" } }),
                            `举报 #${report.id} 已标记为已处理。`,
                          )
                        }
                        className="h-9 rounded-lg bg-cyan-500 px-3 text-xs font-medium text-[#0a0e14] disabled:opacity-50"
                      >
                        标为已处理 Resolve
                      </button>
                      <button
                        type="button"
                        data-testid={`report-dismiss-${report.id}`}
                        disabled={busy === `dismiss-${report.id}`}
                        onClick={() =>
                          run(
                            `dismiss-${report.id}`,
                            () => adminResolveReport({ data: { id: report.id, status: "dismissed" } }),
                            `举报 #${report.id} 已忽略。`,
                          )
                        }
                        className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
                      >
                        忽略 Dismiss
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">
                      {report.status === "resolved" ? "已处理 Resolved" : "已忽略 Dismissed"}
                      {report.resolvedAt ? ` · ${report.resolvedAt.slice(0, 19)}` : ""}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </Panel>

          <Panel title="最近评论 Recent comments">
            <div data-testid="community-comments" className="space-y-2">
              {data.comments.length === 0 ? (
                <p className="text-sm text-slate-400">暂无评论。 No comments.</p>
              ) : null}
              {data.comments.map((comment) => (
                <article
                  key={comment.id}
                  data-testid="community-comment-row"
                  data-comment-id={comment.id}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span>#{comment.id}</span>
                    <a
                      href={`/contest/${comment.contestSlug}`}
                      className="text-cyan-300 underline-offset-4 hover:underline"
                    >
                      {comment.contestSlug}
                    </a>
                    <span>作者：{comment.authorLabel}</span>
                    <span>{comment.createdAt.slice(0, 19)}</span>
                    <span>有帮助 {comment.helpfulCount}</span>
                    {comment.hidden ? (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">已隐藏 Hidden</span>
                    ) : null}
                    {comment.pinned ? (
                      <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-cyan-200">置顶 Pinned</span>
                    ) : null}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-200">{comment.body}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid={`comment-hide-${comment.id}`}
                      disabled={busy === `comment-hide-${comment.id}`}
                      onClick={() =>
                        run(
                          `comment-hide-${comment.id}`,
                          () => adminSetCommentFlags({ data: { id: comment.id, hidden: !comment.hidden } }),
                          `评论 #${comment.id} 已${comment.hidden ? "恢复显示" : "隐藏"}。`,
                        )
                      }
                      className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
                    >
                      {comment.hidden ? "恢复显示 Unhide" : "隐藏 Hide"}
                    </button>
                    <button
                      type="button"
                      data-testid={`comment-pin-${comment.id}`}
                      disabled={busy === `comment-pin-${comment.id}`}
                      onClick={() =>
                        run(
                          `comment-pin-${comment.id}`,
                          () => adminSetCommentFlags({ data: { id: comment.id, pinned: !comment.pinned } }),
                          `评论 #${comment.id} 已${comment.pinned ? "取消置顶" : "置顶"}。`,
                        )
                      }
                      className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
                    >
                      {comment.pinned ? "取消置顶 Unpin" : "置顶 Pin"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </Panel>

          <Panel title="最近组队招募 Recent team posts">
            <div data-testid="community-team-posts" className="space-y-2">
              {data.teamPosts.length === 0 ? (
                <p className="text-sm text-slate-400">暂无招募。 No team posts.</p>
              ) : null}
              {data.teamPosts.map((post) => (
                <article
                  key={post.id}
                  data-testid="community-team-post-row"
                  data-post-id={post.id}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span>#{post.id}</span>
                    <a
                      href={`/contest/${post.contestSlug}`}
                      className="text-cyan-300 underline-offset-4 hover:underline"
                    >
                      {post.contestSlug}
                    </a>
                    <span>发起人：{post.ownerLabel}</span>
                    <span>{post.mode}</span>
                    <span>{post.status}</span>
                    <span>
                      {post.spotsLeft}/{post.spotsTotal}
                    </span>
                    <span>{post.createdAt.slice(0, 19)}</span>
                    {post.hidden ? (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">已隐藏 Hidden</span>
                    ) : null}
                  </div>
                  <h4 className="mt-2 break-words text-sm font-semibold text-slate-200">{post.title}</h4>
                  <div className="mt-3">
                    <button
                      type="button"
                      data-testid={`team-post-hide-${post.id}`}
                      disabled={busy === `team-post-hide-${post.id}`}
                      onClick={() =>
                        run(
                          `team-post-hide-${post.id}`,
                          () => adminSetTeamPostHidden({ data: { id: post.id, hidden: !post.hidden } }),
                          `招募 #${post.id} 已${post.hidden ? "恢复显示" : "隐藏"}。`,
                        )
                      }
                      className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
                    >
                      {post.hidden ? "恢复显示 Unhide" : "隐藏 Hide"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </Panel>

          <PageMeta
            shown={data.comments.length + data.teamPosts.length}
            total={data.comments.length + data.teamPosts.length}
            offset={0}
            label="社区内容"
          />
        </>
      ) : null}
    </div>
  );
}
