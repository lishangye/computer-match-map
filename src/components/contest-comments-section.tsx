import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import type { Contest } from "@/data/types";
import {
  COMMENT_TAGS,
  REPORT_REASONS,
  type CommentTag,
  type PublicComment,
  type ReportReason,
} from "@/lib/community";
import { commentTagLabel, reportReasonLabel } from "@/lib/community-ui";
import {
  createComment,
  deleteMyComment,
  listContestComments,
  reportCommunityItem,
  toggleCommentHelpful,
} from "@/lib/community.functions";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { isEnded, todayISO } from "@/lib/contest";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

const textareaClass = "mt-1 min-h-20 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg";
const inputClass = "mt-1 h-11 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg";
const smallButton = "inline-flex h-9 items-center rounded-lg border border-fg/15 px-2.5 text-xs";

export function ContestCommentsSection({
  contest,
  initialComments = [],
}: {
  contest: Contest;
  initialComments?: PublicComment[];
}) {
  const { lang, t } = useI18n();
  const user = useCurrentUser();
  const signedIn = Boolean(user);
  const ended = isEnded(contest, todayISO());
  const [filter, setFilter] = useState<CommentTag | "all">("all");
  const [body, setBody] = useState("");
  const [tag, setTag] = useState<CommentTag | "">("");
  const [error, setError] = useState("");
  const [comments, setComments] = useState<PublicComment[]>(initialComments);

  const refresh = useCallback(async () => {
    try {
      const result = await listContestComments({ data: { contestSlug: contest.slug } });
      setComments(result.comments);
    } catch {
      /* keep the loader snapshot if a refresh fails */
    }
  }, [contest.slug]);

  // Refresh after hydration so a signed-in viewer picks up isAuthor /
  // viewerFoundHelpful without a server-render cache shared across requests.
  useEffect(() => {
    let cancel = false;
    void listContestComments({ data: { contestSlug: contest.slug } })
      .then((result) => {
        if (!cancel) setComments(result.comments);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [contest.slug]);

  const post = useMutation({
    mutationFn: () =>
      createComment({
        data: {
          contestSlug: contest.slug,
          parentId: null,
          tag: tag || null,
          body,
        },
      }),
  });

  const invalidate = () => {
    void refresh();
  };

  const submit = () => {
    setError("");
    post.mutate(undefined, {
      onSuccess: () => {
        setBody("");
        setTag("");
        invalidate();
      },
      onError: (err: unknown) => setError(err instanceof Error ? err.message : t.actionFailed),
    });
  };

  const roots = comments.filter(
    (comment) => comment.parentId === null && (filter === "all" || comment.tag === filter),
  );
  const repliesByParent = new Map<number, PublicComment[]>();
  for (const comment of comments) {
    if (comment.parentId === null) continue;
    const list = repliesByParent.get(comment.parentId) ?? [];
    list.push(comment);
    repliesByParent.set(comment.parentId, list);
  }

  return (
    <section data-testid="comments-section" className="min-w-0 space-y-4">
      <div className="min-w-0">
        <h2 data-testid="comments-section-title" className="text-xl font-semibold">
          {t.commentTitle}
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{t.commentLead}</p>
      </div>

      {ended ? (
        <p role="status" className="rounded-card border border-fg/10 bg-surface p-3 text-sm text-muted">
          {t.commentEndedNotice}
        </p>
      ) : null}

      <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label={t.commentTagLabel}>
        <button
          type="button"
          data-testid="comment-filter-all"
          aria-pressed={filter === "all"}
          onClick={() => setFilter("all")}
          className={
            filter === "all"
              ? "inline-flex h-9 items-center rounded-full bg-accent px-3 text-xs font-medium text-bg"
              : "inline-flex h-9 items-center rounded-full border border-fg/15 px-3 text-xs"
          }
        >
          {t.commentTagAll}
        </button>
        {COMMENT_TAGS.map((value) => (
          <button
            key={value}
            type="button"
            data-testid={`comment-filter-${value}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={
              filter === value
                ? "inline-flex h-9 items-center rounded-full bg-accent px-3 text-xs font-medium text-bg"
                : "inline-flex h-9 items-center rounded-full border border-fg/15 px-3 text-xs"
            }
          >
            {commentTagLabel(value, t)}
          </button>
        ))}
      </div>

      {signedIn && !ended ? (
        <form
          data-testid="comment-form"
          className="min-w-0 space-y-2 rounded-card border border-fg/10 bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label className="block min-w-0 text-xs text-muted">
            {t.commentTagLabel}
            <select
              name="commentTag"
              data-testid="comment-tag"
              value={tag}
              onChange={(event) => setTag(event.target.value as CommentTag | "")}
              className={inputClass}
            >
              <option value="">{t.commentTagAll}</option>
              {COMMENT_TAGS.map((value) => (
                <option key={value} value={value}>
                  {commentTagLabel(value, t)}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-0 text-xs text-muted">
            {t.commentTitle}
            <textarea
              name="commentBody"
              data-testid="comment-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              required
              maxLength={1500}
              placeholder={t.commentPlaceholder}
              className={textareaClass}
            />
          </label>
          {error ? (
            <p role="alert" className="break-words text-sm text-accent">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            data-testid="comment-submit"
            disabled={post.isPending}
            className="h-11 w-full rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60 sm:w-auto"
          >
            {post.isPending ? t.working : t.commentPost}
          </button>
        </form>
      ) : !signedIn && !ended ? (
        <p className="rounded-card border border-fg/10 bg-surface p-3 text-sm text-muted">
          <Link to="/login" search={langSearch(lang)} className="font-medium text-accent">
            {t.commentSignIn}
          </Link>
        </p>
      ) : null}

      {roots.length === 0 ? (
        <p className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-muted">{t.commentEmpty}</p>
      ) : (
        <div className="min-w-0 space-y-3">
          {roots.map((comment) => (
            <CommentNode
              key={comment.id}
              comment={comment}
              replies={repliesByParent.get(comment.id) ?? []}
              contestSlug={contest.slug}
              signedIn={signedIn}
              ended={ended}
              onChanged={invalidate}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function CommentNode({
  comment,
  replies,
  contestSlug,
  signedIn,
  ended,
  onChanged,
  isReply = false,
}: {
  comment: PublicComment;
  replies?: PublicComment[];
  contestSlug: string;
  signedIn: boolean;
  ended: boolean;
  onChanged: () => void;
  isReply?: boolean;
}) {
  const { lang, t } = useI18n();
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [replyError, setReplyError] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>("spam");
  const [reportDetail, setReportDetail] = useState("");
  const [reportError, setReportError] = useState("");
  const [reported, setReported] = useState(false);

  const reply = useMutation({
    mutationFn: () =>
      createComment({
        data: { contestSlug, parentId: comment.id, tag: null, body: replyBody },
      }),
  });
  const helpful = useMutation({
    mutationFn: () => toggleCommentHelpful({ data: { commentId: comment.id } }),
  });
  const remove = useMutation({
    mutationFn: () => deleteMyComment({ data: { id: comment.id } }),
  });
  const report = useMutation({
    mutationFn: () =>
      reportCommunityItem({
        data: {
          targetType: "comment",
          targetId: comment.id,
          reason: reportReason,
          detail: reportDetail,
        },
      }),
  });

  const submitReply = () => {
    setReplyError("");
    reply.mutate(undefined, {
      onSuccess: () => {
        setReplyBody("");
        setReplyOpen(false);
        onChanged();
      },
      onError: (err: unknown) => setReplyError(err instanceof Error ? err.message : t.actionFailed),
    });
  };

  const submitReport = () => {
    setReportError("");
    report.mutate(undefined, {
      onSuccess: () => {
        setReported(true);
        setReportOpen(false);
        setReportDetail("");
      },
      onError: (err: unknown) => setReportError(err instanceof Error ? err.message : t.actionFailed),
    });
  };

  return (
    <div data-testid="comment-item" data-comment-id={comment.id} className={isReply ? "ml-4 min-w-0 sm:ml-6" : "min-w-0"}>
      <article
        className={
          isReply
            ? "min-w-0 space-y-2 border-l border-fg/15 pl-3"
            : "min-w-0 space-y-2 rounded-card border border-fg/10 bg-surface p-4"
        }
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted">
          <span className="break-words font-medium text-fg">{comment.authorLabel}</span>
          <span>{comment.createdAt.slice(0, 10)}</span>
          {comment.tag ? (
            <span className="rounded-full border border-fg/15 px-2 py-0.5">
              {commentTagLabel(comment.tag, t)}
            </span>
          ) : null}
          {comment.pinned ? (
            <span data-testid="comment-pinned-badge" className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-accent">
              {t.commentPinned}
            </span>
          ) : null}
        </div>
        <p className="whitespace-pre-line break-words text-sm leading-relaxed">{comment.body}</p>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {signedIn ? (
            <button
              type="button"
              data-testid={`comment-helpful-${comment.id}`}
              aria-pressed={comment.viewerFoundHelpful}
              disabled={helpful.isPending}
              onClick={() =>
                helpful.mutate(undefined, {
                  onSuccess: () => onChanged(),
                })
              }
              className={
                comment.viewerFoundHelpful
                  ? "inline-flex h-9 items-center gap-1 rounded-lg border border-accent bg-accent/10 px-2.5 text-xs font-medium text-accent disabled:opacity-60"
                  : "inline-flex h-9 items-center gap-1 rounded-lg border border-fg/15 px-2.5 text-xs disabled:opacity-60"
              }
            >
              <span>{t.commentHelpful}</span>
              <span data-testid={`comment-helpful-count-${comment.id}`} className="tabular-nums">
                {comment.helpfulCount}
              </span>
            </button>
          ) : (
            <Link to="/login" search={langSearch(lang)} className={smallButton}>
              {t.commentHelpful} {comment.helpfulCount}
            </Link>
          )}

          {!isReply && signedIn && !ended ? (
            <button
              type="button"
              data-testid={`comment-reply-toggle-${comment.id}`}
              onClick={() => setReplyOpen((value) => !value)}
              className={smallButton}
            >
              {replyOpen ? t.commentCancel : t.commentReply}
            </button>
          ) : null}

          {comment.isAuthor ? (
            <button
              type="button"
              data-testid={`comment-delete-${comment.id}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate(undefined, { onSuccess: () => onChanged() })}
              className={smallButton}
            >
              {t.commentDelete}
            </button>
          ) : null}

          {signedIn ? (
            <button
              type="button"
              data-testid={`comment-report-toggle-${comment.id}`}
              onClick={() => setReportOpen((value) => !value)}
              className={smallButton}
            >
              {t.commentReport}
            </button>
          ) : (
            <Link to="/login" search={langSearch(lang)} className={smallButton}>
              {t.commentReport}
            </Link>
          )}
        </div>

        {reported ? (
          <p role="status" className="text-xs text-accent">
            {t.teamReportSent}
          </p>
        ) : null}

        {replyOpen && !isReply && signedIn && !ended ? (
          <form
            data-testid={`comment-reply-form-${comment.id}`}
            className="min-w-0 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitReply();
            }}
          >
            <label className="block min-w-0 text-xs text-muted">
              {t.commentReply}
              <textarea
                name="commentReplyBody"
                data-testid={`comment-reply-input-${comment.id}`}
                value={replyBody}
                onChange={(event) => setReplyBody(event.target.value)}
                required
                maxLength={1500}
                placeholder={t.commentReplyPlaceholder}
                className={textareaClass}
              />
            </label>
            <p className="text-xs text-muted">{t.commentReplyDepthHint}</p>
            {replyError ? (
              <p role="alert" className="break-words text-sm text-accent">
                {replyError}
              </p>
            ) : null}
            <button
              type="submit"
              data-testid={`comment-reply-submit-${comment.id}`}
              disabled={reply.isPending}
              className="h-10 rounded-lg bg-accent px-3 text-sm font-medium text-bg disabled:opacity-60"
            >
              {reply.isPending ? t.working : t.commentReply}
            </button>
          </form>
        ) : null}

        {reportOpen ? (
          <form
            data-testid={`comment-report-form-${comment.id}`}
            className="min-w-0 space-y-2 rounded-lg border border-fg/10 bg-bg/60 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              submitReport();
            }}
          >
            <label className="block min-w-0 text-xs text-muted">
              {t.teamReportReason}
              <select
                name="commentReportReason"
                data-testid={`comment-report-reason-${comment.id}`}
                value={reportReason}
                onChange={(event) => setReportReason(event.target.value as ReportReason)}
                className={inputClass}
              >
                {REPORT_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {reportReasonLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamReportDetail}
              <textarea
                name="commentReportDetail"
                data-testid={`comment-report-detail-${comment.id}`}
                value={reportDetail}
                onChange={(event) => setReportDetail(event.target.value)}
                maxLength={500}
                placeholder={t.teamReportDetailPlaceholder}
                className={textareaClass}
              />
            </label>
            {reportError ? (
              <p role="alert" className="break-words text-sm text-accent">
                {reportError}
              </p>
            ) : null}
            <button
              type="submit"
              data-testid={`comment-report-submit-${comment.id}`}
              disabled={report.isPending}
              className="h-10 rounded-lg border border-fg/15 px-3 text-sm disabled:opacity-60"
            >
              {report.isPending ? t.working : t.teamReportSubmit}
            </button>
          </form>
        ) : null}
      </article>

      {replies && replies.length > 0 ? (
        <div className="mt-3 min-w-0 space-y-3">
          {replies.map((child) => (
            <CommentNode
              key={child.id}
              comment={child}
              contestSlug={contestSlug}
              signedIn={signedIn}
              ended={ended}
              onChanged={onChanged}
              isReply
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
