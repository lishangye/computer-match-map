import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import type { Contest } from "@/data/types";
import {
  CONTACT_CHANNELS,
  TEAM_GOALS,
  TEAM_ROLES,
  teamModeForFormat,
  type ContactChannel,
  type PublicTeamPost,
  type TeamGoal,
  type TeamRole,
} from "@/lib/community";
import { contactChannelLabel, teamGoalLabel, teamRoleLabel } from "@/lib/community-ui";
import { createTeamPost, listTeamPosts } from "@/lib/community.functions";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { isEnded, todayISO } from "@/lib/contest";
import { useI18n } from "@/lib/i18n";
import { TeamPostCard } from "@/components/team-post-card";
import { langSearch } from "@/lib/site";

const inputClass = "mt-1 h-11 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg";
const textareaClass = "mt-1 min-h-24 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg";

export function ContestTeamSection({
  contest,
  initialPosts = [],
}: {
  contest: Contest;
  initialPosts?: PublicTeamPost[];
}) {
  const { lang, t } = useI18n();
  const user = useCurrentUser();
  const signedIn = Boolean(user);
  const ended = isEnded(contest, todayISO());
  const mode = teamModeForFormat(contest.format.team);
  const [showCreate, setShowCreate] = useState(false);
  const [posts, setPosts] = useState<PublicTeamPost[]>(initialPosts);

  const [title, setTitle] = useState("");
  const [rolesNeeded, setRolesNeeded] = useState<TeamRole[]>(["algorithm"]);
  const [spotsTotal, setSpotsTotal] = useState(2);
  const [goal, setGoal] = useState<TeamGoal>("learn");
  const [timezone, setTimezone] = useState("Asia/Shanghai");
  const [commitment, setCommitment] = useState("");
  const [intro, setIntro] = useState("");
  const [contactChannel, setContactChannel] = useState<ContactChannel>("wechat");
  const [contactValue, setContactValue] = useState("");
  const [formError, setFormError] = useState("");
  const [created, setCreated] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const result = await listTeamPosts({ data: { contestSlug: contest.slug } });
      setPosts(result.posts);
    } catch {
      /* keep the loader snapshot if a refresh fails */
    }
  }, [contest.slug]);

  // Fetch once after hydration so the owner's view picks up session-aware
  // contact fields without poisoning the server-side render cache.
  useEffect(() => {
    let cancel = false;
    void listTeamPosts({ data: { contestSlug: contest.slug } })
      .then((result) => {
        if (!cancel) setPosts(result.posts);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [contest.slug]);

  const create = useMutation({
    mutationFn: () =>
      createTeamPost({
        data: {
          contestSlug: contest.slug,
          mode,
          title,
          rolesNeeded,
          spotsTotal,
          spotsLeft: spotsTotal,
          goal,
          timezone,
          commitment,
          intro,
          contactChannel,
          contactValue,
        },
      }),
  });

  const invalidate = () => {
    void refresh();
  };

  const toggleRole = (role: TeamRole) => {
    setRolesNeeded((current) =>
      current.includes(role) ? current.filter((item) => item !== role) : [...current, role],
    );
  };

  const submit = () => {
    setFormError("");
    create.mutate(undefined, {
      onSuccess: () => {
        setCreated(true);
        setShowCreate(false);
        setTitle("");
        setRolesNeeded(["algorithm"]);
        setSpotsTotal(2);
        setGoal("learn");
        setTimezone("Asia/Shanghai");
        setCommitment("");
        setIntro("");
        setContactValue("");
        invalidate();
      },
      onError: (err: unknown) => setFormError(err instanceof Error ? err.message : t.actionFailed),
    });
  };

  const visiblePosts = posts.filter((post) => post.status !== "closed");

  return (
    <section data-testid="team-section" className="min-w-0 space-y-4">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 data-testid="team-section-title" className="text-xl font-semibold">
            {mode === "study_buddy" ? t.teamStudyTitle : t.teamTitle}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            {mode === "study_buddy" ? t.teamStudyLead : t.teamLead}
          </p>
        </div>
        <Link
          to="/teams"
          search={{ ...langSearch(lang), contest: contest.slug }}
          className="inline-flex h-10 items-center text-sm font-medium text-accent"
        >
          {t.teamBrowseAll}
        </Link>
      </div>

      {ended ? (
        <p role="status" className="rounded-card border border-fg/10 bg-surface p-3 text-sm text-muted">
          {t.teamEndedNotice}
        </p>
      ) : null}

      <div className="min-w-0">
        {signedIn && !ended ? (
          <button
            type="button"
            data-testid="team-create-toggle"
            onClick={() => setShowCreate((value) => !value)}
            className="h-11 rounded-lg bg-accent px-4 text-sm font-medium text-bg"
          >
            {showCreate ? t.commentCancel : t.teamPostCreate}
          </button>
        ) : !signedIn && !ended ? (
          <p className="rounded-card border border-fg/10 bg-surface p-3 text-sm text-muted">
            <Link to="/login" search={langSearch(lang)} className="font-medium text-accent">
              {t.teamSignInToPost}
            </Link>
          </p>
        ) : null}
      </div>

      {created ? (
        <p role="status" className="text-sm text-accent">
          {t.teamPostCreated}
        </p>
      ) : null}

      {showCreate && signedIn && !ended ? (
        <form
          data-testid="team-post-form"
          className="min-w-0 space-y-3 rounded-card border border-fg/10 bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <h3 className="text-base font-semibold">{t.teamPostCreateTitle}</h3>
          <label className="block min-w-0 text-sm">
            <span className="font-medium">{t.teamPostTitle} *</span>
            <input
              name="teamPostTitle"
              data-testid="team-post-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              minLength={3}
              maxLength={120}
              className={inputClass}
            />
          </label>
          <fieldset className="min-w-0">
            <legend className="text-sm font-medium">{t.teamPostRoles} *</legend>
            <div className="mt-2 flex min-w-0 flex-wrap gap-2">
              {TEAM_ROLES.map((role) => {
                const checked = rolesNeeded.includes(role);
                return (
                  <label
                    key={role}
                    className={
                      checked
                        ? "inline-flex min-h-10 items-center gap-2 rounded-lg border border-accent bg-accent/10 px-3 text-sm"
                        : "inline-flex min-h-10 items-center gap-2 rounded-lg border border-fg/15 px-3 text-sm"
                    }
                  >
                    <input
                      type="checkbox"
                      name="teamPostRoles"
                      value={role}
                      checked={checked}
                      onChange={() => toggleRole(role)}
                      className="size-4"
                    />
                    {teamRoleLabel(role, t)}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block min-w-0 text-sm">
              <span className="font-medium">{t.teamPostSpots} *</span>
              <input
                type="number"
                name="teamPostSpots"
                data-testid="team-post-spots"
                min={2}
                max={50}
                value={spotsTotal}
                onChange={(event) => setSpotsTotal(Math.max(2, Number(event.target.value) || 2))}
                required
                className={inputClass}
              />
            </label>
            <label className="block min-w-0 text-sm">
              <span className="font-medium">{t.teamPostGoal} *</span>
              <select
                name="teamPostGoal"
                value={goal}
                onChange={(event) => setGoal(event.target.value as TeamGoal)}
                className={inputClass}
              >
                {TEAM_GOALS.map((value) => (
                  <option key={value} value={value}>
                    {teamGoalLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-sm">
              <span className="font-medium">{t.teamPostTimezone} *</span>
              <input
                name="teamPostTimezone"
                data-testid="team-post-timezone"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                required
                maxLength={64}
                className={inputClass}
              />
            </label>
            <label className="block min-w-0 text-sm">
              <span className="font-medium">{t.teamPostCommitment}</span>
              <input
                name="teamPostCommitment"
                value={commitment}
                onChange={(event) => setCommitment(event.target.value)}
                maxLength={80}
                className={inputClass}
              />
            </label>
            <label className="block min-w-0 text-sm">
              <span className="font-medium">{t.teamContactChannel} *</span>
              <select
                name="teamPostContactChannel"
                data-testid="team-post-contact-channel"
                value={contactChannel}
                onChange={(event) => setContactChannel(event.target.value as ContactChannel)}
                className={inputClass}
              >
                {CONTACT_CHANNELS.map((value) => (
                  <option key={value} value={value}>
                    {contactChannelLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-sm">
              <span className="font-medium">{t.teamContactValue} *</span>
              <input
                name="teamPostContactValue"
                data-testid="team-post-contact-value"
                value={contactValue}
                onChange={(event) => setContactValue(event.target.value)}
                required
                maxLength={200}
                className={inputClass}
              />
            </label>
          </div>
          <label className="block min-w-0 text-sm">
            <span className="font-medium">{t.teamPostIntro}</span>
            <textarea
              name="teamPostIntro"
              value={intro}
              onChange={(event) => setIntro(event.target.value)}
              maxLength={800}
              className={textareaClass}
            />
          </label>
          <p className="text-xs leading-relaxed text-muted">{t.teamApplyContactNote}</p>
          {formError ? (
            <p role="alert" className="break-words text-sm text-accent">
              {formError}
            </p>
          ) : null}
          <button
            type="submit"
            data-testid="team-post-submit"
            disabled={create.isPending}
            className="h-11 w-full rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60 sm:w-auto"
          >
            {create.isPending ? t.working : t.teamPostSubmit}
          </button>
        </form>
      ) : null}

      {visiblePosts.length === 0 ? (
        <p className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-muted">{t.teamPostEmpty}</p>
      ) : (
        <div className="min-w-0 space-y-3">
          {visiblePosts.map((post) => (
            <TeamPostCard
              key={post.id}
              post={post}
              ended={ended}
              signedIn={signedIn}
              onChanged={invalidate}
            />
          ))}
        </div>
      )}
    </section>
  );
}
