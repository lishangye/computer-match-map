import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { whereBody } from "@/lib/admin/sql-where";
import { SLUG_RE } from "@/lib/slug";
import { todayISO } from "@/lib/contest";
import {
  applicantSeesOwnerContact,
  canApplyToTeamPost,
  canReplyToParent,
  commentRateBucket,
  COMMUNITY_APPLY_QUOTA,
  COMMUNITY_COMMENT_QUOTA,
  COMMUNITY_REPORT_QUOTA,
  COMMUNITY_TEAM_QUOTA,
  CommunityError,
  isApplicationStatus,
  isCommentTag,
  isContactChannel,
  isReportTargetType,
  isTeamGoal,
  isTeamMode,
  isTeamPostStatus,
  isTeamRole,
  ownerSeesApplicantContact,
  parseCommentInput,
  parseCommunityIdInput,
  parseReportInput,
  parseTeamApplicationInput,
  parseTeamPostInput,
  parseTeamPostStatusInput,
  publicAuthorLabel,
  reportRateBucket,
  rolesFromDb,
  teamApplyRateBucket,
  teamModeForFormat,
  teamPostRateBucket,
  toPublicComment,
  toPublicTeamPost,
  type CommentTag,
  type CommunityCommentRow,
  type CommunityViewer,
  type ContactChannel,
  type PublicComment,
  type PublicTeamPost,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
  type TeamApplicationStatus,
  type TeamGoal,
  type TeamMode,
  type TeamPostRow,
  type TeamPostStatus,
  type TeamRole,
} from "@/lib/community";

/**
 * Server functions for comments and the team-up board.
 *
 * Public reads project rows through the pure helpers in `community.ts`, which
 * strip user ids/emails and keep team contact fields private unless the viewer
 * owns the post or has an accepted application. Authenticated writes resolve
 * identity only from the verified session (`authMiddleware`); admin actions
 * re-check `profiles.role === 'admin'` inside the handler.
 */

async function sessionUserId(): Promise<string | null> {
  try {
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const user = await getSessionUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

async function enforceQuota(
  bucket: string,
  quota: { limit: number; windowSec: number },
): Promise<void> {
  const { consumeDbQuota } = await import("@/lib/agent/rate-limit.server");
  const result = await consumeDbQuota(bucket, quota);
  if (!result.allowed) {
    throw new Error("操作太频繁，请稍后再试 / Too many actions, please try again later");
  }
}

async function requirePublicContest(slug: string): Promise<void> {
  const { getPublicBySlug } = await import("@/lib/contests-store.server");
  const contest = await getPublicBySlug(slug);
  if (!contest) throw new Error("赛事不存在或已结束 / Contest not found or ended");
}

async function assertAdmin(userId: string): Promise<void> {
  const { ensureBootstrapAdmin } = await import("@/lib/auth/bootstrap-admin.server");
  const sql = await getSql();
  await ensureBootstrapAdmin();
  await sql`
    insert into profiles (user_id, role) values (${userId}, 'user')
    on conflict (user_id) do nothing
  `;
  const rows = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  if (rows[0]?.role !== "admin") throw new Error("Forbidden");
}

async function writeAdminAudit(input: {
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: Record<string, unknown>;
}): Promise<void> {
  const { writeAudit } = await import("@/lib/audit.server");
  await writeAudit(input);
}

// ------------------------------------------------------------- public reads

export const listContestComments = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const slug = typeof raw.contestSlug === "string" ? raw.contestSlug.trim() : "";
    if (!SLUG_RE.test(slug)) throw new CommunityError("contestSlug", "Invalid contest");
    return { contestSlug: slug };
  })
  .handler(async ({ data }): Promise<{ comments: PublicComment[] }> => {
    // Comments inherit the contest's public visibility: hidden and ended
    // contests are not reachable on the detail page, so their comments must
    // not be readable through this endpoint either.
    const { getPublicBySlug } = await import("@/lib/contests-store.server");
    const contest = await getPublicBySlug(data.contestSlug, todayISO());
    if (!contest) return { comments: [] };

    const sql = await getSql();
    const userId = await sessionUserId();
    const rows = await sql.query<CommunityCommentRow>(
      `select c.id, c.contest_slug, c.user_id, c.parent_id, c.tag, c.body,
              c.helpful_count, c.hidden, c.pinned,
              c.created_at::text as created_at, c.updated_at::text as updated_at,
              coalesce(nullif(btrim(u.name), ''), 'Member') as author_label
         from contest_comments c
         left join "user" u on u.id = c.user_id
        where c.contest_slug = $1 and c.hidden = false
        order by c.created_at asc, c.id asc`,
      [data.contestSlug],
    );

    let helpfulCommentIds: number[] = [];
    if (userId) {
      const votes = await sql.query<{ comment_id: number }>(
        `select v.comment_id
           from comment_helpful_votes v
           join contest_comments c on c.id = v.comment_id
          where v.user_id = $1 and c.contest_slug = $2`,
        [userId, data.contestSlug],
      );
      helpfulCommentIds = votes.map((row) => Number(row.comment_id));
    }

    const viewer: CommunityViewer = { userId, helpfulCommentIds };
    const projected = rows.map((row) => toPublicComment(row, viewer));
    const roots = projected.filter((comment) => comment.parentId === null);
    const rootIds = new Set(roots.map((comment) => comment.id));
    const repliesByParent = new Map<number, PublicComment[]>();
    for (const comment of projected) {
      if (comment.parentId === null || !rootIds.has(comment.parentId)) continue;
      const list = repliesByParent.get(comment.parentId) ?? [];
      list.push(comment);
      repliesByParent.set(comment.parentId, list);
    }
    roots.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
    });
    const ordered: PublicComment[] = [];
    for (const root of roots) {
      ordered.push(root);
      const replies = (repliesByParent.get(root.id) ?? []).sort(
        (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id,
      );
      ordered.push(...replies);
    }
    return { comments: ordered };
  });

export type TeamPostFilter = {
  contestSlug?: string;
  role?: TeamRole;
  goal?: TeamGoal;
  timezone?: string;
  mode?: TeamMode;
  status?: TeamPostStatus;
};

export const listTeamPosts = createServerFn({ method: "GET" })
  .validator((input: unknown): TeamPostFilter => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const out: TeamPostFilter = {};
    if (typeof raw.contestSlug === "string" && raw.contestSlug.trim()) {
      if (!SLUG_RE.test(raw.contestSlug.trim())) throw new CommunityError("contestSlug", "Invalid contest");
      out.contestSlug = raw.contestSlug.trim();
    }
    if (isTeamRole(raw.role)) out.role = raw.role;
    if (isTeamGoal(raw.goal)) out.goal = raw.goal;
    if (typeof raw.timezone === "string" && raw.timezone.trim()) {
      out.timezone = raw.timezone.trim().slice(0, 64);
    }
    if (isTeamMode(raw.mode)) out.mode = raw.mode;
    if (isTeamPostStatus(raw.status)) out.status = raw.status;
    return out;
  })
  .handler(async ({ data }): Promise<{ posts: PublicTeamPost[] }> => {
    const sql = await getSql();
    const userId = await sessionUserId();
    const where = whereBody([
      { text: "t.hidden = false", params: [] },
      data.contestSlug ? { text: "t.contest_slug = $1", params: [data.contestSlug] } : null,
      data.role ? { text: "t.roles_needed @> $1::jsonb", params: [JSON.stringify([data.role])] } : null,
      data.goal ? { text: "t.goal = $1", params: [data.goal] } : null,
      data.timezone ? { text: "position(lower($1) in lower(t.timezone)) > 0", params: [data.timezone] } : null,
      data.mode ? { text: "t.mode = $1", params: [data.mode] } : null,
      data.status ? { text: "t.status = $1", params: [data.status] } : null,
    ]);
    const rows = await sql.query<TeamPostRow>(
      `select t.id, t.contest_slug, t.owner_user_id, t.mode, t.title, t.roles_needed,
              t.spots_total, t.spots_left, t.goal, t.timezone, t.commitment, t.intro,
              t.contact_channel, t.contact_value, t.status, t.hidden,
              t.created_at::text as created_at, t.updated_at::text as updated_at,
              coalesce(nullif(btrim(u.name), ''), 'Member') as owner_label
         from team_posts t
         left join "user" u on u.id = t.owner_user_id${where.text}
        order by case t.status when 'open' then 0 when 'full' then 1 else 2 end,
                 t.created_at desc, t.id desc`,
      where.params,
    );

    // Only public contests (not hidden/ended) are visible on the public board.
    const { listPublic } = await import("@/lib/contests-store.server");
    const publicSlugs = new Set((await listPublic({ today: todayISO() })).map((contest) => contest.slug));
    const visibleRows = rows.filter((row) => publicSlugs.has(row.contest_slug));

    let statusMap = new Map<number, TeamApplicationStatus>();
    if (userId) {
      const applications = await sql<{ post_id: number; status: string }>`
        select post_id, status from team_applications where applicant_user_id = ${userId}
      `;
      statusMap = new Map(
        applications.map((row) => [
          Number(row.post_id),
          isApplicationStatus(row.status) ? row.status : "pending",
        ]),
      );
    }
    const acceptedPostIds = [...statusMap.entries()]
      .filter(([, status]) => status === "accepted")
      .map(([postId]) => postId);
    const viewer: CommunityViewer = {
      userId,
      acceptedPostIds,
      applicationStatusByPostId: statusMap,
    };
    return { posts: visibleRows.map((row) => toPublicTeamPost(row, viewer)) };
  });

// ------------------------------------------------------------- comments

export const createComment = createServerFn({ method: "POST" })
  .validator(parseCommentInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ id: number }> => {
    await enforceQuota(commentRateBucket(context.userId), COMMUNITY_COMMENT_QUOTA);
    await requirePublicContest(data.contestSlug);
    const sql = await getSql();

    if (data.parentId !== null) {
      const parentRows = await sql<{
        id: number;
        contest_slug: string;
        parent_id: number | null;
        hidden: boolean;
      }>`
        select id, contest_slug, parent_id, hidden
          from contest_comments
         where id = ${data.parentId}
         limit 1
      `;
      const parent = parentRows[0];
      if (!parent || parent.contest_slug !== data.contestSlug) {
        throw new Error("Parent comment not found / 回复的评论不存在");
      }
      if (
        !canReplyToParent({
          id: Number(parent.id),
          parentId: parent.parent_id == null ? null : Number(parent.parent_id),
          hidden: Boolean(parent.hidden),
        })
      ) {
        throw new Error("Replies can only be one level deep / 仅支持一层回复");
      }
    }

    const inserted = await sql<{ id: number }>`
      insert into contest_comments (contest_slug, user_id, parent_id, tag, body)
      values (
        ${data.contestSlug},
        ${context.userId},
        ${data.parentId},
        ${data.tag},
        ${data.body}
      )
      returning id
    `;
    return { id: Number(inserted[0]?.id ?? 0) };
  });

export const deleteMyComment = createServerFn({ method: "POST" })
  .validator(parseCommunityIdInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    const sql = await getSql();
    const rows = await sql<{ id: number; user_id: string }>`
      select id, user_id from contest_comments where id = ${data.id} limit 1
    `;
    const row = rows[0];
    if (!row) throw new Error("Comment not found / 评论不存在");
    if (row.user_id !== context.userId) throw new Error("Forbidden");
    await sql`delete from contest_comments where id = ${data.id}`;
    return { ok: true };
  });

export const toggleCommentHelpful = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const commentId = Number(raw.commentId);
    if (!Number.isInteger(commentId) || commentId < 1) throw new CommunityError("commentId", "Invalid comment");
    return { commentId };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ helpful: boolean; helpfulCount: number }> => {
    const sql = await getSql();
    const rows = await sql<{ id: number; contest_slug: string; hidden: boolean }>`
      select id, contest_slug, hidden from contest_comments where id = ${data.commentId} limit 1
    `;
    const row = rows[0];
    if (!row || row.hidden) throw new Error("Comment not found / 评论不存在");
    await requirePublicContest(row.contest_slug);

    const removed = await sql<{ comment_id: number }>`
      delete from comment_helpful_votes
       where comment_id = ${data.commentId} and user_id = ${context.userId}
       returning comment_id
    `;
    if (removed.length > 0) {
      const updated = await sql<{ helpful_count: number }>`
        update contest_comments
           set helpful_count = greatest(0, helpful_count - 1)
         where id = ${data.commentId}
         returning helpful_count
      `;
      return { helpful: false, helpfulCount: Number(updated[0]?.helpful_count ?? 0) };
    }
    const added = await sql<{ comment_id: number }>`
      insert into comment_helpful_votes (comment_id, user_id)
      values (${data.commentId}, ${context.userId})
      on conflict (comment_id, user_id) do nothing
      returning comment_id
    `;
    if (added.length > 0) {
      const updated = await sql<{ helpful_count: number }>`
        update contest_comments
           set helpful_count = helpful_count + 1
         where id = ${data.commentId}
         returning helpful_count
      `;
      return { helpful: true, helpfulCount: Number(updated[0]?.helpful_count ?? 0) };
    }
    const current = await sql<{ helpful_count: number }>`
      select helpful_count from contest_comments where id = ${data.commentId}
    `;
    return { helpful: true, helpfulCount: Number(current[0]?.helpful_count ?? 0) };
  });

// ------------------------------------------------------------- team posts

export const createTeamPost = createServerFn({ method: "POST" })
  .validator(parseTeamPostInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ id: number; mode: TeamMode }> => {
    await enforceQuota(teamPostRateBucket(context.userId), COMMUNITY_TEAM_QUOTA);
    await requirePublicContest(data.contestSlug);
    const { getPublicBySlug } = await import("@/lib/contests-store.server");
    const contest = await getPublicBySlug(data.contestSlug);
    if (!contest) throw new Error("赛事不存在或已结束 / Contest not found or ended");
    // Server derives the mode from the contest format so an individual contest
    // cannot be posted as a team and vice versa.
    const mode = teamModeForFormat(contest.format.team);
    const sql = await getSql();
    const rows = await sql<{ id: number }>`
      insert into team_posts (
        contest_slug, owner_user_id, mode, title, roles_needed,
        spots_total, spots_left, goal, timezone, commitment, intro,
        contact_channel, contact_value, status
      ) values (
        ${data.contestSlug}, ${context.userId}, ${mode}, ${data.title},
        ${JSON.stringify(data.rolesNeeded)}::jsonb,
        ${data.spotsTotal}, ${data.spotsLeft}, ${data.goal}, ${data.timezone},
        ${data.commitment}, ${data.intro}, ${data.contactChannel},
        ${data.contactValue}, ${"open"}
      )
      returning id
    `;
    return { id: Number(rows[0]?.id ?? 0), mode };
  });

export const updateMyTeamPostStatus = createServerFn({ method: "POST" })
  .validator(parseTeamPostStatusInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; status: TeamPostStatus }> => {
    const sql = await getSql();
    const rows = await sql<{ owner_user_id: string; spots_left: number }>`
      select owner_user_id, spots_left from team_posts where id = ${data.id} limit 1
    `;
    const row = rows[0];
    if (!row) throw new Error("Post not found / 招募不存在");
    if (row.owner_user_id !== context.userId) throw new Error("Forbidden");
    if (data.status === "open" && Number(row.spots_left) <= 0) {
      throw new Error("No spots left / 名额已满");
    }
    await sql`
      update team_posts
         set status = ${data.status}, updated_at = now()
       where id = ${data.id}
    `;
    return { ok: true, status: data.status };
  });

export const deleteMyTeamPost = createServerFn({ method: "POST" })
  .validator(parseCommunityIdInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    const sql = await getSql();
    const rows = await sql<{ owner_user_id: string }>`
      select owner_user_id from team_posts where id = ${data.id} limit 1
    `;
    const row = rows[0];
    if (!row) throw new Error("Post not found / 招募不存在");
    if (row.owner_user_id !== context.userId) throw new Error("Forbidden");
    await sql`delete from team_posts where id = ${data.id}`;
    return { ok: true };
  });

// ------------------------------------------------------------- applications

export const applyToTeamPost = createServerFn({ method: "POST" })
  .validator(parseTeamApplicationInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ id: number; status: "pending" }> => {
    await enforceQuota(teamApplyRateBucket(context.userId), COMMUNITY_APPLY_QUOTA);
    const sql = await getSql();
    const posts = await sql<{
      id: number;
      contest_slug: string;
      owner_user_id: string;
      status: string;
      spots_left: number;
      hidden: boolean;
    }>`
      select id, contest_slug, owner_user_id, status, spots_left, hidden
        from team_posts where id = ${data.postId} limit 1
    `;
    const post = posts[0];
    if (!post || post.hidden) throw new Error("Post not found / 招募不存在");
    if (post.owner_user_id === context.userId) {
      throw new Error("Cannot apply to your own post / 不能申请自己的招募");
    }
    if (!canApplyToTeamPost({ status: post.status, spotsLeft: Number(post.spots_left) })) {
      throw new Error("This post is not accepting applications / 该招募暂不接受申请");
    }
    await requirePublicContest(post.contest_slug);

    const existing = await sql<{ id: number; status: string }>`
      select id, status from team_applications
       where post_id = ${data.postId} and applicant_user_id = ${context.userId}
       limit 1
    `;
    const current = existing[0];
    if (current && current.status !== "withdrawn") {
      throw new Error("Already applied / 已经申请过该招募");
    }
    if (current) {
      const updated = await sql<{ id: number }>`
        update team_applications
           set role = ${data.role}, intro = ${data.intro},
               contact_channel = ${data.contactChannel}, contact_value = ${data.contactValue},
               status = ${"pending"}, updated_at = now()
         where id = ${current.id}
         returning id
      `;
      return { id: Number(updated[0]?.id ?? current.id), status: "pending" };
    }
    const inserted = await sql<{ id: number }>`
      insert into team_applications (
        post_id, applicant_user_id, role, intro, contact_channel, contact_value, status
      ) values (
        ${data.postId}, ${context.userId}, ${data.role}, ${data.intro},
        ${data.contactChannel}, ${data.contactValue}, ${"pending"}
      )
      returning id
    `;
    return { id: Number(inserted[0]?.id ?? 0), status: "pending" };
  });

export const reviewTeamApplication = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const id = Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new CommunityError("id", "Invalid application");
    if (raw.decision !== "accept" && raw.decision !== "decline") {
      throw new CommunityError("decision", "Invalid decision");
    }
    return { id, decision: raw.decision as "accept" | "decline" };
  })
  .middleware([authMiddleware])
  .handler(
    async ({
      context,
      data,
    }): Promise<
      | { ok: true; status: "declined" }
      | { ok: true; status: "accepted"; spotsLeft: number; postStatus: TeamPostStatus }
    > => {
      const sql = await getSql();
      const rows = await sql<{
        id: number;
        post_id: number;
        app_status: string;
        owner_user_id: string;
      }>`
        select a.id, a.post_id, a.status as app_status, p.owner_user_id
          from team_applications a
          join team_posts p on p.id = a.post_id
         where a.id = ${data.id} limit 1
      `;
      const row = rows[0];
      if (!row) throw new Error("Application not found / 申请不存在");
      if (row.owner_user_id !== context.userId) throw new Error("Forbidden");
      if (row.app_status !== "pending") throw new Error("Application already handled / 申请已处理");

      if (data.decision === "decline") {
        const updated = await sql<{ id: number }>`
          update team_applications
             set status = ${"declined"}, updated_at = now()
           where id = ${data.id} and status = ${"pending"}
           returning id
        `;
        if (updated.length === 0) throw new Error("Application already handled / 申请已处理");
        return { ok: true, status: "declined" };
      }

      const result = await sql<{
        spots_left: number | null;
        post_status: string | null;
        accepted: boolean;
      }>`
        with updated_post as (
          update team_posts p
             set spots_left = p.spots_left - 1,
                 status = case when p.spots_left - 1 <= 0 then 'full' else p.status end,
                 updated_at = now()
           where p.id = ${row.post_id}
             and p.owner_user_id = ${context.userId}
             and p.spots_left > 0
             and p.status <> 'closed'
             and exists (
               select 1 from team_applications a
                where a.id = ${data.id} and a.post_id = p.id and a.status = 'pending'
             )
           returning p.spots_left, p.status
        ), accepted as (
          update team_applications a
             set status = 'accepted', updated_at = now()
           where a.id = ${data.id} and a.status = 'pending'
             and exists (select 1 from updated_post)
           returning a.id
        )
        select (select spots_left from updated_post) as spots_left,
               (select status from updated_post) as post_status,
               exists (select 1 from accepted) as accepted
      `;
      const outcome = result[0];
      if (!outcome?.accepted || outcome.spots_left == null) {
        throw new Error("No spots left or application already handled / 名额已满或申请已处理");
      }
      return {
        ok: true,
        status: "accepted",
        spotsLeft: Number(outcome.spots_left),
        postStatus: isTeamPostStatus(outcome.post_status) ? outcome.post_status : "open",
      };
    },
  );

export const withdrawMyApplication = createServerFn({ method: "POST" })
  .validator(parseCommunityIdInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    const sql = await getSql();
    const result = await sql<{ ok: boolean }>`
      with before as (
        select id, post_id, status from team_applications
         where id = ${data.id} and applicant_user_id = ${context.userId}
           and status in ('pending', 'accepted')
      ), withdrawn as (
        update team_applications a
           set status = 'withdrawn', updated_at = now()
         where a.id in (select id from before)
         returning a.id
      ), restored as (
        update team_posts p
           set spots_left = least(p.spots_total, p.spots_left + 1),
               status = case when p.status = 'full' then 'open' else p.status end,
               updated_at = now()
         where p.id in (select post_id from before where status = 'accepted')
         returning p.id
      )
      select exists (select 1 from withdrawn) as ok
    `;
    if (!result[0]?.ok) throw new Error("Application not found / 申请不存在");
    return { ok: true };
  });

export type MyTeamApplicant = {
  id: number;
  role: TeamRole;
  intro: string;
  status: TeamApplicationStatus;
  createdAt: string;
  updatedAt: string;
  applicantLabel: string;
  contactUnlocked: boolean;
  contactChannel?: ContactChannel;
  contactValue?: string;
};

export type MyTeamPost = {
  id: number;
  contestSlug: string;
  mode: TeamMode;
  title: string;
  rolesNeeded: TeamRole[];
  spotsTotal: number;
  spotsLeft: number;
  goal: TeamGoal;
  timezone: string;
  commitment: string;
  intro: string;
  status: TeamPostStatus;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
  contactChannel: ContactChannel;
  contactValue: string;
  applicants: MyTeamApplicant[];
};

export type MyTeamApplication = {
  id: number;
  postId: number;
  contestSlug: string;
  postTitle: string;
  postMode: TeamMode;
  postStatus: TeamPostStatus;
  postHidden: boolean;
  ownerLabel: string;
  role: TeamRole;
  intro: string;
  status: TeamApplicationStatus;
  createdAt: string;
  updatedAt: string;
  applicantContactChannel: ContactChannel;
  applicantContactValue: string;
  ownerContactUnlocked: boolean;
  ownerContactChannel?: ContactChannel;
  ownerContactValue?: string;
};

export type MyTeamsDashboard = {
  posts: MyTeamPost[];
  applications: MyTeamApplication[];
};

export const listMyTeamsDashboard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<MyTeamsDashboard> => {
    const sql = await getSql();
    const [postRows, applicantRows, applicationRows] = await Promise.all([
      sql.query<{
        id: number;
        contest_slug: string;
        mode: string;
        title: string;
        roles_needed: unknown;
        spots_total: number;
        spots_left: number;
        goal: string;
        timezone: string;
        commitment: string;
        intro: string;
        status: string;
        hidden: boolean;
        contact_channel: string;
        contact_value: string;
        created_at: string;
        updated_at: string;
      }>(
        `select id, contest_slug, mode, title, roles_needed, spots_total, spots_left,
                goal, timezone, commitment, intro, status, hidden,
                contact_channel, contact_value,
                created_at::text as created_at, updated_at::text as updated_at
           from team_posts
          where owner_user_id = $1
          order by created_at desc, id desc`,
        [context.userId],
      ),
      sql.query<{
        id: number;
        post_id: number;
        role: string;
        intro: string;
        status: string;
        contact_channel: string;
        contact_value: string;
        created_at: string;
        updated_at: string;
        applicant_label: string;
      }>(
        `select a.id, a.post_id, a.role, a.intro, a.status,
                a.contact_channel, a.contact_value,
                a.created_at::text as created_at, a.updated_at::text as updated_at,
                coalesce(nullif(btrim(u.name), ''), 'Member') as applicant_label
           from team_applications a
           join team_posts p on p.id = a.post_id
           left join "user" u on u.id = a.applicant_user_id
          where p.owner_user_id = $1
          order by a.created_at desc, a.id desc`,
        [context.userId],
      ),
      sql.query<{
        id: number;
        post_id: number;
        role: string;
        intro: string;
        status: string;
        applicant_contact_channel: string;
        applicant_contact_value: string;
        created_at: string;
        updated_at: string;
        contest_slug: string;
        post_title: string;
        post_mode: string;
        post_status: string;
        post_hidden: boolean;
        owner_contact_channel: string;
        owner_contact_value: string;
        owner_label: string;
      }>(
        `select a.id, a.post_id, a.role, a.intro, a.status,
                a.contact_channel as applicant_contact_channel,
                a.contact_value as applicant_contact_value,
                a.created_at::text as created_at, a.updated_at::text as updated_at,
                p.contest_slug, p.title as post_title, p.mode as post_mode,
                p.status as post_status, p.hidden as post_hidden,
                p.contact_channel as owner_contact_channel,
                p.contact_value as owner_contact_value,
                coalesce(nullif(btrim(u.name), ''), 'Member') as owner_label
           from team_applications a
           join team_posts p on p.id = a.post_id
           left join "user" u on u.id = p.owner_user_id
          where a.applicant_user_id = $1
          order by a.created_at desc, a.id desc`,
        [context.userId],
      ),
    ]);

    const applicantsByPost = new Map<number, MyTeamApplicant[]>();
    for (const row of applicantRows) {
      const status = isApplicationStatus(row.status) ? row.status : "pending";
      const unlocked = ownerSeesApplicantContact(status);
      const item: MyTeamApplicant = {
        id: Number(row.id),
        role: isTeamRole(row.role) ? row.role : "other",
        intro: row.intro,
        status,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        applicantLabel: publicAuthorLabel(row.applicant_label),
        contactUnlocked: unlocked,
      };
      if (unlocked) {
        item.contactChannel = isContactChannel(row.contact_channel) ? row.contact_channel : "other";
        item.contactValue = row.contact_value;
      }
      const postId = Number(row.post_id);
      const list = applicantsByPost.get(postId) ?? [];
      list.push(item);
      applicantsByPost.set(postId, list);
    }

    const posts: MyTeamPost[] = postRows.map((row) => ({
      id: Number(row.id),
      contestSlug: row.contest_slug,
      mode: isTeamMode(row.mode) ? row.mode : "team",
      title: row.title,
      rolesNeeded: rolesFromDb(row.roles_needed),
      spotsTotal: Number(row.spots_total),
      spotsLeft: Number(row.spots_left),
      goal: isTeamGoal(row.goal) ? row.goal : "learn",
      timezone: row.timezone,
      commitment: row.commitment,
      intro: row.intro,
      status: isTeamPostStatus(row.status) ? row.status : "open",
      hidden: Boolean(row.hidden),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      contactChannel: isContactChannel(row.contact_channel) ? row.contact_channel : "other",
      contactValue: row.contact_value,
      applicants: applicantsByPost.get(Number(row.id)) ?? [],
    }));

    const applications: MyTeamApplication[] = applicationRows.map((row) => {
      const status = isApplicationStatus(row.status) ? row.status : "pending";
      const unlocked = applicantSeesOwnerContact(status);
      const item: MyTeamApplication = {
        id: Number(row.id),
        postId: Number(row.post_id),
        contestSlug: row.contest_slug,
        postTitle: row.post_title,
        postMode: isTeamMode(row.post_mode) ? row.post_mode : "team",
        postStatus: isTeamPostStatus(row.post_status) ? row.post_status : "open",
        postHidden: Boolean(row.post_hidden),
        ownerLabel: publicAuthorLabel(row.owner_label),
        role: isTeamRole(row.role) ? row.role : "other",
        intro: row.intro,
        status,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        applicantContactChannel: isContactChannel(row.applicant_contact_channel)
          ? row.applicant_contact_channel
          : "other",
        applicantContactValue: row.applicant_contact_value,
        ownerContactUnlocked: unlocked,
      };
      if (unlocked) {
        item.ownerContactChannel = isContactChannel(row.owner_contact_channel)
          ? row.owner_contact_channel
          : "other";
        item.ownerContactValue = row.owner_contact_value;
      }
      return item;
    });

    return { posts, applications };
  });

// ------------------------------------------------------------- reports

export const reportCommunityItem = createServerFn({ method: "POST" })
  .validator(parseReportInput)
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ id: number }> => {
    await enforceQuota(reportRateBucket(context.userId), COMMUNITY_REPORT_QUOTA);
    const sql = await getSql();
    if (data.targetType === "comment") {
      const rows = await sql<{ id: number }>`
        select id from contest_comments where id = ${data.targetId} limit 1
      `;
      if (!rows[0]) throw new Error("Report target not found / 举报对象不存在");
    } else {
      const rows = await sql<{ id: number }>`
        select id from team_posts where id = ${data.targetId} limit 1
      `;
      if (!rows[0]) throw new Error("Report target not found / 举报对象不存在");
    }
    const inserted = await sql<{ id: number }>`
      insert into community_reports (target_type, target_id, reporter_user_id, reason, detail)
      values (${data.targetType}, ${data.targetId}, ${context.userId}, ${data.reason}, ${data.detail})
      returning id
    `;
    return { id: Number(inserted[0]?.id ?? 0) };
  });

// ------------------------------------------------------- admin moderation

export type AdminCommunityReport = {
  id: number;
  targetType: ReportTargetType;
  targetId: number;
  reason: ReportReason;
  detail: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  reporterLabel: string;
  targetSummary: string | null;
  targetHidden: boolean | null;
};

export type AdminCommunityComment = {
  id: number;
  contestSlug: string;
  authorLabel: string;
  tag: CommentTag | null;
  body: string;
  helpfulCount: number;
  hidden: boolean;
  pinned: boolean;
  createdAt: string;
};

export type AdminCommunityTeamPost = {
  id: number;
  contestSlug: string;
  ownerLabel: string;
  mode: TeamMode;
  title: string;
  rolesNeeded: TeamRole[];
  spotsTotal: number;
  spotsLeft: number;
  goal: TeamGoal;
  timezone: string;
  status: TeamPostStatus;
  hidden: boolean;
  createdAt: string;
};

export type AdminCommunityModeration = {
  reports: AdminCommunityReport[];
  comments: AdminCommunityComment[];
  teamPosts: AdminCommunityTeamPost[];
};

const REPORT_REASONS_ADMIN = ["spam", "harassment", "scam", "off_topic", "other"] as const;
const REPORT_STATUSES_ADMIN = ["open", "resolved", "dismissed"] as const;

export const adminListCommunityModeration = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminCommunityModeration> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [reportRows, commentRows, postRows] = await Promise.all([
      sql.query<{
        id: number;
        target_type: string;
        target_id: number;
        reason: string;
        detail: string;
        status: string;
        created_at: string;
        resolved_at: string | null;
        reporter_label: string;
        comment_id: number | string | null;
        comment_body: string | null;
        comment_hidden: boolean | null;
        post_id: number | string | null;
        post_title: string | null;
        post_hidden: boolean | null;
      }>(
        `select r.id, r.target_type, r.target_id, r.reason, r.detail, r.status,
                r.created_at::text as created_at, r.resolved_at::text as resolved_at,
                coalesce(nullif(btrim(u.name), ''), 'Member') as reporter_label,
                c.id as comment_id, c.body as comment_body, c.hidden as comment_hidden,
                p.id as post_id, p.title as post_title, p.hidden as post_hidden
           from community_reports r
           left join "user" u on u.id = r.reporter_user_id
           left join contest_comments c on r.target_type = 'comment' and c.id = r.target_id
           left join team_posts p on r.target_type = 'team_post' and p.id = r.target_id
          order by (r.status = 'open') desc, r.created_at desc, r.id desc
          limit 100`,
        [],
      ),
      sql.query<{
        id: number;
        contest_slug: string;
        author_label: string;
        tag: string | null;
        body: string;
        helpful_count: number;
        hidden: boolean;
        pinned: boolean;
        created_at: string;
      }>(
        `select c.id, c.contest_slug, c.tag, c.body, c.helpful_count,
                c.hidden, c.pinned, c.created_at::text as created_at,
                coalesce(nullif(btrim(u.name), ''), 'Member') as author_label
           from contest_comments c
           left join "user" u on u.id = c.user_id
          order by c.pinned desc, c.created_at desc, c.id desc
          limit 100`,
        [],
      ),
      sql.query<{
        id: number;
        contest_slug: string;
        owner_label: string;
        mode: string;
        title: string;
        roles_needed: unknown;
        spots_total: number;
        spots_left: number;
        goal: string;
        timezone: string;
        status: string;
        hidden: boolean;
        created_at: string;
      }>(
        `select t.id, t.contest_slug, t.mode, t.title, t.roles_needed,
                t.spots_total, t.spots_left, t.goal, t.timezone, t.status,
                t.hidden, t.created_at::text as created_at,
                coalesce(nullif(btrim(u.name), ''), 'Member') as owner_label
           from team_posts t
           left join "user" u on u.id = t.owner_user_id
          order by t.created_at desc, t.id desc
          limit 100`,
        [],
      ),
    ]);

    const comments: AdminCommunityComment[] = commentRows.map((row) => ({
      id: Number(row.id),
      contestSlug: row.contest_slug,
      authorLabel: publicAuthorLabel(row.author_label),
      tag: isCommentTag(row.tag) ? row.tag : null,
      body: row.body,
      helpfulCount: Number(row.helpful_count),
      hidden: Boolean(row.hidden),
      pinned: Boolean(row.pinned),
      createdAt: String(row.created_at),
    }));
    const teamPosts: AdminCommunityTeamPost[] = postRows.map((row) => ({
      id: Number(row.id),
      contestSlug: row.contest_slug,
      ownerLabel: publicAuthorLabel(row.owner_label),
      mode: isTeamMode(row.mode) ? row.mode : "team",
      title: row.title,
      rolesNeeded: rolesFromDb(row.roles_needed),
      spotsTotal: Number(row.spots_total),
      spotsLeft: Number(row.spots_left),
      goal: isTeamGoal(row.goal) ? row.goal : "learn",
      timezone: row.timezone,
      status: isTeamPostStatus(row.status) ? row.status : "open",
      hidden: Boolean(row.hidden),
      createdAt: String(row.created_at),
    }));

    const reports: AdminCommunityReport[] = reportRows.map((row) => {
      const targetType = isReportTargetType(row.target_type) ? row.target_type : "comment";
      const targetId = Number(row.target_id);
      const commentTarget = targetType === "comment" && row.comment_id != null;
      const postTarget = targetType === "team_post" && row.post_id != null;
      return {
        id: Number(row.id),
        targetType,
        targetId,
        reason: (REPORT_REASONS_ADMIN as readonly string[]).includes(row.reason)
          ? (row.reason as ReportReason)
          : "other",
        detail: row.detail,
        status: (REPORT_STATUSES_ADMIN as readonly string[]).includes(row.status)
          ? (row.status as ReportStatus)
          : "open",
        createdAt: String(row.created_at),
        resolvedAt: row.resolved_at,
        reporterLabel: publicAuthorLabel(row.reporter_label),
        targetSummary: commentTarget
          ? (row.comment_body?.slice(0, 140) ?? null)
          : postTarget
            ? row.post_title
            : null,
        targetHidden: commentTarget
          ? Boolean(row.comment_hidden)
          : postTarget
            ? Boolean(row.post_hidden)
            : null,
      };
    });

    return { reports, comments, teamPosts };
  });

export const adminSetCommentFlags = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const id = Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new CommunityError("id", "Invalid comment");
    const hidden = typeof raw.hidden === "boolean" ? raw.hidden : undefined;
    const pinned = typeof raw.pinned === "boolean" ? raw.pinned : undefined;
    if (hidden === undefined && pinned === undefined) {
      throw new CommunityError("flags", "Nothing to update");
    }
    return { id, hidden, pinned };
  })
  .middleware([authMiddleware])
  .handler(
    async ({
      context,
      data,
    }): Promise<{ ok: true; hidden: boolean; pinned: boolean }> => {
      await assertAdmin(context.userId);
      const sql = await getSql();
      const rows = await sql<{ hidden: boolean; pinned: boolean }>`
        select hidden, pinned from contest_comments where id = ${data.id} limit 1
      `;
      const current = rows[0];
      if (!current) throw new Error("Comment not found / 评论不存在");
      const hidden = data.hidden ?? Boolean(current.hidden);
      const pinned = data.pinned ?? Boolean(current.pinned);
      await sql`
        update contest_comments
           set hidden = ${hidden}, pinned = ${pinned}, updated_at = now()
         where id = ${data.id}
      `;
      await writeAdminAudit({
        actorId: context.userId,
        action: "admin.community_comment_flags",
        targetType: "contest_comment",
        targetId: String(data.id),
        detail: {
          before: { hidden: Boolean(current.hidden), pinned: Boolean(current.pinned) },
          after: { hidden, pinned },
        },
      });
      return { ok: true, hidden, pinned };
    },
  );

export const adminSetTeamPostHidden = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const id = Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new CommunityError("id", "Invalid post");
    if (typeof raw.hidden !== "boolean") throw new CommunityError("hidden", "Invalid hidden flag");
    return { id, hidden: raw.hidden };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; hidden: boolean }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{ hidden: boolean }>`
      select hidden from team_posts where id = ${data.id} limit 1
    `;
    if (!rows[0]) throw new Error("Post not found / 招募不存在");
    await sql`
      update team_posts set hidden = ${data.hidden}, updated_at = now() where id = ${data.id}
    `;
    await writeAdminAudit({
      actorId: context.userId,
      action: "admin.community_team_post_hidden",
      targetType: "team_post",
      targetId: String(data.id),
      detail: { before: { hidden: Boolean(rows[0].hidden) }, after: { hidden: data.hidden } },
    });
    return { ok: true, hidden: data.hidden };
  });

export const adminResolveReport = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const id = Number(raw.id);
    if (!Number.isInteger(id) || id < 1) throw new CommunityError("id", "Invalid report");
    if (raw.status !== "resolved" && raw.status !== "dismissed") {
      throw new CommunityError("status", "Invalid report status");
    }
    return { id, status: raw.status as "resolved" | "dismissed" };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; status: "resolved" | "dismissed" }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{ status: string }>`
      select status from community_reports where id = ${data.id} limit 1
    `;
    if (!rows[0]) throw new Error("Report not found / 举报不存在");
    await sql`
      update community_reports
         set status = ${data.status}, resolved_at = now(), resolved_by = ${context.userId}
       where id = ${data.id}
    `;
    await writeAdminAudit({
      actorId: context.userId,
      action: "admin.community_report_resolve",
      targetType: "community_report",
      targetId: String(data.id),
      detail: { before: { status: rows[0].status }, after: { status: data.status } },
    });
    return { ok: true, status: data.status };
  });
