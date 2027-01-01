import { useMemo } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Contest, Lang } from "@/data/types";
import {
  TEAM_GOALS,
  TEAM_MODES,
  TEAM_ROLES,
  isTeamGoal,
  isTeamMode,
  isTeamRole,
  type TeamGoal,
  type TeamMode,
  type TeamRole,
} from "@/lib/community";
import { teamGoalLabel, teamModeLabel, teamRoleLabel } from "@/lib/community-ui";
import { listTeamPosts } from "@/lib/community.functions";
import { listPublicContests } from "@/lib/admin/console.functions";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { langOf, seoHead, webPageJsonLd } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { Breadcrumbs } from "@/components/breadcrumb";
import { dictionary } from "@/i18n/dictionary";
import { useI18n } from "@/lib/i18n";
import { TeamPostCard } from "@/components/team-post-card";
import { MyTeamsDashboardPanel } from "@/components/my-teams-dashboard";
import { catalogErrorHeaders, loadPublicDataOrThrow } from "@/lib/catalog-load";
import { PublicDataErrorComponent } from "@/lib/error-component";

type TeamsSearch = {
  lang?: Lang;
  contest?: string;
  role?: TeamRole;
  goal?: TeamGoal;
  timezone?: string;
  mode?: TeamMode;
  status?: "open" | "all";
  tab?: "browse" | "mine";
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const selectClass = "mt-1 h-11 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg";

export const Route = createFileRoute("/teams")({
  validateSearch: (search: Record<string, unknown>): TeamsSearch => ({
    lang: search.lang === "zh" ? "zh" : undefined,
    contest: typeof search.contest === "string" && SLUG_RE.test(search.contest) ? search.contest : undefined,
    role: isTeamRole(search.role) ? search.role : undefined,
    goal: isTeamGoal(search.goal) ? search.goal : undefined,
    timezone: typeof search.timezone === "string" ? search.timezone.slice(0, 64) : undefined,
    mode: isTeamMode(search.mode) ? search.mode : undefined,
    status: search.status === "all" ? "all" : search.status === "open" ? "open" : undefined,
    tab: search.tab === "mine" ? "mine" : undefined,
  }),
  errorComponent: PublicDataErrorComponent,
  headers: catalogErrorHeaders,
  loader: async (): Promise<{ contests: Contest[]; origin: string }> => {
    const [contests, originData] = await Promise.all([
      loadPublicDataOrThrow(() => listPublicContests()),
      seoOriginLoader(),
    ]);
    return { contests, ...originData };
  },
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    const dict = dictionary[lang];
    return seoHead({
      page: "teams",
      lang,
      path: "/teams",
      origin,
      jsonLd: webPageJsonLd({
        lang,
        path: "/teams",
        name: dict.seo.teams.title,
        description: dict.seo.teams.desc,
        origin,
        breadcrumbs: [
          { name: dict.navHome, path: "/" },
          { name: dict.navTeams, path: "/teams" },
        ],
      }),
    });
  },
  component: TeamsPage,
});

function TeamsPage() {
  const { lang, t } = useI18n();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { contests } = Route.useLoaderData();
  const { user, isPending } = useCurrentUserState();
  const signedIn = Boolean(user);
  const queryClient = useQueryClient();

  const tab = search.tab === "mine" ? "mine" : "browse";
  const contest = search.contest ?? "";
  const role = search.role ?? "";
  const goal = search.goal ?? "";
  const timezone = search.timezone ?? "";
  const mode = search.mode ?? "";
  const status = search.status ?? "open";

  const patchSearch = (patch: Partial<TeamsSearch>) => {
    void navigate({
      to: "/teams",
      search: { ...search, ...patch },
      replace: true,
    });
  };

  const contestNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const contestItem of contests) {
      map.set(contestItem.slug, lang === "zh" ? contestItem.name_zh : contestItem.name_en);
    }
    return map;
  }, [contests, lang]);

  const filterData = {
    contestSlug: contest || undefined,
    role: role || undefined,
    goal: goal || undefined,
    timezone: timezone.trim() || undefined,
    mode: mode || undefined,
    status: status === "open" ? ("open" as const) : undefined,
  };

  const postsQuery = useQuery({
    queryKey: ["team-posts", "lobby", filterData],
    queryFn: () => listTeamPosts({ data: filterData }),
    enabled: tab === "browse",
    staleTime: 0,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["team-posts"] });
    void queryClient.invalidateQueries({ queryKey: ["my-teams"] });
  };

  const resetFilters = () => {
    patchSearch({
      contest: undefined,
      role: undefined,
      goal: undefined,
      timezone: undefined,
      mode: undefined,
      status: undefined,
    });
  };

  const posts = postsQuery.data?.posts ?? [];

  return (
    <div data-testid="teams-page" className="min-w-0 space-y-6">
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t.navTeams },
        ]}
      />
      <header className="min-w-0">
        <h1 className="break-words text-3xl font-semibold tracking-tight">{t.teamsTitle}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{t.teamsLead}</p>
      </header>

      <div className="flex min-w-0 flex-wrap gap-2 rounded-card border border-fg/10 bg-surface p-1">
        <button
          type="button"
          data-testid="teams-tab-browse"
          aria-pressed={tab === "browse"}
          onClick={() => patchSearch({ tab: undefined })}
          className={
            tab === "browse"
              ? "min-h-11 min-w-0 flex-1 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-bg"
              : "min-h-11 min-w-0 flex-1 rounded-lg px-3 py-2 text-sm text-muted"
          }
        >
          {t.teamsTabBrowse}
        </button>
        <button
          type="button"
          data-testid="teams-tab-mine"
          aria-pressed={tab === "mine"}
          onClick={() => patchSearch({ tab: "mine" })}
          className={
            tab === "mine"
              ? "min-h-11 min-w-0 flex-1 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-bg"
              : "min-h-11 min-w-0 flex-1 rounded-lg px-3 py-2 text-sm text-muted"
          }
        >
          {t.teamsTabMine}
        </button>
      </div>

      {tab === "browse" ? (
        <>
          <div className="grid min-w-0 gap-3 rounded-card border border-fg/10 bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block min-w-0 text-xs text-muted">
              {t.teamsFilterContest}
              <select
                name="teamsContest"
                data-testid="teams-filter-contest"
                value={contest}
                onChange={(event) => patchSearch({ contest: event.target.value || undefined })}
                className={selectClass}
              >
                <option value="">{t.teamsAll}</option>
                {contests.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {lang === "zh" ? item.name_zh : item.name_en}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamsFilterRole}
              <select
                name="teamsRole"
                data-testid="teams-filter-role"
                value={role}
                onChange={(event) => patchSearch({ role: event.target.value ? (event.target.value as TeamRole) : undefined })}
                className={selectClass}
              >
                <option value="">{t.teamsAll}</option>
                {TEAM_ROLES.map((value) => (
                  <option key={value} value={value}>
                    {teamRoleLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamsFilterGoal}
              <select
                name="teamsGoal"
                data-testid="teams-filter-goal"
                value={goal}
                onChange={(event) => patchSearch({ goal: event.target.value ? (event.target.value as TeamGoal) : undefined })}
                className={selectClass}
              >
                <option value="">{t.teamsAll}</option>
                {TEAM_GOALS.map((value) => (
                  <option key={value} value={value}>
                    {teamGoalLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamsFilterMode}
              <select
                name="teamsMode"
                data-testid="teams-filter-mode"
                value={mode}
                onChange={(event) => patchSearch({ mode: event.target.value ? (event.target.value as TeamMode) : undefined })}
                className={selectClass}
              >
                <option value="">{t.teamModeAll}</option>
                {TEAM_MODES.map((value) => (
                  <option key={value} value={value}>
                    {teamModeLabel(value, t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamsFilterStatus}
              <select
                name="teamsStatus"
                data-testid="teams-filter-status"
                value={status}
                onChange={(event) => patchSearch({ status: event.target.value === "all" ? "all" : undefined })}
                className={selectClass}
              >
                <option value="open">{t.teamStatusOpen}</option>
                <option value="all">{t.teamsAll}</option>
              </select>
            </label>
            <label className="block min-w-0 text-xs text-muted">
              {t.teamsFilterTimezone}
              <input
                name="teamsTimezone"
                data-testid="teams-filter-timezone"
                value={timezone}
                onChange={(event) => patchSearch({ timezone: event.target.value || undefined })}
                maxLength={64}
                placeholder="Asia/Shanghai"
                className="mt-1 h-11 w-full min-w-0 rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
              />
            </label>
            <div className="flex items-end sm:col-span-2 lg:col-span-3">
              <button
                type="button"
                data-testid="teams-filter-reset"
                onClick={resetFilters}
                className="h-11 rounded-lg border border-fg/15 px-3 text-sm"
              >
                {t.teamsFilterReset}
              </button>
            </div>
          </div>

          {postsQuery.isPending ? (
            <div className="h-32 animate-pulse rounded-card border border-fg/10 bg-surface" />
          ) : postsQuery.isError ? (
            <p role="alert" className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-accent">
              {postsQuery.error instanceof Error ? postsQuery.error.message : t.actionFailed}
            </p>
          ) : posts.length === 0 ? (
            <p className="rounded-card border border-fg/10 bg-surface p-4 text-sm text-muted">{t.teamsEmpty}</p>
          ) : (
            <>
              <p className="text-sm text-muted tabular-nums">
                {posts.length} {t.teamsMatchCount}
              </p>
              <div className="min-w-0 space-y-3">
                {posts.map((post) => (
                  <TeamPostCard
                    key={post.id}
                    post={post}
                    contestLabel={contestNames.get(post.contestSlug) ?? post.contestSlug}
                    linkContest
                    signedIn={signedIn}
                    onChanged={invalidate}
                  />
                ))}
              </div>
            </>
          )}
        </>
      ) : isPending ? (
        <div className="h-32 animate-pulse rounded-card border border-fg/10 bg-surface" />
      ) : !signedIn ? (
        <div className="rounded-card border border-fg/10 bg-surface p-5">
          <h2 className="text-lg font-semibold">{t.teamsSignInTitle}</h2>
          <p className="mt-2 text-sm text-muted">{t.teamsSignInBody}</p>
          <Link
            to="/login"
            search={langSearch(lang)}
            className="mt-4 inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg"
          >
            {t.signIn}
          </Link>
        </div>
      ) : (
        <MyTeamsDashboardPanel />
      )}
    </div>
  );
}
