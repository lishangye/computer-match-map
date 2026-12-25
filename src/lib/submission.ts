// Relative imports only: this module is exercised by `node --test` through
// `submission.test.ts`, and bare Node cannot resolve the `@/` alias.
import { AUDIENCES, CATEGORIES } from "../data/enums.ts";
import type { Audience, Category, ExtraLink, SeasonPhase } from "../data/types.ts";
import { SLUG_RE } from "./slug.ts";

/**
 * In-site contest submissions.
 *
 * A reader can propose a missing contest without a GitHub account. The form
 * writes one structured row into the existing `feedback` queue with
 * `kind = 'submission'`; the admin console can then promote it to a real
 * `contests` row in one step. The pure validation and promotion-shaping logic
 * lives here so it is testable without a database.
 */

export const SUBMISSION_MAX_NAME = 200;
export const SUBMISSION_MAX_URL = 500;
export const SUBMISSION_MAX_SUMMARY = 4000;
export const SUBMISSION_MAX_CONTACT = 200;

const HTTP_URL_RE = /^https?:\/\//i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const CATEGORY_SET = new Set<string>(CATEGORIES);
const AUDIENCE_SET = new Set<string>(AUDIENCES);

export type SubmissionPayload = {
  name_zh: string;
  name_en: string;
  official_url: string;
  category: Category;
  audience: Audience;
  registration_start?: string;
  registration_end?: string;
  contest_start?: string;
  contest_end?: string;
  summary_zh: string;
  summary_en: string;
  source_url: string;
};

export type SubmissionInput = {
  payload: SubmissionPayload;
  /** Human-readable body stored in `feedback.body` for the queue list. */
  body: string;
  /** Optional free-text contact, stored in `feedback.contact`. */
  contact: string;
};

export type SubmissionField =
  | "name_zh"
  | "name_en"
  | "official_url"
  | "category"
  | "audience"
  | "registration_start"
  | "registration_end"
  | "contest_start"
  | "contest_end"
  | "summary_zh"
  | "summary_en"
  | "source_url"
  | "contact";

export class SubmissionError extends Error {
  readonly field: SubmissionField;
  constructor(field: SubmissionField, message: string) {
    super(message);
    this.name = "SubmissionError";
    this.field = field;
  }
}

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function multiline(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function parseUrl(raw: unknown, field: SubmissionField, label: string): string {
  const value = text(raw);
  if (!value) throw new SubmissionError(field, `${label} is required`);
  if (value.length > SUBMISSION_MAX_URL) {
    throw new SubmissionError(field, `${label} is too long`);
  }
  if (!HTTP_URL_RE.test(value)) {
    throw new SubmissionError(field, `${label} must be an http(s) URL`);
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("bad protocol");
    }
  } catch {
    throw new SubmissionError(field, `${label} must be a valid URL`);
  }
  return value;
}

function parseDate(raw: unknown, field: SubmissionField, label: string): string | undefined {
  const value = text(raw);
  if (!value) return undefined;
  if (!isValidIsoDate(value)) {
    throw new SubmissionError(field, `${label} must be a real YYYY-MM-DD date`);
  }
  return value;
}

function parseDateRange(
  rawStart: unknown,
  rawEnd: unknown,
  startField: SubmissionField,
  endField: SubmissionField,
  label: string,
): { start?: string; end?: string } {
  let start = parseDate(rawStart, startField, `${label} start`);
  let end = parseDate(rawEnd, endField, `${label} end`);
  if (start && !end) end = start;
  if (end && !start) start = end;
  if (start && end && end < start) {
    throw new SubmissionError(endField, `${label} end must not be before start`);
  }
  return { start, end };
}

/** Validate and normalize the structured payload (also used on promotion). */
export function parseSubmissionPayload(raw: unknown): SubmissionPayload {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SubmissionError("name_zh", "Bad input");
  }
  const input = raw as Record<string, unknown>;

  const nameZh = text(input.name_zh);
  if (!nameZh) throw new SubmissionError("name_zh", "Chinese name is required");
  if (nameZh.length > SUBMISSION_MAX_NAME) {
    throw new SubmissionError("name_zh", "Chinese name is too long");
  }
  const nameEn = text(input.name_en);
  if (!nameEn) throw new SubmissionError("name_en", "English name is required");
  if (nameEn.length > SUBMISSION_MAX_NAME) {
    throw new SubmissionError("name_en", "English name is too long");
  }

  const officialUrl = parseUrl(input.official_url, "official_url", "Official URL");
  const sourceUrl = parseUrl(input.source_url, "source_url", "Source URL");

  const categoryRaw = text(input.category);
  if (!CATEGORY_SET.has(categoryRaw)) {
    throw new SubmissionError("category", "Invalid category");
  }
  const audienceRaw = text(input.audience);
  if (!AUDIENCE_SET.has(audienceRaw)) {
    throw new SubmissionError("audience", "Invalid audience");
  }

  const registration = parseDateRange(
    input.registration_start,
    input.registration_end,
    "registration_start",
    "registration_end",
    "Registration",
  );
  const contest = parseDateRange(
    input.contest_start,
    input.contest_end,
    "contest_start",
    "contest_end",
    "Contest",
  );

  const summaryZh = multiline(input.summary_zh).slice(0, SUBMISSION_MAX_SUMMARY);
  const summaryEn = multiline(input.summary_en).slice(0, SUBMISSION_MAX_SUMMARY);
  if (!summaryZh && !summaryEn) {
    throw new SubmissionError("summary_zh", "A short summary is required");
  }

  return {
    name_zh: nameZh,
    name_en: nameEn,
    official_url: officialUrl,
    category: categoryRaw as Category,
    audience: audienceRaw as Audience,
    ...(registration.start ? { registration_start: registration.start, registration_end: registration.end } : {}),
    ...(contest.start ? { contest_start: contest.start, contest_end: contest.end } : {}),
    summary_zh: summaryZh,
    summary_en: summaryEn,
    source_url: sourceUrl,
  };
}

/** Full form input: structured payload plus queue body/contact. */
export function parseSubmissionInput(raw: unknown): SubmissionInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SubmissionError("name_zh", "Bad input");
  }
  const input = raw as Record<string, unknown>;
  const payload = parseSubmissionPayload(input);
  const contact = text(input.contact);
  if (contact.length > SUBMISSION_MAX_CONTACT) {
    throw new SubmissionError("contact", "Contact is too long");
  }
  const summary = payload.summary_zh || payload.summary_en;
  const body = [
    `投稿新比赛：${payload.name_zh} / ${payload.name_en}`,
    `官网：${payload.official_url}`,
    `来源：${payload.source_url}`,
    summary,
  ]
    .filter(Boolean)
    .join("\n");
  return { payload, body, contact };
}

/** Season phases derived from the submitted registration/contest dates. */
export function buildSubmissionSeason(payload: SubmissionPayload): SeasonPhase[] {
  const phases: SeasonPhase[] = [];
  if (payload.registration_start && payload.registration_end) {
    phases.push({
      year: Number(payload.registration_start.slice(0, 4)),
      phase: "registration",
      start: payload.registration_start,
      end: payload.registration_end,
      note_zh: "由读者投稿提供，待对照官网核对。",
      note_en: "Provided by a reader submission; verify against the official site.",
    });
  }
  if (payload.contest_start && payload.contest_end) {
    phases.push({
      year: Number(payload.contest_start.slice(0, 4)),
      phase: "contest",
      start: payload.contest_start,
      end: payload.contest_end,
      note_zh: "由读者投稿提供，待对照官网核对。",
      note_en: "Provided by a reader submission; verify against the official site.",
    });
  }
  return phases.sort(
    (a, b) => a.start.localeCompare(b.start) || a.phase.localeCompare(b.phase),
  );
}

/** Turn a display name into a valid slug base; never returns an invalid slug. */
export function slugifyContestName(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return SLUG_RE.test(slug) ? slug : "contest";
}

/** Ensure a unique slug by appending `-2`, `-3`, … on collision. */
export function uniqueContestSlug(base: string, taken: Iterable<string>): string {
  const takenSet = new Set(taken);
  const cleanBase = SLUG_RE.test(base) ? base : slugifyContestName(base);
  if (!takenSet.has(cleanBase)) return cleanBase;
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${cleanBase}-${n}`;
    if (!takenSet.has(candidate)) return candidate;
  }
  throw new Error("Could not allocate a unique slug");
}

export type PromotedContestInput = {
  id: string;
  slug: string;
  name_zh: string;
  name_en: string;
  short_zh: string;
  short_en: string;
  category: Category;
  audience: Audience;
  format: { team: "individual"; venue: "online" };
  organizer_zh: string;
  organizer_en: string;
  summary_zh: string;
  summary_en: string;
  rules_zh: string;
  rules_en: string;
  focus_zh: string;
  focus_en: string;
  awards_zh: string;
  awards_en: string;
  weight_zh: string;
  weight_en: string;
  official_url: string;
  extra_links: ExtraLink[];
  sites_zh: string[];
  sites_en: string[];
  season: SeasonPhase[];
  periodic: boolean;
  featured: boolean;
  popularity: number;
  tags: string[];
  hidden: boolean;
  note_zh: string;
  note_en: string;
};

/**
 * Build the contest row an admin gets when promoting a submission.
 *
 * The slug is derived from the English name and made unique against `takenSlugs`;
 * the caller passes the set of existing slugs read from the database.
 */
export function buildContestFromSubmission(
  rawPayload: unknown,
  takenSlugs: Iterable<string>,
): PromotedContestInput {
  const payload = parseSubmissionPayload(rawPayload);
  const slug = uniqueContestSlug(slugifyContestName(payload.name_en), takenSlugs);
  const extraLinks: ExtraLink[] = [];
  if (payload.source_url !== payload.official_url) {
    extraLinks.push({
      label_zh: "来源链接",
      label_en: "Source link",
      href: payload.source_url,
    });
  }
  return {
    id: slug,
    slug,
    name_zh: payload.name_zh,
    name_en: payload.name_en,
    short_zh: payload.name_zh.slice(0, 80),
    short_en: payload.name_en.slice(0, 80),
    category: payload.category,
    audience: payload.audience,
    format: { team: "individual", venue: "online" },
    organizer_zh: "",
    organizer_en: "",
    summary_zh: payload.summary_zh,
    summary_en: payload.summary_en,
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: payload.official_url,
    extra_links: extraLinks,
    sites_zh: [],
    sites_en: [],
    season: buildSubmissionSeason(payload),
    periodic: false,
    featured: false,
    popularity: 50,
    tags: ["社区投稿"],
    hidden: false,
    note_zh: "",
    note_en: "",
  };
}
