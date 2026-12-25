// Relative imports, not `@/`: this module is exercised by `node --test` via
// `reminders.test.ts`, and bare node cannot resolve the path alias.
import type { Category, Contest, Lang, PhaseKey } from "../data/types.ts";
import { isLivePhase } from "./contest.ts";

/**
 * The site's whole promise is "don't miss a registration deadline", and until
 * now the only delivery mechanism was a calendar the reader had to subscribe to
 * by hand. This module is the read side of the fix: given the catalog and a set
 * of preferences, produce the small list of things worth interrupting someone
 * for.
 *
 * It is deliberately a pure function. The interesting decisions — what counts as
 * a deadline, whether a periodic contest can ever be urgent, what happens on the
 * boundary day — are the ones most likely to be wrong, and a pure function is the
 * only place they can be pinned down by tests instead of by inspection.
 */

export const DEFAULT_LEAD_DAYS = 14;
export const MIN_LEAD_DAYS = 1;
export const MAX_LEAD_DAYS = 90;
/** Cap on how many rows a digest or banner shows before it stops being a signal. */
export const MAX_REMINDERS = 20;

export const WEBHOOK_CHANNELS = ["generic", "bark", "feishu", "telegram"] as const;

export type WebhookChannel = (typeof WEBHOOK_CHANNELS)[number];

export type ReminderPref = {
  enabled: boolean;
  leadDays: number;
  favoritesOnly: boolean;
  emailDigest: boolean;
  /** Optional outbound DDL webhook. Empty string means none configured. */
  webhookUrl: string;
  webhookChannel: WebhookChannel;
  /** Telegram chat id; only used when `webhookChannel` is `telegram`. */
  telegramChatId: string;
};

export const DEFAULT_REMINDER_PREF: ReminderPref = {
  enabled: true,
  leadDays: DEFAULT_LEAD_DAYS,
  favoritesOnly: true,
  emailDigest: false,
  webhookUrl: "",
  webhookChannel: "generic",
  telegramChatId: "",
};

export type ReminderKind = "registration" | "start";

export type Reminder = {
  slug: string;
  kind: ReminderKind;
  phase: PhaseKey;
  /** The date that matters — the registration end, or the phase start. */
  date: string;
  /** Whole days from today. 0 means today. */
  daysLeft: number;
  name: { zh: string; en: string };
  short: { zh: string; en: string };
  category: Category;
  officialUrl: string;
  /** True when the reader has this contest in their saved list. */
  saved: boolean;
};

/** Clamp a stored/attacker-supplied lead time into the range the UI offers. */
export function clampLeadDays(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_LEAD_DAYS;
  return Math.min(MAX_LEAD_DAYS, Math.max(MIN_LEAD_DAYS, Math.round(n)));
}

function dayNumber(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
}

/** Whole days from `today` to `date`; negative when `date` is in the past. */
export function daysUntil(today: string, date: string): number {
  return dayNumber(date) - dayNumber(today);
}

/**
 * Every reminder-worthy date for one contest, inside the lead window.
 *
 * Two kinds, because they are different promises:
 *  - `registration` — the registration window closes. Missing it means you
 *    cannot enter. This is the one the product is named for.
 *  - `start` — a non-registration phase begins. Included because a contest with
 *    no registration phase (many are open-entry) still has a date worth a
 *    reminder, and because dropping it would leave those contests invisible to
 *    the digest entirely.
 *
 * Periodic contests contribute nothing. Codeforces/AtCoder/洛谷 run every week,
 * so "a date is coming" is true forever and would pin the digest at its limit
 * with entries that never change — worse than no digest, because the reader
 * learns to skip it.
 */
export function remindersForContest(
  contest: Contest,
  today: string,
  leadDays: number,
  saved: boolean,
): Reminder[] {
  if (contest.periodic) return [];
  const horizon = dayNumber(today) + leadDays;
  const out: Reminder[] = [];

  for (const phase of contest.season) {
    const isRegistration = phase.phase === "registration";
    // A non-registration phase is only worth a reminder at its START; its end is
    // never the moment a reader must act. `isLivePhase` is imported rather than
    // re-listed so this cannot drift from the set `statusOf` uses.
    if (!isRegistration && !isLivePhase(phase)) continue;
    const date = isRegistration ? phase.end : phase.start;
    const day = dayNumber(date);
    if (!Number.isFinite(day)) continue;
    if (day < dayNumber(today) || day > horizon) continue;
    out.push({
      slug: contest.slug,
      kind: isRegistration ? "registration" : "start",
      phase: phase.phase,
      date,
      daysLeft: daysUntil(today, date),
      name: { zh: contest.name_zh, en: contest.name_en },
      short: { zh: contest.short_zh, en: contest.short_en },
      category: contest.category,
      officialUrl: contest.official_url,
      saved,
    });
  }
  return out;
}

export type ReminderOptions = {
  today: string;
  leadDays?: number;
  /** The reader's saved slugs. Omit/null to treat everything as unsaved. */
  favoriteSlugs?: readonly string[] | null;
  /** Restrict to saved contests. Applied BEFORE the limit, not after. */
  favoritesOnly?: boolean;
  limit?: number;
};

/**
 * The reminder list, soonest first.
 *
 * `favoritesOnly` filters before the limit on purpose. Filtering after would let
 * a reader's 200 saved-but-not-urgent contests push every urgent unsaved one off
 * the end — the exact inversion the preference is meant to avoid.
 */
export function upcomingReminders(
  contests: readonly Contest[],
  options: ReminderOptions,
): Reminder[] {
  const leadDays = clampLeadDays(options.leadDays ?? DEFAULT_LEAD_DAYS);
  const saved = new Set(options.favoriteSlugs ?? []);
  const limit = Math.max(0, options.limit ?? MAX_REMINDERS);

  const rows: Reminder[] = [];
  for (const contest of contests) {
    // `hidden` is a column on the store row, not on the public `Contest` shape;
    // the catalog handed to this function is normally already filtered, but an
    // Agent API caller may pass a raw list, so the flag is honoured if present.
    if ((contest as { hidden?: boolean }).hidden) continue;
    const isSaved = saved.has(contest.slug);
    if (options.favoritesOnly && !isSaved) continue;
    rows.push(...remindersForContest(contest, options.today, leadDays, isSaved));
  }

  rows.sort(
    (a, b) => a.daysLeft - b.daysLeft || a.slug.localeCompare(b.slug) || a.phase.localeCompare(b.phase),
  );
  return rows.slice(0, limit);
}

/** Contests a reminder row refers to, de-duplicated, in reminder order. */
export function reminderSlugs(reminders: readonly Reminder[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of reminders) {
    if (seen.has(row.slug)) continue;
    seen.add(row.slug);
    out.push(row.slug);
  }
  return out;
}

/** "今天截止 / 还剩 3 天 / 已开始" — the one line a reader acts on. */
export function deadlineLabel(reminder: Reminder, lang: Lang): string {
  const n = reminder.daysLeft;
  if (lang === "en") {
    if (n <= 0) return "today";
    if (n === 1) return "1 day left";
    return `${n} days left`;
  }
  if (n <= 0) return "今天截止";
  if (n === 1) return "还剩 1 天";
  return `还剩 ${n} 天`;
}

/**
 * Plain-text digest body for the email path.
 *
 * Returns an empty string when there is nothing to say, and the caller must NOT
 * mail an empty digest — a "no deadlines" email teaches people to ignore the
 * sender, which is the same failure mode as mailing weekly.
 */
export function digestText(
  reminders: readonly Reminder[],
  lang: Lang,
  siteUrl: string,
): string {
  if (reminders.length === 0) return "";
  const lines: string[] = [];
  const zh = lang === "zh";
  lines.push(zh ? "赛图 · 即将截止的赛程" : "Contest Atlas · upcoming deadlines");
  lines.push("");
  for (const row of reminders) {
    const name = zh ? row.name.zh : row.name.en;
    const what = zh
      ? row.kind === "registration"
        ? "报名截止"
        : "开赛"
      : row.kind === "registration"
        ? "sign-up closes"
        : "starts";
    lines.push(`· ${name} — ${what} ${row.date}（${deadlineLabel(row, lang)}）`);
  }
  lines.push("");
  lines.push(siteUrl);
  return lines.join("\n");
}
