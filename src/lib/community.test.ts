import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptApplicationTransition,
  applicantSeesOwnerContact,
  canApplyToTeamPost,
  canReplyToParent,
  commentRateBucket,
  CommunityError,
  ownerSeesApplicantContact,
  parseCommentInput,
  parseReportInput,
  parseTeamApplicationInput,
  parseTeamPostInput,
  parseTeamPostStatusInput,
  reportRateBucket,
  teamApplyRateBucket,
  teamModeForFormat,
  teamPostRateBucket,
  toPublicComment,
  toPublicTeamPost,
  type CommunityCommentRow,
  type TeamPostRow,
} from "./community.ts";

function postRow(overrides: Partial<TeamPostRow> = {}): TeamPostRow {
  return {
    id: 7,
    contest_slug: "icpc-asia-east",
    owner_user_id: "owner-user-id",
    owner_label: "Alice Owner",
    mode: "team",
    title: "Need one algorithm teammate",
    roles_needed: JSON.stringify(["algorithm", "backend"]),
    spots_total: 3,
    spots_left: 2,
    goal: "award",
    timezone: "Asia/Shanghai",
    commitment: "6 hours a week",
    intro: "ICPC prep",
    contact_channel: "wechat",
    contact_value: "secret-wx-owner-7788",
    status: "open",
    created_at: "2026-12-27T10:00:00Z",
    updated_at: "2026-12-27T10:00:00Z",
    ...overrides,
  };
}

function commentRow(overrides: Partial<CommunityCommentRow> = {}): CommunityCommentRow {
  return {
    id: 11,
    contest_slug: "lanqiao",
    user_id: "author-user-id",
    parent_id: null,
    tag: "question",
    body: "How is the fill-in-the-blank round scored?",
    helpful_count: 4,
    hidden: false,
    pinned: true,
    created_at: "2026-12-27T10:00:00Z",
    updated_at: "2026-12-27T10:00:00Z",
    author_label: "Bob Author",
    ...overrides,
  };
}

describe("teamModeForFormat", () => {
  it("maps individual contests to study_buddy and team/both to team", () => {
    assert.equal(teamModeForFormat("individual"), "study_buddy");
    assert.equal(teamModeForFormat("team"), "team");
    assert.equal(teamModeForFormat("both"), "team");
  });
});

describe("rate-limit buckets", () => {
  it("namespaces community buckets by action and user", () => {
    assert.equal(commentRateBucket("u1"), "community:comment:u1");
    assert.equal(teamPostRateBucket("u1"), "community:team:u1");
    assert.equal(teamApplyRateBucket("u1"), "community:apply:u1");
    assert.equal(reportRateBucket("u1"), "community:report:u1");
  });
});

describe("validators", () => {
  it("validates comment input and rejects invalid tags/overlong bodies", () => {
    const parsed = parseCommentInput({
      contestSlug: "lanqiao",
      parentId: 0,
      tag: "rules",
      body: "  Line one\r\nLine two  ",
    });
    assert.deepEqual(parsed, {
      contestSlug: "lanqiao",
      parentId: null,
      tag: "rules",
      body: "Line one\nLine two",
    });
    assert.equal(parseCommentInput({ contestSlug: "lanqiao", body: "ok", tag: "" }).tag, null);
    assert.throws(() => parseCommentInput({ contestSlug: "Bad Slug", body: "hi" }), CommunityError);
    assert.throws(() => parseCommentInput({ contestSlug: "lanqiao", body: "x".repeat(1501) }), CommunityError);
    assert.throws(() => parseCommentInput({ contestSlug: "lanqiao", body: "hi", tag: "spammy" }), CommunityError);
    assert.throws(() => parseCommentInput({ contestSlug: "lanqiao", body: "hi", parentId: "abc" }), CommunityError);
  });

  it("validates team post input, spots bounds, roles and contact", () => {
    const parsed = parseTeamPostInput({
      contestSlug: "icpc-asia-east",
      mode: "team",
      title: "  ICPC team of three  ",
      rolesNeeded: ["algorithm", "backend", "algorithm"],
      spotsTotal: 3,
      goal: "award",
      timezone: "Asia/Shanghai",
      commitment: " 5h / week ",
      intro: "Looking for teammates",
      contactChannel: "discord",
      contactValue: "my-discord#0001",
    });
    assert.equal(parsed.title, "ICPC team of three");
    assert.deepEqual(parsed.rolesNeeded, ["algorithm", "backend"]);
    assert.equal(parsed.spotsLeft, 3);
    assert.equal(parsed.contactValue, "my-discord#0001");

    assert.throws(() => parseTeamPostInput({ ...parsed, spotsTotal: 1 }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, spotsLeft: 4 }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, rolesNeeded: [] }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, rolesNeeded: ["wizard"] }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, goal: "fame" }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, contactChannel: "fax" }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, contactValue: "" }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, intro: "x".repeat(801) }), CommunityError);
    assert.throws(() => parseTeamPostInput({ ...parsed, title: "hi" }), CommunityError);
  });

  it("validates applications, reports and status updates", () => {
    const app = parseTeamApplicationInput({
      postId: 7,
      role: "algorithm",
      intro: "I can do graph theory",
      contactChannel: "email",
      contactValue: "me@example.com",
    });
    assert.equal(app.postId, 7);
    assert.deepEqual(app.role, "algorithm");
    assert.throws(() => parseTeamApplicationInput({ ...app, role: "wizard" }), CommunityError);
    assert.throws(() => parseTeamApplicationInput({ ...app, postId: 0 }), CommunityError);
    assert.throws(() => parseTeamApplicationInput({ ...app, intro: "x".repeat(501) }), CommunityError);

    const report = parseReportInput({
      targetType: "team_post",
      targetId: 7,
      reason: "scam",
      detail: "asks for money",
    });
    assert.equal(report.reason, "scam");
    assert.throws(() => parseReportInput({ ...report, targetType: "user" }), CommunityError);
    assert.throws(() => parseReportInput({ ...report, reason: "because" }), CommunityError);
    assert.throws(() => parseReportInput({ ...report, detail: "x".repeat(501) }), CommunityError);

    assert.deepEqual(parseTeamPostStatusInput({ id: 7, status: "closed" }), { id: 7, status: "closed" });
    assert.throws(() => parseTeamPostStatusInput({ id: 7, status: "archived" }), CommunityError);
  });
});

describe("privacy projections", () => {
  it("anonymous public team post strips contact, owner id and owner raw fields", () => {
    const view = toPublicTeamPost(postRow(), { userId: null });
    assert.equal(view.contactUnlocked, false);
    assert.equal("contactValue" in view, false);
    assert.equal("contactChannel" in view, false);
    assert.equal("owner_user_id" in view, false);
    assert.equal("ownerUserId" in view, false);
    assert.equal("hidden" in view, false);
    assert.equal(view.ownerLabel, "Alice Owner");
    assert.ok(!JSON.stringify(view).includes("secret-wx-owner-7788"));
    assert.ok(!JSON.stringify(view).includes("owner-user-id"));
  });

  it("non-owner signed-in viewer and pending/declined applicants never see contact", () => {
    const stranger = toPublicTeamPost(postRow(), { userId: "someone-else" });
    assert.equal(stranger.contactUnlocked, false);
    assert.equal(stranger.contactValue, undefined);
    assert.ok(!JSON.stringify(stranger).includes("secret-wx-owner-7788"));

    for (const status of ["pending", "declined", "withdrawn"] as const) {
      const view = toPublicTeamPost(postRow(), {
        userId: "applicant-id",
        applicationStatusByPostId: new Map([[7, status]]),
      });
      assert.equal(view.contactUnlocked, false, status);
      assert.equal(view.viewerApplicationStatus, status);
      assert.ok(!JSON.stringify(view).includes("secret-wx-owner-7788"), status);
    }
  });

  it("owner sees their own contact and accepted applicant sees owner contact", () => {
    const owner = toPublicTeamPost(postRow(), { userId: "owner-user-id" });
    assert.equal(owner.isOwner, true);
    assert.equal(owner.contactUnlocked, true);
    assert.equal(owner.contactChannel, "wechat");
    assert.equal(owner.contactValue, "secret-wx-owner-7788");

    const accepted = toPublicTeamPost(postRow(), {
      userId: "applicant-id",
      acceptedPostIds: [7],
      applicationStatusByPostId: new Map([[7, "accepted"]]),
    });
    assert.equal(accepted.isOwner, false);
    assert.equal(accepted.contactUnlocked, true);
    assert.equal(accepted.contactValue, "secret-wx-owner-7788");
  });

  it("owner sees applicant contact only while pending or accepted", () => {
    assert.equal(ownerSeesApplicantContact("pending"), true);
    assert.equal(ownerSeesApplicantContact("accepted"), true);
    assert.equal(ownerSeesApplicantContact("declined"), false);
    assert.equal(ownerSeesApplicantContact("withdrawn"), false);
    assert.equal(applicantSeesOwnerContact("pending"), false);
    assert.equal(applicantSeesOwnerContact("accepted"), true);
    assert.equal(applicantSeesOwnerContact("declined"), false);
    assert.equal(applicantSeesOwnerContact("withdrawn"), false);
  });

  it("public comment strips user id/email and exposes only author label plus isAuthor", () => {
    const view = toPublicComment(commentRow(), { userId: "author-user-id", helpfulCommentIds: [11] });
    assert.equal(view.isAuthor, true);
    assert.equal(view.viewerFoundHelpful, true);
    assert.equal(view.authorLabel, "Bob Author");
    assert.equal("user_id" in view, false);
    assert.equal("userId" in view, false);
    assert.equal("hidden" in view, false);
    assert.ok(!JSON.stringify(view).includes("author-user-id"));

    const other = toPublicComment(
      commentRow({ author_label: "real-person@example.com", user_id: "u2" }),
      { userId: "viewer" },
    );
    assert.equal(other.isAuthor, false);
    assert.equal(other.viewerFoundHelpful, false);
    assert.equal(other.authorLabel, "Member");
    assert.ok(!JSON.stringify(other).includes("real-person@example.com"));
  });
});

describe("reply depth and spots transitions", () => {
  it("allows replies only to visible top-level comments", () => {
    assert.equal(canReplyToParent(null), false);
    assert.equal(canReplyToParent({ id: 1, parentId: null }), true);
    assert.equal(canReplyToParent({ id: 2, parentId: 1 }), false);
    assert.equal(canReplyToParent({ id: 1, parentId: null, hidden: true }), false);
  });

  it("decrements spots and auto-marks the post full at zero", () => {
    assert.deepEqual(acceptApplicationTransition(2), { spotsLeft: 1, status: "open" });
    assert.deepEqual(acceptApplicationTransition(1), { spotsLeft: 0, status: "full" });
    assert.throws(() => acceptApplicationTransition(0), CommunityError);
    assert.equal(canApplyToTeamPost({ status: "open", spotsLeft: 1 }), true);
    assert.equal(canApplyToTeamPost({ status: "full", spotsLeft: 0 }), false);
    assert.equal(canApplyToTeamPost({ status: "closed", spotsLeft: 2 }), false);
  });
});
