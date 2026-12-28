import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteMyTeamPost,
  listMyTeamsDashboard,
  reviewTeamApplication,
  updateMyTeamPostStatus,
  withdrawMyApplication,
} from "@/lib/community.functions";
import {
  applicationStatusLabel,
  contactChannelLabel,
  teamGoalLabel,
  teamModeLabel,
  teamPostStatusLabel,
  teamRoleLabel,
} from "@/lib/community-ui";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

export function MyTeamsDashboardPanel() {
  const { lang, t } = useI18n();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const dashboard = useQuery({
    queryKey: ["my-teams"],
    queryFn: () => listMyTeamsDashboard(),
    staleTime: 0,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["my-teams"] });
    void queryClient.invalidateQueries({ queryKey: ["team-posts"] });
  };

  const statusMutation = useMutation({
    mutationFn: (input: { id: number; status: "open" | "full" | "closed" }) =>
      updateMyTeamPostStatus({ data: input }),
  });
  const reviewMutation = useMutation({
    mutationFn: (input: { id: number; decision: "accept" | "decline" }) =>
      reviewTeamApplication({ data: input }),
  });
  const withdrawMutation = useMutation({
    mutationFn: (input: { id: number }) => withdrawMyApplication({ data: input }),
  });
  const deleteMutation = useMutation({
    mutationFn: (input: { id: number }) => deleteMyTeamPost({ data: input }),
  });

  const run = (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    void fn()
      .then(() => invalidate())
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t.actionFailed))
      .finally(() => setBusy(null));
  };

  if (dashboard.isPending) {
    return <div className="h-32 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }
  if (dashboard.isError) {
    return (
      <p role="alert" className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-accent">
        {dashboard.error instanceof Error ? dashboard.error.message : t.actionFailed}
      </p>
    );
  }

  const { posts, applications } = dashboard.data;
  const statusOptions: Array<{ value: "open" | "full" | "closed"; label: string }> = [
    { value: "open", label: t.teamsMarkOpen },
    { value: "full", label: t.teamsMarkFull },
    { value: "closed", label: t.teamsMarkClosed },
  ];

  return (
    <div className="min-w-0 space-y-5" data-testid="my-teams-panel">
      {error ? (
        <p role="alert" className="break-words rounded-card border border-accent/40 bg-accent/5 p-3 text-sm text-accent">
          {error}
        </p>
      ) : null}

      <section className="min-w-0 space-y-3">
        <h2 className="text-lg font-semibold">{t.teamsMyPosts}</h2>
        {posts.length === 0 ? (
          <p className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-muted">{t.teamsNoPosts}</p>
        ) : (
          <div className="min-w-0 space-y-3">
            {posts.map((post) => (
              <article
                key={post.id}
                data-testid="my-team-post"
                data-post-id={post.id}
                className="min-w-0 space-y-3 rounded-card border border-fg/10 bg-surface p-4"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold">{post.title}</h3>
                    <p className="mt-1 break-words text-xs text-muted">
                      <Link to="/contest/$slug" params={{ slug: post.contestSlug }} search={langSearch(lang)} className="text-accent">
                        {post.contestSlug}
                      </Link>{" "}
                      · {teamModeLabel(post.mode, t)} · {teamGoalLabel(post.goal, t)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5 text-xs">
                    <span className="rounded-full border border-fg/15 px-2 py-0.5">
                      {teamPostStatusLabel(post.status, t)}
                    </span>
                    <span className="rounded-full border border-fg/15 px-2 py-0.5 tabular-nums">
                      {post.spotsLeft} / {post.spotsTotal}
                    </span>
                    {post.hidden ? (
                      <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-accent">
                        {t.teamsHiddenNotice}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex min-w-0 flex-wrap gap-1.5">
                  {post.rolesNeeded.map((role) => (
                    <span key={role} className="rounded-full border border-fg/15 px-2 py-0.5 text-xs">
                      {teamRoleLabel(role, t)}
                    </span>
                  ))}
                </div>

                {post.intro ? <p className="whitespace-pre-line break-words text-sm">{post.intro}</p> : null}

                <div className="min-w-0 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
                  <p className="font-medium text-accent">{t.teamContact}</p>
                  <p className="mt-1 break-words">
                    {contactChannelLabel(post.contactChannel, t)}:{" "}
                    <span className="break-all font-medium">{post.contactValue}</span>
                  </p>
                </div>

                <div className="flex min-w-0 flex-wrap gap-2">
                  {statusOptions
                    .filter((option) => option.value !== post.status)
                    .map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        data-testid={`team-post-status-${post.id}-${option.value}`}
                        disabled={busy === `status-${post.id}-${option.value}`}
                        onClick={() =>
                          run(`status-${post.id}-${option.value}`, () =>
                            statusMutation.mutateAsync({ id: post.id, status: option.value }),
                          )
                        }
                        className="h-9 rounded-lg border border-fg/15 px-2.5 text-xs disabled:opacity-60"
                      >
                        {option.label}
                      </button>
                    ))}
                  <button
                    type="button"
                    data-testid={`team-post-delete-${post.id}`}
                    disabled={busy === `delete-${post.id}`}
                    onClick={() => run(`delete-${post.id}`, () => deleteMutation.mutateAsync({ id: post.id }))}
                    className="h-9 rounded-lg border border-fg/15 px-2.5 text-xs text-muted disabled:opacity-60"
                  >
                    {t.teamsDelete}
                  </button>
                </div>

                <div className="min-w-0 space-y-2 border-t border-fg/10 pt-3">
                  <h4 className="text-sm font-semibold">
                    {t.teamsApplicants} ({post.applicants.length})
                  </h4>
                  {post.applicants.length === 0 ? (
                    <p className="text-xs text-muted">{t.teamsNoApplicants}</p>
                  ) : (
                    <ul className="min-w-0 space-y-2">
                      {post.applicants.map((applicant) => (
                        <li
                          key={applicant.id}
                          data-testid="team-applicant"
                          data-application-id={applicant.id}
                          className="min-w-0 space-y-2 rounded-lg border border-fg/10 bg-bg/50 p-3 text-sm"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                            <span className="break-words font-medium">{applicant.applicantLabel}</span>
                            <span className="rounded-full border border-fg/15 px-2 py-0.5">
                              {teamRoleLabel(applicant.role, t)}
                            </span>
                            <span className="rounded-full border border-fg/15 px-2 py-0.5">
                              {applicationStatusLabel(applicant.status, t)}
                            </span>
                          </div>
                          {applicant.intro ? (
                            <p className="whitespace-pre-line break-words text-sm">{applicant.intro}</p>
                          ) : null}
                          {applicant.contactUnlocked && applicant.contactValue ? (
                            <p
                              data-testid="applicant-contact-unlocked"
                              className="break-words rounded-lg border border-accent/30 bg-accent/5 px-2 py-1.5 text-xs"
                            >
                              {t.teamsApplicantContact}:{" "}
                              {applicant.contactChannel
                                ? contactChannelLabel(applicant.contactChannel, t)
                                : t.teamContact}
                              : <span className="break-all font-medium">{applicant.contactValue}</span>
                            </p>
                          ) : (
                            <p data-testid="applicant-contact-hidden" className="text-xs text-muted">
                              {t.teamsApplicantContactHidden}
                            </p>
                          )}
                          {applicant.status === "pending" ? (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                data-testid={`application-accept-${applicant.id}`}
                                disabled={busy === `accept-${applicant.id}`}
                                onClick={() =>
                                  run(`accept-${applicant.id}`, () =>
                                    reviewMutation.mutateAsync({ id: applicant.id, decision: "accept" }),
                                  )
                                }
                                className="h-9 rounded-lg bg-accent px-3 text-xs font-medium text-bg disabled:opacity-60"
                              >
                                {t.teamsAccept}
                              </button>
                              <button
                                type="button"
                                data-testid={`application-decline-${applicant.id}`}
                                disabled={busy === `decline-${applicant.id}`}
                                onClick={() =>
                                  run(`decline-${applicant.id}`, () =>
                                    reviewMutation.mutateAsync({ id: applicant.id, decision: "decline" }),
                                  )
                                }
                                className="h-9 rounded-lg border border-fg/15 px-3 text-xs disabled:opacity-60"
                              >
                                {t.teamsDecline}
                              </button>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="min-w-0 space-y-3">
        <h2 className="text-lg font-semibold">{t.teamsMyApplications}</h2>
        {applications.length === 0 ? (
          <p className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-muted">
            {t.teamsNoApplications}
          </p>
        ) : (
          <div className="min-w-0 space-y-3">
            {applications.map((application) => (
              <article
                key={application.id}
                data-testid="my-team-application"
                data-application-id={application.id}
                className="min-w-0 space-y-3 rounded-card border border-fg/10 bg-surface p-4"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold">{application.postTitle}</h3>
                    <p className="mt-1 break-words text-xs text-muted">
                      <Link
                        to="/contest/$slug"
                        params={{ slug: application.contestSlug }}
                        search={langSearch(lang)}
                        className="text-accent"
                      >
                        {application.contestSlug}
                      </Link>{" "}
                      · {teamModeLabel(application.postMode, t)} · {t.teamPostedBy} {application.ownerLabel}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-fg/15 px-2 py-0.5 text-xs">
                    {applicationStatusLabel(application.status, t)}
                  </span>
                </div>

                <p className="text-xs text-muted">
                  {t.teamApplyRole}: {teamRoleLabel(application.role, t)}
                </p>
                {application.intro ? (
                  <p className="whitespace-pre-line break-words text-sm">{application.intro}</p>
                ) : null}

                {application.ownerContactUnlocked && application.ownerContactValue ? (
                  <div
                    data-testid="accepted-owner-contact"
                    className="min-w-0 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm"
                  >
                    <p className="text-xs font-medium text-accent">{t.teamsOwnerContact}</p>
                    <p className="mt-1 break-words">
                      {application.ownerContactChannel
                        ? contactChannelLabel(application.ownerContactChannel, t)
                        : t.teamContact}
                      :{" "}
                      <span className="break-all font-medium">{application.ownerContactValue}</span>
                    </p>
                  </div>
                ) : (
                  <p data-testid="owner-contact-hidden" className="rounded-lg border border-fg/10 bg-bg/60 px-3 py-2 text-xs text-muted">
                    {application.status === "pending"
                      ? t.teamsContactHidden
                      : t.teamsApplicantContactHidden}
                  </p>
                )}

                {application.status === "pending" || application.status === "accepted" ? (
                  <button
                    type="button"
                    data-testid={`application-withdraw-${application.id}`}
                    disabled={busy === `withdraw-${application.id}`}
                    onClick={() =>
                      run(`withdraw-${application.id}`, () =>
                        withdrawMutation.mutateAsync({ id: application.id }),
                      )
                    }
                    className="h-9 rounded-lg border border-fg/15 px-3 text-xs disabled:opacity-60"
                  >
                    {t.teamsWithdraw}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
