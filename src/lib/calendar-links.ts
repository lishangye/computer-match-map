// Relative imports, not `@/`: this module is exercised by `node --test` via
// `calendar-links.test.ts`, and bare node cannot resolve the path alias.
import type { Contest, Lang, PhaseKey } from "../data/types.ts";
import { icsTimingFor, nextActionablePhase } from "./contest.ts";

/**
 * Calendar subscription and one-off event links.
 *
 * Pure URL builders, not JSX: the same links appear in the homepage subscribe
 * bar, the calendar page's subscribe card and a contest detail page, and they
 * are easy to get subtly wrong (encoding `webcal://`, including `?lang=en`
 * where the endpoint default is already English, or using an inclusive end date
 * where Google expects an exclusive one). Encoding the rules here makes them
 * testable.
 */
export type FeedLinkOptions = {
  /** Restrict the feed to one contest. */
  slug?: string;
  year?: number;
  month?: number;
};

export type FeedLinks = {
  /** Direct `.ics` URL; absolute when an origin is supplied. */
  ics: string;
  google: string;
  apple: string;
  outlook: string;
};

/** `/api/ics` path matching the endpoint's defaults: bare for English. */
export function feedPath(lang: Lang, opts: FeedLinkOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.slug) params.set("contest", opts.slug);
  if (opts.year !== undefined) params.set("year", String(opts.year));
  if (opts.month !== undefined) params.set("month", String(opts.month));
  if (lang === "zh") params.set("lang", "zh");
  const query = params.toString();
  return `/api/ics${query ? `?${query}` : ""}`;
}

export function buildIcsUrl(
  origin: string,
  lang: Lang,
  opts: FeedLinkOptions = {},
): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}${feedPath(lang, opts)}`;
}

export function buildFeedLinks(opts: {
  origin: string;
  lang: Lang;
  /** Calendar display name for Outlook. */
  name?: string;
  slug?: string;
  year?: number;
  month?: number;
}): FeedLinks {
  const ics = buildIcsUrl(opts.origin, opts.lang, {
    slug: opts.slug,
    year: opts.year,
    month: opts.month,
  });
  const apple = ics.startsWith("http://") || ics.startsWith("https://")
    ? ics.replace(/^https?:\/\//, "webcal://")
    : `webcal:${ics}`;
  const name = opts.name ?? "Contest Atlas";
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(ics)}`;
  const outlook = `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(ics)}&name=${encodeURIComponent(name)}`;
  return { ics, google, apple, outlook };
}

function compactDate(iso: string): string {
  return iso.replaceAll("-", "");
}

/**
 * One-off Google Calendar event for the next actionable phase.
 *
 * `dates` uses Google's all-day format `YYYYMMDD/YYYYMMDD`, where the end date
 * is exclusive — the same +1 day rule `buildIcs` applies to ICS `DTEND`.
 */
export function buildContestGoogleEventUrl(opts: {
  contest: Pick<
    Contest,
    | "name_zh"
    | "name_en"
    | "short_zh"
    | "short_en"
    | "official_url"
    | "periodic"
    | "season"
  >;
  lang: Lang;
  phaseLabel: (phase: PhaseKey) => string;
  today?: string;
}): string | null {
  const phase = nextActionablePhase(opts.contest, opts.today);
  if (!phase) return null;
  const timing = icsTimingFor(phase);
  if (!timing) return null;
  const name = opts.lang === "zh" ? opts.contest.name_zh : opts.contest.name_en;
  const short = opts.lang === "zh" ? opts.contest.short_zh : opts.contest.short_en;
  const label = opts.phaseLabel(phase.phase);
  const marker =
    timing.kind === "instant" && timing.side !== "equal"
      ? timing.side === "end"
        ? opts.lang === "zh" ? " · 截止" : " · Deadline"
        : opts.lang === "zh" ? " · 开始" : " · Starts"
      : "";
  const note = opts.lang === "zh" ? phase.note_zh : phase.note_en;
  const details = [note, opts.contest.official_url].filter(Boolean).join("\n");
  const dates = timing.kind === "timed"
    ? `${timing.start}/${timing.end}`
    : timing.kind === "instant"
      ? `${timing.start}/${timing.start}`
      : `${compactDate(timing.start)}/${compactDate(timing.endExclusive)}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${short || name} · ${label}${marker}`,
    dates,
    details,
    location: opts.contest.official_url,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
