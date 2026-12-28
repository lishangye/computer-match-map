import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import {
  CONTACT_CHANNELS,
  REPORT_REASONS,
  TEAM_ROLES,
  type PublicTeamPost,
  type ReportReason,
  type TeamRole,
} from "@/lib/community";
import { applicationStatusLabel, contactChannelLabel, reportReasonLabel, teamGoalLabel, teamModeLabel, teamPostStatusLabel, teamRoleLabel } from "@/lib/community-ui";
import { applyToTeamPost, reportCommunityItem } from "@/lib/community.functions";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

const inputClass = "mt-1 h-11 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg";
const textareaClass = "mt-1 min-h-24 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg";

export function TeamPostCard({
  post,
  contestLabel,
  linkContest = false,
  ended = false,
  signedIn,
  onChanged,
}: {
  post: PublicTeamPost;
  contestLabel?: string;
  linkContest?: boolean;
  ended?: boolean;
  signedIn: boolean;
  onChanged: () => void;
}) {
  const { lang, t } = useI18n();
  const [showApply, setShowApply] = useState(false);
  const [role, setRole] = useState<TeamRole>(post.rolesNeeded[0] ?? "other");
  const [intro, setIntro] = useState("");
  const [contactChannel, setContactChannel] = useState<(typeof CONTACT_CHANNELS)[number]>("wechat");
  const [contactValue, setContactValue] = useState("");
  const [applyError, setApplyError] = useState("");
  const [applied, setApplied] = useState(false);

  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>("spam");
  const [reportDetail, setReportDetail] = useState("");
  const [reportError, setReportError] = useState("");
  const [reported, setReported] = useState(false);

  const apply = useMutation({
    mutationFn: () =>
      applyToTeamPost({
        data: {
          postId: post.id,
          role,
          intro,
          contactChannel,
          contactValue,
        },
      }),
  });
  const report = useMutation({
    mutationFn: () =>
      reportCommunityItem({
        data: {
          targetType: "team_post",
          targetId: post.id,
          reason: reportReason,
          detail: reportDetail,
        },
      }),
  });

  const statusLabel = teamPostStatusLabel(post.status, t);
  const canApply =
    signedIn &&
    !post.isOwner &&
    !ended &&
    post.status === "open" &&
    post.spotsLeft > 0 &&
    (post.viewerApplicationStatus === null || post.viewerApplicationStatus === "withdrawn");

  const submitApply = () => {
    setApplyError("");
    apply.mutate(undefined, {
      onSuccess: () => {
        setApplied(true);
        setShowApply(false);
        setIntro("");
        setContactValue("");
        onChanged();
      },
      onError: (err: unknown) => setApplyError(err instanceof Error ? err.message : t.actionFailed),
    });
  };

  const submitReport = () => {
    setReportError("");
    report.mutate(undefined, {
      onSuccess: () => {
        setReported(true);
        setShowReport(false);
        setReportDetail("");
      },
      onError: (err: unknown) => setReportError(err instanceof Error ? err.message : t.actionFailed),
    });
  };

  return (
    <article
      data-testid="team-post-card"
      data-post-id={post.id}
      className="min-w-0 space-y-3 rounded-card border border-fg/10 bg-surface p-4"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-semibold">{post.title}</h3>
          <p className="mt-1 break-words text-xs text-muted">
            {t.teamPostedBy} {post.ownerLabel} · {teamModeLabel(post.mode, t)}
            {contestLabel ? (
              <>
                {" · "}
                {linkContest ? (
                  <Link
                    to="/contest/$slug"
                    params={{ slug: post.contestSlug }}
                    search={langSearch(lang)}
                    className="text-accent"
                  >
                    {contestLabel}
                  </Link>
                ) : (
                  contestLabel
                )}
              </>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5 text-xs">
          <span
            className={
              post.status === "open"
                ? "rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-accent"
                : "rounded-full border border-fg/15 px-2 py-0.5 text-muted"
            }
          >
            {statusLabel}
          </span>
          {post.isOwner ? (
            <span className="rounded-full border border-fg/15 px-2 py-0.5 text-muted">{t.teamOwnPost}</span>
          ) : null}
        </div>
      </div>

      <dl className="grid min-w-0 grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-muted">{t.teamSpotsLeft}</dt>
          <dd className="font-medium tabular-nums">
            {post.spotsLeft} / {post.spotsTotal}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted">{t.teamGoal}</dt>
          <dd className="break-words font-medium">{teamGoalLabel(post.goal, t)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted">{t.teamTimezone}</dt>
          <dd className="break-words font-medium">{post.timezone}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted">{t.teamCommitment}</dt>
          <dd className="break-words font-medium">{post.commitment || "—"}</dd>
        </div>
      </dl>

      <div className="flex min-w-0 flex-wrap gap-1.5">
        {post.rolesNeeded.map((item) => (
          <span key={item} className="rounded-full border border-fg/15 px-2 py-0.5 text-xs">
            {teamRoleLabel(item, t)}
          </span>
        ))}
      </div>

      {post.intro ? <p className="whitespace-pre-line break-words text-sm leading-relaxed">{post.intro}</p> : null}

      {post.contactUnlocked && post.contactValue ? (
        <div
          data-testid="post-contact-unlocked"
          className="min-w-0 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm"
        >
          <p className="text-xs font-medium text-accent">{t.teamContactUnlocked}</p>
          <p className="mt-1 break-words">
            {post.contactChannel ? contactChannelLabel(post.contactChannel, t) : t.teamContact}:{" "}
            <span data-testid="post-contact-value" className="font-medium break-all">
              {post.contactValue}
            </span>
          </p>
        </div>
      ) : (
        <p data-testid="post-contact-private" className="rounded-lg border border-fg/10 bg-bg/60 px-3 py-2 text-xs leading-relaxed text-muted">
          {t.teamContactPrivate}
        </p>
      )}

      {!post.isOwner && post.viewerApplicationStatus ? (
        <p className="text-xs text-muted">
          {t.teamAppliedStatus}: {applicationStatusLabel(post.viewerApplicationStatus, t)}
        </p>
      ) : null}
      {applied ? (
        <p role="status" className="text-xs text-accent">
          {t.teamApplyPending}
        </p>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {canApply ? (
          <button
            type="button"
            data-testid={`apply-toggle-${post.id}`}
            onClick={() => setShowApply((value) => !value)}
            className="h-10 rounded-lg bg-accent px-3 text-sm font-medium text-bg"
          >
            {t.teamApply}
          </button>
        ) : null}
        {!post.isOwner && !signedIn && !ended ? (
          <Link
            to="/login"
            search={langSearch(lang)}
            className="inline-flex h-10 items-center text-xs font-medium text-accent"
          >
            {t.teamSignInToApply}
          </Link>
        ) : null}
        {signedIn ? (
          <button
            type="button"
            data-testid={`report-toggle-post-${post.id}`}
            onClick={() => setShowReport((value) => !value)}
            className="h-10 rounded-lg border border-fg/15 px-3 text-xs text-muted"
          >
            {t.teamReport}
          </button>
        ) : (
          <Link to="/login" search={langSearch(lang)} className="inline-flex h-10 items-center text-xs text-muted">
            {t.teamReportSignIn}
          </Link>
        )}
      </div>

      {showApply ? (
        <form
          data-testid={`apply-form-${post.id}`}
          className="min-w-0 space-y-3 rounded-lg border border-fg/10 bg-bg/60 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            submitApply();
          }}
        >
          <p className="text-sm font-medium">{t.teamApplyTitle}</p>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block min-w-0 text-xs text-muted">
              {t.teamApplyRole}
              <select
                name="applyRole"
                value={role}
                onChange={(event) => setRole(event.target.value as TeamRole)}
                className={inputClass}
              >
                {TEAM_ROLES.map((value) => (
                  <option key={value} value={value}>
                    {teamRoleLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamContactChannel}
              <select
                name="applyContactChannel"
                value={contactChannel}
                onChange={(event) => setContactChannel(event.target.value as (typeof CONTACT_CHANNELS)[number])}
                className={inputClass}
              >
                {CONTACT_CHANNELS.map((value) => (
                  <option key={value} value={value}>
                    {contactChannelLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block min-w-0 text-xs text-muted">
            {t.teamContactValue} *
            <input
              name="applyContactValue"
              value={contactValue}
              onChange={(event) => setContactValue(event.target.value)}
              required
              maxLength={200}
              className={inputClass}
            />
          </label>
          <label className="block min-w-0 text-xs text-muted">
            {t.teamApplyIntro}
            <textarea
              name="applyIntro"
              value={intro}
              onChange={(event) => setIntro(event.target.value)}
              maxLength={500}
              placeholder={t.teamApplyIntroPlaceholder}
              className={textareaClass}
            />
          </label>
          <p className="text-xs leading-relaxed text-muted">{t.teamApplyContactNote}</p>
          {applyError ? (
            <p role="alert" className="break-words text-sm text-accent">
              {applyError}
            </p>
          ) : null}
          <button
            type="submit"
            data-testid="apply-submit"
            disabled={apply.isPending}
            className="h-11 w-full rounded-lg bg-accent px-3 text-sm font-medium text-bg disabled:opacity-60 sm:w-auto"
          >
            {apply.isPending ? t.working : t.teamApplySubmit}
          </button>
        </form>
      ) : null}

      {showReport ? (
        <form
          data-testid={`report-form-post-${post.id}`}
          className="min-w-0 space-y-2 rounded-lg border border-fg/10 bg-bg/60 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            submitReport();
          }}
        >
          <label className="block min-w-0 text-xs text-muted">
            {t.teamReportReason}
            <select
              name="reportReason"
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
              name="reportDetail"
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
            data-testid="report-submit"
            disabled={report.isPending}
            className="h-11 rounded-lg border border-fg/15 px-3 text-sm disabled:opacity-60"
          >
            {report.isPending ? t.working : t.teamReportSubmit}
          </button>
        </form>
      ) : null}
      {reported ? (
        <p role="status" className="text-xs text-accent">
          {t.teamReportSent}
        </p>
      ) : null}
    </article>
  );
}
