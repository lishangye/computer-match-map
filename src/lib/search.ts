import type { Contest } from "@/data/types";

/**
 * Weighted multi-token search.
 *
 * The previous filter was `allFields.join(" ").includes(q)`. That had two
 * problems that are easy to feel and hard to see in the UI:
 *
 *   1. **It was a phrase match.** Typing "北京 大学生" (with a space) only hit a
 *      contest that happened to contain that exact byte sequence with exactly
 *      one space between the words — even when both halves were right there.
 *   2. **Every hit looked equally good.** A contest literally named after the
 *      query and one that merely mentions it in its summary sorted identically,
 *      so the sort dropdown had nothing useful to do while searching.
 *
 * So: split the query into tokens, require every token to hit (AND — all terms
 * must be present, narrowing the list), and score by the strongest field each
 * token landed in. AND rather than OR is the right default here because the
 * catalog is small and category is already a dedicated facet; OR would fill the
 * page with one-word noise on every keystroke.
 */

/** Characters that separate terms. Users paste these constantly from other sites. */
const SEPARATORS = /[\s,;:，；：、|/\\()（）[\]【】<>《》"'“”‘’—–-]+/;

/** What we do NOT want to search for: a query of only punctuation is a typo, not a filter. */
const hasContent = (token: string) => /[\p{L}\p{N}]/u.test(token);

/**
 * Split a raw query into lowercase tokens.
 *
 * CJK runs stay as single tokens — there is no segmenter here, so "北京" matches
 * as a substring of "北京市大学生电子设计竞赛", which is the behaviour people
 * expect from a catalog this size. Latin text splits on spaces as usual.
 */
export function tokenize(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .split(SEPARATORS)
    .map((token) => token.trim())
    .filter(hasContent);
  // A query made entirely of punctuation must not silently return nothing —
  // fall back to the raw string so it behaves like the old substring match.
  if (tokens.length === 0) {
    const raw = query.trim().toLowerCase();
    return raw ? [raw] : [];
  }
  return tokens;
}

type Field = { weight: number; text: string };

type Indexed = { fields: Field[]; all: string };

/**
 * The index is keyed by object identity, so a `Contest` parsed once is scored
 * cheaply for every keystroke without a second copy of the catalog. It also
 * means the cache can never go stale: a fresh object is a fresh index.
 */
const indexCache = new WeakMap<Contest, Indexed>();

function index(contest: Contest): Indexed {
  const cached = indexCache.get(contest);
  if (cached) return cached;

  const lower = (value: unknown) => String(value ?? "").toLowerCase();
  const fields: Field[] = [
    { weight: 12, text: [contest.name_zh, contest.name_en].map(lower).join(" ") },
    { weight: 8, text: [contest.short_zh, contest.short_en].map(lower).join(" ") },
    { weight: 6, text: contest.tags.map(lower).join(" ") },
    { weight: 5, text: [contest.organizer_zh, contest.organizer_en].map(lower).join(" ") },
    { weight: 4, text: [contest.category, contest.audience].map(lower).join(" ") },
    { weight: 3, text: [contest.summary_zh, contest.summary_en].map(lower).join(" ") },
    {
      weight: 2,
      text: [
        contest.focus_zh,
        contest.focus_en,
        contest.rules_zh,
        contest.rules_en,
        contest.awards_zh,
        contest.awards_en,
        contest.format?.team,
        contest.format?.venue,
      ]
        .map(lower)
        .join(" "),
    },
    {
      weight: 1,
      text: [contest.slug, contest.official_url, ...contest.sites_zh, ...contest.sites_en]
        .map(lower)
        .join(" "),
    },
  ];

  const built: Indexed = { fields, all: fields.map((field) => field.text).join(" ") };
  indexCache.set(contest, built);
  return built;
}

/**
 * Score one contest against pre-tokenized terms. Returns `0` when the contest
 * should be filtered out — which, per the AND rule, means *any* missing term.
 * Higher is a better match.
 */
export function relevance(contest: Contest, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const { fields } = index(contest);
  const nameText = fields[0]!.text;
  let total = 0;

  for (const token of tokens) {
    let best = 0;
    for (const field of fields) {
      const at = field.text.indexOf(token);
      if (at === -1) continue;

      let score = field.weight;
      // A query that opens the name is what the user meant almost every time.
      if (field.weight >= 8 && at === 0) score += 6;
      // Matching a whole short-name word ("ACM" in "acm icpc") beats "acm" hiding
      // inside a sentence.
      if (field.weight === 8 && field.text.split(" ").includes(token)) score += 4;
      if (score > best) best = score;
    }

    // AND: one term with nowhere to land disqualifies the whole contest.
    if (best === 0) return 0;
    total += best;
  }

  // "noip 2026" should beat "noip 某某杯 … 2026 报名" — when every term fits in
  // the name itself, the contest is really about the query.
  if (tokens.length > 1 && tokens.every((token) => nameText.includes(token))) total += 10;

  return total;
}

/** Tokenize + score in one call. `0` means "no match". */
export function searchScore(contest: Contest, query: string): number {
  return relevance(contest, tokenize(query));
}

/** Does this contest match at all? */
export function matchesQuery(contest: Contest, tokens: string[]): boolean {
  return tokens.length === 0 ? true : relevance(contest, tokens) > 0;
}
