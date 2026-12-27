// Relative imports, not `@/`: exercised by `node --test` via `community.test.ts`.
import { SLUG_RE } from "./slug.ts";

/**
 * Pure domain logic for contest comments and the team-up board.
 *
 * The two invariants worth keeping out of the database handlers are:
 *  1. Contact details (`contact_channel` / `contact_value`) are private by
 *     default and are projected out of every public shape unless the viewer is
 *     the post owner or an accepted applicant.
 *  2. Comments are threaded at most one level deep.
 *
 * Keeping these as pure functions makes the privacy matrix testable without a
 * database and impossible to accidentally loosen in a read handler.
 */

// ---------------------------------------------------------------- enums/lengths

export const COMMENT_TAGS = ["question", "rules", "experience", "resource"] as const;
export type CommentTag = (typeof COMMENT_TAGS)[number];

export const TEAM_ROLES = [
  "ai_ml",
  "algorithm",
  "backend",
  "frontend",
  "security",
  "systems",
  "design",
  "hardware",
  "other",
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const TEAM_GOALS = ["learn", "portfolio", "award"] as const;
export type TeamGoal = (typeof TEAM_GOALS)[number];

export const CONTACT_CHANNELS = [
  "wechat",
  "discord",
  "telegram",
  "email",
  "github",
  "other",
] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const REPORT_REASONS = ["spam", "harassment", "scam", "off_topic", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_TARGET_TYPES = ["comment", "team_post"] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const TEAM_MODES = ["team", "study_buddy"] as const;
export type TeamMode = (typeof TEAM_MODES)[number];

export const TEAM_POST_STATUSES = ["open", "full", "closed"] as const;
export type TeamPostStatus = (typeof TEAM_POST_STATUSES)[number];

export const APPLICATION_STATUSES = ["pending", "accepted", "declined", "withdrawn"] as const;
export type TeamApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const COMMENT_MAX_LENGTH = 1500;
export const TEAM_TITLE_MIN_LENGTH = 3;
export const TEAM_TITLE_MAX_LENGTH = 120;
export const TEAM_INTRO_MAX_LENGTH = 800;
export const APPLICATION_INTRO_MAX_LENGTH = 500;
export const REPORT_DETAIL_MAX_LENGTH = 500;
export const CONTACT_VALUE_MAX_LENGTH = 200;
export const COMMITMENT_MAX_LENGTH = 80;
export const TIMEZONE_MAX_LENGTH = 64;
export const TEAM_SPOTS_MIN = 2;
export const TEAM_SPOTS_MAX = 50;

export function isCommentTag(value: unknown): value is CommentTag {
  return typeof value === "string" && (COMMENT_TAGS as readonly string[]).includes(value);
}
export function isTeamRole(value: unknown): value is TeamRole {
  return typeof value === "string" && (TEAM_ROLES as readonly string[]).includes(value);
}
export function isTeamGoal(value: unknown): value is TeamGoal {
  return typeof value === "string" && (TEAM_GOALS as readonly string[]).includes(value);
}
export function isContactChannel(value: unknown): value is ContactChannel {
  return typeof value === "string" && (CONTACT_CHANNELS as readonly string[]).includes(value);
}
export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value);
}
export function isReportTargetType(value: unknown): value is ReportTargetType {
  return typeof value === "string" && (REPORT_TARGET_TYPES as readonly string[]).includes(value);
}
export function isReportStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && (REPORT_STATUSES as readonly string[]).includes(value);
}
export function isTeamMode(value: unknown): value is TeamMode {
  return typeof value === "string" && (TEAM_MODES as readonly string[]).includes(value);
}
export function isTeamPostStatus(value: unknown): value is TeamPostStatus {
  return typeof value === "string" && (TEAM_POST_STATUSES as readonly string[]).includes(value);
}
export function isApplicationStatus(value: unknown): value is TeamApplicationStatus {
  return typeof value === "string" && (APPLICATION_STATUSES as readonly string[]).includes(value);
}

export function teamModeForFormat(teamFormat: string): TeamMode {
  return teamFormat === "individual" ? "study_buddy" : "team";
}

// ------------------------------------------------------------- rate limits

export const COMMUNITY_COMMENT_QUOTA = { limit: 20, windowSec: 600 } as const;
export const COMMUNITY_TEAM_QUOTA = { limit: 5, windowSec: 600 } as const;
export const COMMUNITY_APPLY_QUOTA = { limit: 15, windowSec: 600 } as const;
export const COMMUNITY_REPORT_QUOTA = { limit: 10, windowSec: 600 } as const;

export type CommunityRateKind = "comment" | "team" | "apply" | "report";

/** Bucket in `agent_rate_limits`; namespaced so community quotas never move API quotas. */
export function communityRateBucket(kind: CommunityRateKind, userId: string): string {
  return `community:${kind}:${userId}`;
}
export function commentRateBucket(userId: string): string {
  return communityRateBucket("comment", userId);
}
export function teamPostRateBucket(userId: string): string {
  return communityRateBucket("team", userId);
}
export function teamApplyRateBucket(userId: string): string {
  return communityRateBucket("apply", userId);
}
export function reportRateBucket(userId: string): string {
  return communityRateBucket("report", userId);
}

// ------------------------------------------------------------- validation

export class CommunityError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "CommunityError";
    this.field = field;
  }
}

function recordOf(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new CommunityError("input", "Bad input");
  return raw as Record<string, unknown>;
}

function singleLine(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function multiline(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
}

function positiveInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function requireSlug(value: unknown): string {
  const slug = typeof value === "string" ? value.trim() : "";
  if (!SLUG_RE.test(slug)) throw new CommunityError("contestSlug", "Invalid contest");
  return slug;
}

function requireContactChannels(raw: Record<string, unknown>) {
  if (!isContactChannel(raw.contactChannel)) {
    throw new CommunityError("contactChannel", "Pick a contact channel");
  }
  const contactValue = typeof raw.contactValue === "string" ? raw.contactValue.trim() : "";
  if (!contactValue) throw new CommunityError("contactValue", "Contact is required");
  if (contactValue.length > CONTACT_VALUE_MAX_LENGTH) {
    throw new CommunityError("contactValue", "Contact is too long");
  }
  return { contactChannel: raw.contactChannel, contactValue };
}

export type CommentInput = {
  contestSlug: string;
  parentId: number | null;
  tag: CommentTag | null;
  body: string;
};

export function parseCommentInput(raw: unknown): CommentInput {
  const input = recordOf(raw);
  const contestSlug = requireSlug(input.contestSlug);

  let parentId: number | null = null;
  if (
    input.parentId !== undefined &&
    input.parentId !== null &&
    input.parentId !== "" &&
    input.parentId !== 0 &&
    input.parentId !== "0"
  ) {
    parentId = positiveInt(input.parentId);
    if (parentId === null) throw new CommunityError("parentId", "Invalid parent comment");
  }

  let tag: CommentTag | null = null;
  if (input.tag !== undefined && input.tag !== null && input.tag !== "") {
    if (!isCommentTag(input.tag)) throw new CommunityError("tag", "Invalid tag");
    tag = input.tag;
  }

  const body = multiline(input.body);
  if (!body) throw new CommunityError("body", "Comment cannot be empty");
  if (body.length > COMMENT_MAX_LENGTH) {
    throw new CommunityError("body", `Comment must be at most ${COMMENT_MAX_LENGTH} characters`);
  }
  return { contestSlug, parentId, tag, body };
}

function parseRoles(raw: unknown): TeamRole[] {
  let values: unknown[] = [];
  if (Array.isArray(raw)) values = raw;
  else if (typeof raw === "string") values = raw.split(",").map((part) => part.trim()).filter(Boolean);
  else throw new CommunityError("rolesNeeded", "Pick at least one role");
  const out: TeamRole[] = [];
  for (const value of values) {
    if (!isTeamRole(value)) throw new CommunityError("rolesNeeded", "Invalid role");
    if (!out.includes(value)) out.push(value);
  }
  if (out.length === 0) throw new CommunityError("rolesNeeded", "Pick at least one role");
  return out;
}

export type TeamPostInput = {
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
  contactChannel: ContactChannel;
  contactValue: string;
};

export function parseTeamPostInput(raw: unknown): TeamPostInput {
  const input = recordOf(raw);
  const contestSlug = requireSlug(input.contestSlug);

  const mode: TeamMode = input.mode === undefined || input.mode === null || input.mode === ""
    ? "team"
    : isTeamMode(input.mode)
      ? input.mode
      : (() => {
          throw new CommunityError("mode", "Invalid mode");
        })();

  const title = singleLine(input.title);
  if (title.length < TEAM_TITLE_MIN_LENGTH) {
    throw new CommunityError("title", `Title must be at least ${TEAM_TITLE_MIN_LENGTH} characters`);
  }
  if (title.length > TEAM_TITLE_MAX_LENGTH) {
    throw new CommunityError("title", `Title must be at most ${TEAM_TITLE_MAX_LENGTH} characters`);
  }

  const rolesNeeded = parseRoles(input.rolesNeeded);

  const spotsTotal = positiveInt(input.spotsTotal);
  if (spotsTotal === null || spotsTotal < TEAM_SPOTS_MIN || spotsTotal > TEAM_SPOTS_MAX) {
    throw new CommunityError("spotsTotal", `Total spots must be ${TEAM_SPOTS_MIN}-${TEAM_SPOTS_MAX}`);
  }
  let spotsLeft = spotsTotal;
  if (input.spotsLeft !== undefined && input.spotsLeft !== null && input.spotsLeft !== "") {
    const parsed = positiveInt(input.spotsLeft);
    if (parsed === null || parsed > spotsTotal) {
      throw new CommunityError("spotsLeft", "Open spots must be between 1 and total spots");
    }
    spotsLeft = parsed;
  }

  if (!isTeamGoal(input.goal)) throw new CommunityError("goal", "Pick a goal");

  const timezone = singleLine(input.timezone);
  if (!timezone) throw new CommunityError("timezone", "Timezone is required");
  if (timezone.length > TIMEZONE_MAX_LENGTH) throw new CommunityError("timezone", "Timezone is too long");

  const commitment = singleLine(input.commitment);
  if (commitment.length > COMMITMENT_MAX_LENGTH) {
    throw new CommunityError("commitment", "Commitment is too long");
  }

  const intro = multiline(input.intro);
  if (intro.length > TEAM_INTRO_MAX_LENGTH) {
    throw new CommunityError("intro", `Intro must be at most ${TEAM_INTRO_MAX_LENGTH} characters`);
  }

  const { contactChannel, contactValue } = requireContactChannels(input);
  return {
    contestSlug,
    mode,
    title,
    rolesNeeded,
    spotsTotal,
    spotsLeft,
    goal: input.goal,
    timezone,
    commitment,
    intro,
    contactChannel,
    contactValue,
  };
}

export type TeamApplicationInput = {
  postId: number;
  role: TeamRole;
  intro: string;
  contactChannel: ContactChannel;
  contactValue: string;
};

export function parseTeamApplicationInput(raw: unknown): TeamApplicationInput {
  const input = recordOf(raw);
  const postId = positiveInt(input.postId);
  if (postId === null) throw new CommunityError("postId", "Invalid post");
  if (!isTeamRole(input.role)) throw new CommunityError("role", "Pick a role");

  const intro = multiline(input.intro);
  if (intro.length > APPLICATION_INTRO_MAX_LENGTH) {
    throw new CommunityError("intro", `Intro must be at most ${APPLICATION_INTRO_MAX_LENGTH} characters`);
  }
  const { contactChannel, contactValue } = requireContactChannels(input);
  return { postId, role: input.role, intro, contactChannel, contactValue };
}

export type ReportInput = {
  targetType: ReportTargetType;
  targetId: number;
  reason: ReportReason;
  detail: string;
};

export function parseReportInput(raw: unknown): ReportInput {
  const input = recordOf(raw);
  if (!isReportTargetType(input.targetType)) throw new CommunityError("targetType", "Invalid report target");
  const targetId = positiveInt(input.targetId);
  if (targetId === null) throw new CommunityError("targetId", "Invalid report target");
  if (!isReportReason(input.reason)) throw new CommunityError("reason", "Pick a reason");
  const detail = multiline(input.detail);
  if (detail.length > REPORT_DETAIL_MAX_LENGTH) {
    throw new CommunityError("detail", `Detail must be at most ${REPORT_DETAIL_MAX_LENGTH} characters`);
  }
  return { targetType: input.targetType, targetId, reason: input.reason, detail };
}

export type TeamPostStatusInput = { id: number; status: TeamPostStatus };

export function parseTeamPostStatusInput(raw: unknown): TeamPostStatusInput {
  const input = recordOf(raw);
  const id = positiveInt(input.id);
  if (id === null) throw new CommunityError("id", "Invalid post");
  if (!isTeamPostStatus(input.status)) throw new CommunityError("status", "Invalid status");
  return { id, status: input.status };
}

export function parseCommunityIdInput(raw: unknown): { id: number } {
  const input = recordOf(raw);
  const id = positiveInt(input.id);
  if (id === null) throw new CommunityError("id", "Invalid id");
  return { id };
}

// --------------------------------------------------------------- projections

export type CommunityViewer = {
  userId: string | null;
  /** Post ids where this viewer has an accepted application. */
  acceptedPostIds?: Iterable<number>;
  /** Comment ids this viewer marked helpful. */
  helpfulCommentIds?: Iterable<number>;
  /** This viewer's own application status keyed by post id. */
  applicationStatusByPostId?: ReadonlyMap<number, TeamApplicationStatus>;
};

export type CommunityCommentRow = {
  id: number | string;
  contest_slug: string;
  user_id?: string | null;
  parent_id: number | string | null;
  tag?: string | null;
  body: string;
  helpful_count: number | string;
  hidden?: boolean;
  pinned: boolean;
  created_at: string;
  updated_at: string;
  /** Public display name only (never the account email/id). */
  author_label?: string | null;
};

export type PublicComment = {
  id: number;
  contestSlug: string;
  parentId: number | null;
  tag: CommentTag | null;
  body: string;
  helpfulCount: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  authorLabel: string;
  isAuthor: boolean;
  viewerFoundHelpful: boolean;
};

/** Public display label for a member; never leaks an email-shaped account name. */
export function publicAuthorLabel(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text) return "Member";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return "Member";
  return text.slice(0, 80);
}

export function toPublicComment(row: CommunityCommentRow, viewer: CommunityViewer): PublicComment {
  const id = Number(row.id);
  const helpful = new Set<number>();
  if (viewer.helpfulCommentIds) {
    for (const value of viewer.helpfulCommentIds) helpful.add(Number(value));
  }
  return {
    id,
    contestSlug: row.contest_slug,
    parentId: row.parent_id == null ? null : Number(row.parent_id),
    tag: isCommentTag(row.tag) ? row.tag : null,
    body: row.body,
    helpfulCount: Math.max(0, Number(row.helpful_count) || 0),
    pinned: Boolean(row.pinned),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    authorLabel: publicAuthorLabel(row.author_label),
    isAuthor: Boolean(viewer.userId && row.user_id && row.user_id === viewer.userId),
    viewerFoundHelpful: helpful.has(id),
  };
}

export type TeamPostRow = {
  id: number | string;
  contest_slug: string;
  owner_user_id: string;
  owner_label?: string | null;
  mode: string;
  title: string;
  roles_needed: unknown;
  spots_total: number | string;
  spots_left: number | string;
  goal: string;
  timezone: string;
  commitment: string;
  intro: string;
  contact_channel: string;
  contact_value: string;
  status: string;
  hidden?: boolean;
  created_at: string;
  updated_at: string;
};

export type PublicTeamPost = {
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
  createdAt: string;
  updatedAt: string;
  ownerLabel: string;
  isOwner: boolean;
  viewerApplicationStatus: TeamApplicationStatus | null;
  /** True only for the owner or an accepted applicant. */
  contactUnlocked: boolean;
  contactChannel?: ContactChannel;
  contactValue?: string;
};

export function rolesFromDb(value: unknown): TeamRole[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      parsed = value.split(",").map((part) => part.trim());
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: TeamRole[] = [];
  for (const item of parsed) {
    if (isTeamRole(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

export function canViewerSeeTeamContact(row: TeamPostRow, viewer: CommunityViewer): boolean {
  if (viewer.userId && row.owner_user_id === viewer.userId) return true;
  if (!viewer.acceptedPostIds) return false;
  const id = Number(row.id);
  for (const postId of viewer.acceptedPostIds) if (Number(postId) === id) return true;
  return false;
}

/**
 * Contact unlock matrix:
 *  - Owner always sees their own post's contact.
 *  - Owner sees an applicant's contact while pending or accepted (so they can
 *    follow up), not after decline/withdraw.
 *  - Applicant sees the owner's contact ONLY once accepted.
 */
export function ownerSeesApplicantContact(status: TeamApplicationStatus): boolean {
  return status === "pending" || status === "accepted";
}
export function applicantSeesOwnerContact(status: TeamApplicationStatus): boolean {
  return status === "accepted";
}

export function toPublicTeamPost(row: TeamPostRow, viewer: CommunityViewer): PublicTeamPost {
  const id = Number(row.id);
  const isOwner = Boolean(viewer.userId && row.owner_user_id === viewer.userId);
  const unlocked = canViewerSeeTeamContact(row, viewer);
  const rawStatus = viewer.applicationStatusByPostId?.get(id);
  const viewerApplicationStatus = isApplicationStatus(rawStatus) ? rawStatus : null;
  const base: PublicTeamPost = {
    id,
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
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    ownerLabel: publicAuthorLabel(row.owner_label),
    isOwner,
    viewerApplicationStatus,
    contactUnlocked: unlocked,
  };
  if (!unlocked) return base;
  return {
    ...base,
    contactChannel: isContactChannel(row.contact_channel) ? row.contact_channel : "other",
    contactValue: row.contact_value,
  };
}

// ------------------------------------------------------- comment/spot rules

export type CommentParentRef = {
  id: number;
  parentId: number | null;
  hidden?: boolean;
};

/** Replies are allowed only against a visible top-level comment (max depth 1). */
export function canReplyToParent(parent: CommentParentRef | null | undefined): boolean {
  return Boolean(parent && parent.parentId === null && parent.hidden !== true);
}

export type AcceptTransition = { spotsLeft: number; status: "open" | "full" };

/** Pure spots decrement used by the accept handler and tests. */
export function acceptApplicationTransition(spotsLeft: number): AcceptTransition {
  if (!Number.isInteger(spotsLeft) || spotsLeft <= 0) {
    throw new CommunityError("spots", "No spots left");
  }
  const next = spotsLeft - 1;
  return { spotsLeft: next, status: next === 0 ? "full" : "open" };
}

export function canApplyToTeamPost(post: { status: string; spotsLeft: number }): boolean {
  return post.status === "open" && post.spotsLeft > 0;
}
