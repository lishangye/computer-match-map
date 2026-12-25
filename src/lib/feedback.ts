// Relative import, not `@/`: exercised by `node --test` via `feedback.test.ts`.
import { SLUG_RE } from "./slug.ts";

/**
 * Validation and lifecycle for reader-submitted corrections.
 *
 * 18 contests and 36 phases are typed by hand from official sites. Without a
 * channel, a reader who spots a wrong date has exactly two options — do nothing,
 * or already know the right answer and email the operator privately. Both lose
 * the correction, so the catalog decays silently and nobody can tell whether a
 * date is old or merely abandoned.
 *
 * Anonymous submission is allowed on purpose: requiring an account to report a
 * typo is the single fastest way to not get reports. The cost is spam, which is
 * handled by rate limiting and the `status` column rather than by a login wall.
 *
 * The rate limit is real and lives in `reminders.functions.ts`; it is a Postgres
 * fixed window, because that is the layer which survives cold starts and horizontal
 * scale. An earlier version of this comment promised a brake that did not exist —
 * `submitFeedback` had no middleware and no quota, and the only `rateLimit` in the
 * codebase was on the Agent API path and Better Auth's own sign-up, so an
 * anonymous visitor could insert into `feedback` (and into `audit_logs`) forever.
 */

/**
 * Submission quotas.
 *
 * Generous for a real reader — nobody corrects more than a handful of dates in a
 * sitting — and low enough that the endpoint is not a free INSERT table. Ten
 * minutes is a long window on purpose: an operator reading a burst of reports should
 * not have the submitter start getting 429s halfway through explaining themselves.
 */
export const FEEDBACK_ANON_QUOTA = { limit: 5, windowSec: 600 } as const;
export const FEEDBACK_USER_QUOTA = { limit: 20, windowSec: 600 } as const;

/**
 * Which counter a submission spends.
 *
 * A signed-in reader is keyed by account, not by address, so a shared NAT (a campus,
 * a company, a mobile carrier behind CGNAT) does not have one reader's five reports
 * exhaust everyone else's. Anonymous submissions fall back to the address, which is
 * the only handle they have.
 *
 * The prefix keeps feedback counters in their own namespace inside
 * `agent_rate_limits`, so tuning a spam limit can never move an API quota.
 */
export function feedbackRateBucket(userId: string | null | undefined, ip: string | null | undefined): string {
  const safeIp = (ip ?? "").trim() || "unknown";
  return userId ? "feedback:user:" + userId : "feedback:ip:" + safeIp;
}

export function feedbackQuotaFor(userId: string | null | undefined) {
  return userId ? FEEDBACK_USER_QUOTA : FEEDBACK_ANON_QUOTA;
}

export const FEEDBACK_KINDS = ["correction", "question", "bug", "other", "submission"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = ["new", "ack", "resolved", "rejected"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** A body shorter than this is almost always an accidental submit. */
export const MIN_BODY_LENGTH = 10;
export const MAX_BODY_LENGTH = 2000;
export const MAX_CONTACT_LENGTH = 200;

export type FeedbackInput = {
  kind: FeedbackKind;
  /** Optional: the contest the report is about. */
  contestSlug: string | null;
  body: string;
  /** Optional free-text reply address. Not validated as an email on purpose. */
  contact: string;
};

export type FeedbackField = "kind" | "contestSlug" | "body" | "contact";

export class FeedbackError extends Error {
  readonly field: FeedbackField;
  constructor(field: FeedbackField, message: string) {
    super(message);
    this.name = "FeedbackError";
    this.field = field;
  }
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/**
 * Normalize and validate a submission.
 *
 * `contestSlug` is validated against `SLUG_RE` rather than merely length-checked
 * because it is interpolated into an admin list and later into a link — the same
 * rule the rest of the app uses before a slug reaches a URL.
 */
export function parseFeedbackInput(raw: unknown): FeedbackInput {
  if (!raw || typeof raw !== "object") throw new FeedbackError("body", "Bad input");
  const input = raw as Record<string, unknown>;

  const kindRaw = input.kind;
  const kind = (FEEDBACK_KINDS as readonly string[]).includes(String(kindRaw))
    ? (kindRaw as FeedbackKind)
    : "correction";

  const slugRaw = asText(input.contestSlug);
  let contestSlug: string | null = null;
  if (slugRaw) {
    if (!SLUG_RE.test(slugRaw)) throw new FeedbackError("contestSlug", "Invalid contest");
    contestSlug = slugRaw;
  }

  // Body keeps its newlines — a correction often quotes the wrong date on its
  // own line — but its edges are trimmed and inner runs of blank lines capped.
  const body = typeof input.body === "string" ? input.body.trim() : "";
  const cleaned = body.replace(/\n{3,}/g, "\n\n");
  if (cleaned.length < MIN_BODY_LENGTH) {
    throw new FeedbackError("body", `Please write at least ${MIN_BODY_LENGTH} characters`);
  }
  if (cleaned.length > MAX_BODY_LENGTH) {
    throw new FeedbackError("body", `Please keep it under ${MAX_BODY_LENGTH} characters`);
  }

  const contact = asText(input.contact);
  if (contact.length > MAX_CONTACT_LENGTH) {
    throw new FeedbackError("contact", "Contact is too long");
  }

  return { kind, contestSlug, body: cleaned, contact };
}

/**
 * Allowed status moves.
 *
 * `new → ack → resolved` with a direct `new → resolved` (an obvious fix applied
 * immediately) and `→ rejected` from anywhere (not every report is a real
 * problem, and requiring a journey through `ack` to close one turns the queue
 * into a chore). `rejected` and `resolved` are terminal — reopening from a
 * terminal state is how a closed item silently becomes un-actionable.
 */
const TRANSITIONS: Record<FeedbackStatus, readonly FeedbackStatus[]> = {
  new: ["ack", "resolved", "rejected"],
  ack: ["resolved", "rejected"],
  resolved: [],
  rejected: [],
};

export function canTransition(from: FeedbackStatus, to: FeedbackStatus): boolean {
  if (from === to) return true;
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: FeedbackStatus, to: FeedbackStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal feedback transition: ${from} → ${to}`);
  }
}

/** `null` for terminal states — the console clears the stamp when reopening. */
export function resolvedAtFor(to: FeedbackStatus): boolean {
  return to === "resolved" || to === "rejected";
}

export const FEEDBACK_KIND_LABELS: Record<FeedbackKind, { zh: string; en: string }> = {
  correction: { zh: "日期有误", en: "Wrong date" },
  question: { zh: "咨询", en: "Question" },
  bug: { zh: "站点问题", en: "Site problem" },
  other: { zh: "其他", en: "Other" },
  submission: { zh: "新比赛投稿", en: "Contest submission" },
};

/** Dropdown label for a feedback kind in the reader's current language. */
export function feedbackKindLabel(kind: FeedbackKind, lang: "zh" | "en"): string {
  return FEEDBACK_KIND_LABELS[kind]?.[lang] ?? FEEDBACK_KIND_LABELS.correction[lang];
}

/**
 * Parenthetical suffix attached to the feedback field when a report is attached
 * to a contest. English uses ASCII space/parentheses; Chinese keeps full-width.
 */
export function feedbackOnContestSuffix(lang: "zh" | "en", label: string): string {
  return lang === "zh" ? `（${label}）` : ` (${label})`;
}

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, { zh: string; en: string }> = {
  new: { zh: "待处理", en: "New" },
  ack: { zh: "已确认", en: "Acknowledged" },
  resolved: { zh: "已处理", en: "Resolved" },
  rejected: { zh: "已忽略", en: "Rejected" },
};
