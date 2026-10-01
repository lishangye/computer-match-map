/**
 * Batch-edit payloads for the contest console.
 *
 * With 18 contests a row-at-a-time editor is fine. It stops being fine the
 * moment a season is over and fifty contests need `hidden` set at once, which
 * is exactly when doing it by hand is most error-prone.
 *
 * Validation is kept here as a pure function for the same reason as the season
 * editor: a batch write that half-applies is much worse than one that refuses,
 * so the rules get tested directly instead of only through the UI.
 */
// `slug.ts`, not `contests-store.server` — this module is imported by the
// browser-side console page, and it is exercised by `node --test`, which
// cannot resolve the `@/` alias.
import { SLUG_RE } from "../slug.ts";

/** A batch never touches more than this many rows in one request. */
export const MAX_BATCH_SIZE = 100;

export type BulkChange = {
  /** `undefined` means "leave alone" — distinct from `false`. */
  hidden?: boolean;
  featured?: boolean;
  popularity?: number;
};

export type BulkPlan = {
  slugs: string[];
  change: Required<Pick<BulkChange, never>> & BulkChange;
};

/** Fills in the fields a plain form post drops when a checkbox is unticked. */
function bool(value: unknown): boolean | undefined {
  if (value === true) return true;
  if (value === false) return false;
  return undefined;
}

export function clampPopularity(value: unknown): number {
  const n = typeof value === "string" ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.min(Math.max(Math.round(n), 0), 100);
}

/**
 * Validate a batch request.
 *
 * Throws on: an empty selection, a non-array or oversized `slugs`, a malformed
 * slug, a `popularity` outside 0–100, and a change set that would touch
 * nothing. The last one matters most — "apply 0 changes to 40 contests" looks
 * like success in the UI and does nothing at all.
 */
export function planBulk(input: unknown): BulkPlan {
  if (!input || typeof input !== "object") throw new Error("Bad input");
  const raw = input as { slugs?: unknown; hidden?: unknown; featured?: unknown; popularity?: unknown };

  if (!Array.isArray(raw.slugs)) throw new Error("请先选择要操作的赛事");
  if (raw.slugs.length === 0) throw new Error("请先选择要操作的赛事");
  if (raw.slugs.length > MAX_BATCH_SIZE) {
    throw new Error(`一次最多操作 ${MAX_BATCH_SIZE} 场，已选 ${raw.slugs.length} 场`);
  }

  const slugs: string[] = [];
  for (const entry of raw.slugs) {
    if (typeof entry !== "string") throw new Error("Bad input");
    const slug = entry.trim().toLowerCase();
    if (!SLUG_RE.test(slug)) throw new Error(`非法的赛事标识：${entry}`);
    if (!slugs.includes(slug)) slugs.push(slug);
  }

  const change: BulkChange = {};
  const hidden = bool(raw.hidden);
  const featured = bool(raw.featured);
  if (hidden !== undefined) change.hidden = hidden;
  if (featured !== undefined) change.featured = featured;

  if (raw.popularity !== undefined && raw.popularity !== null && raw.popularity !== "") {
    const n = typeof raw.popularity === "string" ? Number(raw.popularity) : raw.popularity;
    if (typeof n !== "number" || !Number.isFinite(n)) throw new Error("热度必须是 0–100 的数字");
    if (n < 0 || n > 100) throw new Error("热度必须在 0–100 之间");
    change.popularity = clampPopularity(n);
  }

  if (Object.keys(change).length === 0) {
    throw new Error("没有勾选任何要修改的属性");
  }
  return { slugs, change };
}
