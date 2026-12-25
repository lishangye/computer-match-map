// Relative imports, not `@/`: reached by `node --test` through
// `sources.test.ts`, and bare node cannot resolve the path alias. Same reason
// `trust.ts` and `contest.ts` do it.
import { formatDay, parseUpdatedAt, todayISO } from "./contest.ts";
import { SLUG_RE } from "./slug.ts";
import type { Lang } from "../data/types.ts";
import type { Dict } from "../i18n/dictionary.ts";

/** The eight dictionary keys a kind label needs — narrower than the whole `Dict`,
 * so a caller cannot accidentally couple this to unrelated copy. */
export type SourceKindLabelKey =
  | "sourceOfficial"
  | "sourceRegistration"
  | "sourceSchedule"
  | "sourceRules"
  | "sourceResults"
  | "sourceArchive"
  | "sourceAggregator"
  | "sourceOther";

/**
 * Where a contest's facts come from, and how much each source can be trusted.
 *
 * The catalog used to carry `official_url` plus an `extra_links` array: a URL and a
 * label, nothing more. That shape cannot separate the organizer's own page from a
 * third-party calendar that will be stale the moment the organizer moves, and it
 * cannot say when a human last opened any particular link — the contest-level
 * `verified_at` answers a different question ("did somebody look at this contest"),
 * and three contests share one domain, so a per-contest stamp says nothing about any
 * one link.
 *
 * The rule everything here follows: **never substitute a value for a missing one.**
 * `checked_at` is null until somebody really opened the link, and that renders as
 * "未核对", not as "today" or as the contest's write time. A source that has never
 * been looked at and one that was looked at this morning must not be able to render
 * the same.
 */

export const SOURCE_KINDS = [
  "official",
  "registration",
  "schedule",
  "rules",
  "results",
  "archive",
  "aggregator",
  "other",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Display order on the detail page: the authoritative link first, noise last. */
export const SOURCE_KIND_ORDER: readonly SourceKind[] = [
  "official",
  "registration",
  "schedule",
  "rules",
  "results",
  "archive",
  "aggregator",
  "other",
];

/**
 * Kinds published by the contest's own organizers.
 *
 * `aggregator` is the one that matters: it is a real, useful page (a calendar
 * aggregator is often *better* than the organizer's), but it is not authoritative,
 * and a reader deciding whether to trust a date needs to see that. Everything that
 * is not first-party is not first-party — an unknown kind counts as not first-party
 * rather than optimistically counting as official.
 */
const FIRST_PARTY: ReadonlySet<string> = new Set([
  "official",
  "registration",
  "schedule",
  "rules",
  "results",
  "archive",
]);

export function isFirstParty(kind: string): boolean {
  return FIRST_PARTY.has(kind);
}

/** A link nobody has opened in this long is offered for a re-check, not failed. */
export const SOURCE_STALE_AFTER_DAYS = 180;

/**
 * The same age arithmetic as `sourceState`, in SQL.
 *
 * The console filters stale rows in the database, so this expression and
 * `sourceState` have to be one definition. If they are not, a row can be listed
 * under the "stale" filter and then render as "fresh" on the row it just found.
 *
 * **The operand order is the whole content of this function.** It is today MINUS
 * checked, so a link from last month is `+30` and a link from tomorrow is
 * negative. Written the other way round — checked minus today, which reads just as
 * naturally — every age is negative, `age > 180` is never true, and no source is
 * ever stale. Nothing errors. The stale filter silently returns nothing forever
 * and the JS side keeps disagreeing with it. The unit test below pins the order
 * for exactly that reason.
 */
export function sourceAgeDaysSql(alias: string): string {
  return `((now() at time zone 'Asia/Shanghai')::date - (${alias}.checked_at at time zone 'Asia/Shanghai')::date)`;
}

export type SourceState = "fresh" | "stale" | "unchecked" | "broken";

/** Worst-wins ordering, so a set of sources has one honest summary state. */
const STATE_SEVERITY: Record<SourceState, number> = {
  fresh: 0,
  stale: 1,
  unchecked: 2,
  broken: 3,
};

export type SourceRow = {
  id: number;
  contestSlug: string;
  kind: string;
  labelZh: string;
  labelEn: string;
  href: string;
  /** Calendar day a human last confirmed this link, or null. */
  checkedAt: string | null;
  broken: boolean;
  noteZh: string;
  noteEn: string;
  sortOrder: number;
};

export type FieldError = { field: string; message: string };

export class SourceInputError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "SourceInputError";
    this.field = field;
  }
}

const MAX_HREF_LENGTH = 500;
const MAX_LABEL_LENGTH = 80;
const MAX_NOTE_LENGTH = 400;

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Validate a source row coming from the console or the Agent API.
 *
 * The href rule is the security-relevant one: these are rendered as anchors, so a
 * `javascript:` or `data:` href editable from the console is stored XSS. The season
 * editor already refuses those for `extra_links`; the same rule moves here with the
 * links.
 */
export type SourceInput = {
  id?: number;
  contestSlug: string;
  kind: SourceKind;
  labelZh: string;
  labelEn: string;
  href: string;
  broken: boolean;
  /** Stamp `checked_at = now()` on save. */
  checked: boolean;
  noteZh: string;
  noteEn: string;
  sortOrder: number;
};

export function parseSourceInput(raw: unknown): SourceInput {
  if (!raw || typeof raw !== "object") throw new SourceInputError("href", "输入无效 / Bad input");
  const input = raw as Record<string, unknown>;

  const slug = clip(input.contestSlug, 64);
  if (!SLUG_RE.test(slug)) throw new SourceInputError("contestSlug", "赛事标识无效 / Unknown contest");

  const href = clip(input.href, MAX_HREF_LENGTH);
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    throw new SourceInputError("href", "链接格式不正确 / Not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SourceInputError("href", "只支持 http / https 链接 / Only http and https links are allowed");
  }

  // An unknown kind becomes `other`, which means "not classified" — that is a fact
  // the console can show, whereas inventing `official` would be a trust claim nobody
  // made. Rejecting instead would turn a stale client into a 500.
  const kind = (SOURCE_KINDS as readonly string[]).includes(input.kind as string)
    ? (input.kind as SourceKind)
    : "other";

  const id = input.id === undefined || input.id === null ? undefined : Number(input.id);
  if (id !== undefined && (!Number.isInteger(id) || id < 1)) {
    throw new SourceInputError("id", "编号无效 / Bad source id");
  }

  const sortOrder = Number(input.sortOrder);
  return {
    id,
    contestSlug: slug,
    kind,
    labelZh: clip(input.labelZh, MAX_LABEL_LENGTH),
    labelEn: clip(input.labelEn, MAX_LABEL_LENGTH),
    href: parsed.toString(),
    broken: input.broken === true,
    checked: input.checked === true,
    noteZh: clip(input.noteZh, MAX_NOTE_LENGTH),
    noteEn: clip(input.noteEn, MAX_NOTE_LENGTH),
    sortOrder: Number.isFinite(sortOrder) ? Math.max(0, Math.min(999, Math.round(sortOrder))) : 0,
  };
}

/** A `timestamptz`-shaped string to its Asia/Shanghai calendar day, or null. */
function stampToDay(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const when = parseUpdatedAt(value);
  if (!when) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(when);
}

/**
 * How much this one link can be trusted.
 *
 * `broken` wins over everything: a link that has moved is not a link that needs
 * re-checking, and rendering it as merely "stale" would keep inviting readers to
 * click it.
 *
 * `unchecked` is deliberately not folded into `stale`. "Nobody ever opened this" and
 * "somebody opened this a year ago" are different situations, and the first is the
 * more common one on this site — the backfill marks every pre-existing link as
 * unchecked, because nobody has looked at them *in this system*.
 */
export function sourceState(
  source: { checkedAt?: string | null; broken?: boolean },
  today: string = todayISO(),
  staleAfterDays: number = SOURCE_STALE_AFTER_DAYS,
): SourceState {
  if (source.broken) return "broken";
  const day = stampToDay(source.checkedAt);
  if (!day) return "unchecked";
  const age = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000,
  );
  return age > staleAfterDays ? "stale" : "fresh";
}

export type SourceCoverage = {
  total: number;
  /** Sources published by the organizers themselves. */
  firstParty: number;
  /** Third-party sources. Real, useful, and not authoritative. */
  thirdParty: number;
  unchecked: number;
  stale: number;
  broken: number;
  /** Worst state across the set. */
  state: SourceState;
};

const EMPTY_COVERAGE: SourceCoverage = {
  total: 0,
  firstParty: 0,
  thirdParty: 0,
  unchecked: 0,
  stale: 0,
  broken: 0,
  state: "fresh",
};

/**
 * Summarise one contest's sources.
 *
 * `state` for an empty set is `fresh` rather than `broken`: a contest with no
 * registered sources has not *broken* anything, and the console's "needs attention"
 * query asks a different question for that case (see `lacksFirstPartySource`).
 */
export function sourceCoverage(
  sources: readonly { kind: string; checkedAt?: string | null; broken?: boolean }[],
  today: string = todayISO(),
  staleAfterDays: number = SOURCE_STALE_AFTER_DAYS,
): SourceCoverage {
  if (sources.length === 0) return { ...EMPTY_COVERAGE };
  const out: SourceCoverage = { ...EMPTY_COVERAGE, total: sources.length, state: "fresh" };
  for (const source of sources) {
    if (isFirstParty(source.kind)) out.firstParty += 1;
    else out.thirdParty += 1;
    const state = sourceState(source, today, staleAfterDays);
    if (state === "unchecked") out.unchecked += 1;
    if (state === "stale") out.stale += 1;
    if (state === "broken") out.broken += 1;
    if (STATE_SEVERITY[state] > STATE_SEVERITY[out.state]) out.state = state;
  }
  return out;
}

/**
 * A contest with no first-party source cannot have authoritative dates, whatever
 * its `verified_at` says. Kept separate from `coverage.state`, which describes the
 * links that *are* registered.
 */
export function lacksFirstPartySource(sources: readonly { kind: string }[]): boolean {
  return !sources.some((source) => isFirstParty(source.kind));
}

/** Sort for display: hand-ordered first, then by kind, then by id. */
export function sortSourcesForDisplay<T extends { kind: string; sortOrder: number; id: number }>(
  sources: readonly T[],
): T[] {
  return [...sources].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    const ka = SOURCE_KIND_ORDER.indexOf(a.kind as SourceKind);
    const kb = SOURCE_KIND_ORDER.indexOf(b.kind as SourceKind);
    if (ka !== kb) return (ka === -1 ? 99 : ka) - (kb === -1 ? 99 : kb);
    return a.id - b.id;
  });
}

/** What the public page renders. Declared here, not in the server module, so a
 * client component can type its props without pulling that module into the
 * browser graph. */
export type PublicSource = SourceRow & { state: SourceState; firstParty: boolean };

/** One kind and its links, in display order. */
export type SourceGroup = { kind: SourceKind | string; sources: PublicSource[] };

/**
 * Group by kind for the detail page, in `SOURCE_KIND_ORDER`.
 *
 * Empty groups are dropped rather than rendered as an empty heading, and the order
 * puts the organizer's own page first and the aggregated calendars last — a reader
 * scanning for "where do these dates come from" should meet the authoritative page
 * before the convenient one.
 */
export function groupSourcesByKind(sources: readonly PublicSource[]): SourceGroup[] {
  const groups = new Map<string, PublicSource[]>();
  for (const source of sources) {
    const bucket = groups.get(source.kind);
    if (bucket) bucket.push(source);
    else groups.set(source.kind, [source]);
  }
  const rank = (kind: string) => {
    const index = SOURCE_KIND_ORDER.indexOf(kind as SourceKind);
    return index === -1 ? SOURCE_KIND_ORDER.length : index;
  };
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([kind, rows]) => ({ kind, sources: rows }));
}

/**
 * The dictionary label for a kind.
 *
 * Lives here rather than next to the components: a `.tsx` file that exports a
 * plain function alongside components breaks React Fast Refresh for everything in
 * it, and both the public list and the console need this one.
 */
export function sourceKindLabel(kind: string, t: Pick<Dict, SourceKindLabelKey>): string {
  const map: Record<SourceKind, string> = {
    official: t.sourceOfficial,
    registration: t.sourceRegistration,
    schedule: t.sourceSchedule,
    rules: t.sourceRules,
    results: t.sourceResults,
    archive: t.sourceArchive,
    aggregator: t.sourceAggregator,
    other: t.sourceOther,
  };
  // An unknown kind is a row written by a newer console than this one. It renders
  // as "unclassified" rather than vanishing or borrowing a trustworthy label.
  return map[kind as SourceKind] ?? t.sourceOther;
}

/** Host of a link without the `www.` prefix, or the input unchanged if unparseable. */
export function sourceHost(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, "");
  } catch {
    return href;
  }
}

/**
 * What to print on the link.
 *
 * Falls back rather than rendering nothing: a row with an empty label used to show
 * as a bare URL, which tells a reader nothing about what the page is. The order is
 * this language, then the other one, then the host — a label in the wrong language
 * is still a label, and a host is still a name.
 */
export function sourceDisplayLabel(
  source: { labelZh?: string; labelEn?: string; href: string },
  lang: Lang,
): string {
  const own = (lang === "zh" ? source.labelZh : source.labelEn)?.trim();
  if (own) return own;
  const other = (lang === "zh" ? source.labelEn : source.labelZh)?.trim();
  if (other) return other;
  return sourceHost(source.href);
}

export { stampToDay, formatDay };
