import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, it } from "node:test";
import type { AdminCommunityModeration } from "./community.functions.ts";

/**
 * Integration coverage for the admin moderation report target context.
 *
 * The report queue used to resolve targets from the 100 newest comments and
 * team posts only, so older (still existing) targets rendered with no summary
 * and no hidden state. This exercises the real handler SQL against an isolated
 * in-memory PGLite database with more than 100 rows in both target tables.
 *
 * Bare Node cannot evaluate TanStack's server-fn wrapper, so the resolve hook
 * replaces only that wrapper with a pass-through builder; the handler body,
 * admin role check, SQL, and row mapping run unchanged.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DB_SHIM = new URL(`file://${resolve(ROOT, "tests/helpers/db-shim.mjs")}`).href;
const SERVER_FN_STUB = `
export const createServerFn = () => {
  const builder = {
    validator: () => builder,
    middleware: () => builder,
    handler: (fn) => fn,
  };
  return builder;
};
export const createMiddleware = () => ({ server: (fn) => fn });
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@tanstack/react-start") {
      return {
        url: new URL(`data:text/javascript,${encodeURIComponent(SERVER_FN_STUB)}`).href,
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/db") {
      return { url: DB_SHIM, shortCircuit: true };
    }
    if (
      (specifier === "../db" || specifier === "./db") &&
      context.parentURL?.startsWith(`file://${resolve(ROOT, "src/lib")}/`)
    ) {
      return { url: DB_SHIM, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const base = resolve(ROOT, "src", specifier.slice(2));
      for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
        if (existsSync(candidate)) {
          return { url: new URL(`file://${candidate}`).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Handler = (input: { context: { userId: string }; data?: unknown }) => Promise<AdminCommunityModeration>;

const ADMIN_USER = "cmm-reports-admin";
const MEMBER_USER = "cmm-reports-member";
const REPORTER_USER = "cmm-reports-reporter";
const AUTHOR_USER = "cmm-reports-author";

const OLD_VISIBLE_COMMENT_BODY = `old-visible-comment ${"x".repeat(180)}`;
const OLD_HIDDEN_COMMENT_BODY = "old-hidden-comment";
const OLD_VISIBLE_POST_TITLE = "Old visible team post";
const OLD_HIDDEN_POST_TITLE = "Old hidden team post";
const SECRET_CONTACT = "synthetic-contact-must-not-leak";

let sql: Sql;
let adminList: Handler;
let oldVisibleCommentId: number;
let oldHiddenCommentId: number;
let oldVisiblePostId: number;
let oldHiddenPostId: number;

before(async () => {
  const mod = await import("./community.functions.ts");
  adminList = mod.adminListCommunityModeration as unknown as Handler;
  const { getSql } = await import("@/lib/db");
  sql = await getSql();

  await sql`
    insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    values
      (${ADMIN_USER}, 'Admin', 'cmm-reports-admin@example.invalid', true, now(), now()),
      (${MEMBER_USER}, 'Member', 'cmm-reports-member@example.invalid', true, now(), now()),
      (${REPORTER_USER}, 'Reporter', 'cmm-reports-reporter@example.invalid', true, now(), now()),
      (${AUTHOR_USER}, 'Author', 'cmm-reports-author@example.invalid', true, now(), now())
  `;
  await sql`
    insert into profiles (user_id, role)
    values (${ADMIN_USER}, 'admin'), (${MEMBER_USER}, 'user'), (${REPORTER_USER}, 'user')
  `;

  const [visibleComment] = await sql<{ id: number }>`
    insert into contest_comments (
      contest_slug, user_id, tag, body, helpful_count, hidden, pinned, created_at, updated_at
    )
    values (
      'lanqiao', ${AUTHOR_USER}, 'question', ${OLD_VISIBLE_COMMENT_BODY}, 0, false, false,
      ${"2026-01-01T00:00:01Z"}::timestamptz, ${"2026-01-01T00:00:01Z"}::timestamptz
    )
    returning id
  `;
  const [hiddenComment] = await sql<{ id: number }>`
    insert into contest_comments (
      contest_slug, user_id, tag, body, helpful_count, hidden, pinned, created_at, updated_at
    )
    values (
      'lanqiao', ${AUTHOR_USER}, 'question', ${OLD_HIDDEN_COMMENT_BODY}, 0, true, false,
      ${"2026-01-01T00:00:02Z"}::timestamptz, ${"2026-01-01T00:00:02Z"}::timestamptz
    )
    returning id
  `;
  oldVisibleCommentId = Number(visibleComment!.id);
  oldHiddenCommentId = Number(hiddenComment!.id);
  await sql`
    insert into contest_comments (
      contest_slug, user_id, tag, body, helpful_count, hidden, pinned, created_at, updated_at
    )
    select
      'lanqiao', ${AUTHOR_USER}, 'question', 'bulk-comment-' || g, 0, false, false,
      ${"2026-02-01T00:00:00Z"}::timestamptz + g * interval '1 second',
      ${"2026-02-01T00:00:00Z"}::timestamptz + g * interval '1 second'
    from generate_series(1, 103) as g
  `;

  const [visiblePost] = await sql<{ id: number }>`
    insert into team_posts (
      contest_slug, owner_user_id, mode, title, roles_needed, spots_total, spots_left,
      goal, timezone, commitment, intro, contact_channel, contact_value, status, hidden,
      created_at, updated_at
    )
    values (
      'icpc-asia-east', ${AUTHOR_USER}, 'team', ${OLD_VISIBLE_POST_TITLE}, '["algorithm"]'::jsonb,
      2, 2, 'award', 'Asia/Shanghai', '', '', 'discord', ${SECRET_CONTACT}, 'open', false,
      ${"2026-01-01T00:00:01Z"}::timestamptz, ${"2026-01-01T00:00:01Z"}::timestamptz
    )
    returning id
  `;
  const [hiddenPost] = await sql<{ id: number }>`
    insert into team_posts (
      contest_slug, owner_user_id, mode, title, roles_needed, spots_total, spots_left,
      goal, timezone, commitment, intro, contact_channel, contact_value, status, hidden,
      created_at, updated_at
    )
    values (
      'icpc-asia-east', ${AUTHOR_USER}, 'team', ${OLD_HIDDEN_POST_TITLE}, '["algorithm"]'::jsonb,
      2, 2, 'award', 'Asia/Shanghai', '', '', 'discord', ${SECRET_CONTACT}, 'open', true,
      ${"2026-01-01T00:00:02Z"}::timestamptz, ${"2026-01-01T00:00:02Z"}::timestamptz
    )
    returning id
  `;
  oldVisiblePostId = Number(visiblePost!.id);
  oldHiddenPostId = Number(hiddenPost!.id);
  await sql`
    insert into team_posts (
      contest_slug, owner_user_id, mode, title, roles_needed, spots_total, spots_left,
      goal, timezone, commitment, intro, contact_channel, contact_value, status, hidden,
      created_at, updated_at
    )
    select
      'icpc-asia-east', ${AUTHOR_USER}, 'team', 'bulk-post-' || g, '["algorithm"]'::jsonb,
      2, 2, 'award', 'Asia/Shanghai', '', '', 'discord', ${SECRET_CONTACT}, 'open', false,
      ${"2026-02-01T00:00:00Z"}::timestamptz + g * interval '1 second',
      ${"2026-02-01T00:00:00Z"}::timestamptz + g * interval '1 second'
    from generate_series(1, 103) as g
  `;

  await sql`
    insert into community_reports (
      target_type, target_id, reporter_user_id, reason, detail, status, created_at, resolved_at
    )
    select
      'comment', 900000 + g, ${REPORTER_USER}, 'spam', 'filler-report-' || g, 'resolved',
      ${"2027-01-01T00:00:00Z"}::timestamptz + g * interval '1 second',
      ${"2027-01-02T00:00:00Z"}::timestamptz
    from generate_series(1, 101) as g
  `;

  const targetReports: Array<[string, number, string, string]> = [
    ["old-visible-comment", oldVisibleCommentId, "comment", "2026-06-01T00:00:01Z"],
    ["old-hidden-comment", oldHiddenCommentId, "comment", "2026-06-01T00:00:02Z"],
    ["old-visible-post", oldVisiblePostId, "team_post", "2026-06-01T00:00:03Z"],
    ["old-hidden-post", oldHiddenPostId, "team_post", "2026-06-01T00:00:04Z"],
    ["deleted-comment", 999_999_991, "comment", "2026-06-01T00:00:05Z"],
    ["deleted-post", 999_999_992, "team_post", "2026-06-01T00:00:06Z"],
  ];
  for (const [detail, targetId, targetType, createdAt] of targetReports) {
    await sql`
      insert into community_reports (
        target_type, target_id, reporter_user_id, reason, detail, status, created_at
      )
      values (
        ${targetType}, ${targetId}, ${REPORTER_USER}, 'spam', ${detail}, 'open',
        ${createdAt}::timestamptz
      )
    `;
  }
});

describe("adminListCommunityModeration report target context", () => {
  it("rejects non-admin callers before returning moderation data", async () => {
    await assert.rejects(() => adminList({ context: { userId: MEMBER_USER } }), /Forbidden/);
  });

  it("resolves older visible and hidden report targets beyond the latest 100 rows", async () => {
    const result = await adminList({ context: { userId: ADMIN_USER } });

    assert.equal(result.reports.length, 100, "report list stays capped at 100");
    assert.equal(result.comments.length, 100, "comment list stays capped at 100");
    assert.equal(result.teamPosts.length, 100, "team post list stays capped at 100");
    assert.equal(result.comments.some((row) => row.id === oldVisibleCommentId), false);
    assert.equal(result.teamPosts.some((row) => row.id === oldVisiblePostId), false);

    const expectedOpenOrder = [
      "deleted-post",
      "deleted-comment",
      "old-hidden-post",
      "old-visible-post",
      "old-hidden-comment",
      "old-visible-comment",
    ];
    assert.deepEqual(
      result.reports.slice(0, expectedOpenOrder.length).map((row) => row.detail),
      expectedOpenOrder,
      "open-first ordering is preserved",
    );
    for (const row of result.reports.slice(expectedOpenOrder.length)) {
      assert.equal(row.status, "resolved");
    }

    const byDetail = new Map(result.reports.map((row) => [row.detail, row]));

    const visibleComment = byDetail.get("old-visible-comment");
    assert.equal(visibleComment?.targetSummary, OLD_VISIBLE_COMMENT_BODY.slice(0, 140));
    assert.equal(visibleComment?.targetSummary?.length, 140);
    assert.equal(visibleComment?.targetHidden, false);

    const hiddenComment = byDetail.get("old-hidden-comment");
    assert.equal(hiddenComment?.targetSummary, OLD_HIDDEN_COMMENT_BODY);
    assert.equal(hiddenComment?.targetHidden, true);

    const visiblePost = byDetail.get("old-visible-post");
    assert.equal(visiblePost?.targetSummary, OLD_VISIBLE_POST_TITLE);
    assert.equal(visiblePost?.targetHidden, false);

    const hiddenPost = byDetail.get("old-hidden-post");
    assert.equal(hiddenPost?.targetSummary, OLD_HIDDEN_POST_TITLE);
    assert.equal(hiddenPost?.targetHidden, true);

    for (const detail of ["deleted-comment", "deleted-post"]) {
      const deleted = byDetail.get(detail);
      assert.ok(deleted, `${detail} report should be listed`);
      assert.equal(deleted.targetSummary, null);
      assert.equal(deleted.targetHidden, null);
    }

    assert.equal(JSON.stringify(result).includes(SECRET_CONTACT), false);
  });
});
