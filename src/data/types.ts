// The closed value sets live in `enums.ts` as runtime arrays so tests can
// assert against the real list instead of a hand-typed duplicate. The unions
// below are derived from them, so adding a category here is a single edit.
import type {
  AUDIENCES as _AUDIENCES,
  CATEGORIES as _CATEGORIES,
  CONTEST_STATUSES as _CONTEST_STATUSES,
  PHASE_KEYS as _PHASE_KEYS,
  TEAM_FORMATS as _TEAM_FORMATS,
  VENUE_FORMATS as _VENUE_FORMATS,
} from "./enums.ts";

export type Lang = "zh" | "en";

export type Category = (typeof _CATEGORIES)[number];

export type Audience = (typeof _AUDIENCES)[number];

export type TeamFormat = (typeof _TEAM_FORMATS)[number];

export type VenueFormat = (typeof _VENUE_FORMATS)[number];

export type PhaseKey = (typeof _PHASE_KEYS)[number];

export type ContestStatus = (typeof _CONTEST_STATUSES)[number];

export type SeasonPhase = {
  year: number;
  phase: PhaseKey;
  /**
   * Inclusive calendar day, `YYYY-MM-DD`. When a write carried a clock time,
   * this is the Asia/Shanghai calendar day of that instant — not the UTC day.
   */
  start: string;
  end: string;
  note_zh: string;
  note_en: string;
  /**
   * Optional `HH:mm` in Asia/Shanghai. Absent means the phase is date-only.
   * These are never inferred from `note_zh` / `note_en`.
   */
  start_time?: string;
  end_time?: string;
  /**
   * Optional persistent upstream contest/phase identifier (for example
   * `abc492` or an official round/event id). Calendar UIDs prefer this over
   * dates or array positions so reschedules and reordering keep the same
   * event in subscribers' calendars.
   */
  event_id?: string;
};

export type ExtraLink = {
  label_zh: string;
  label_en: string;
  href: string;
};

export type Contest = {
  id: string;
  slug: string;
  name_zh: string;
  name_en: string;
  short_zh: string;
  short_en: string;
  category: Category;
  audience: Audience;
  format: {
    team: TeamFormat;
    venue: VenueFormat;
  };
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
  /** Verified total cash prize pool in USD, when the awards explicitly state one. */
  prize_usd?: number;
  tags: string[];
  /**
   * When this record was last written (`contests.updated_at`), ISO-ish. Runtime
   * metadata added by `toPublicContest` — it is NOT part of the persisted
   * `payload` jsonb and not part of the hand-written seed, so `undefined` is
   * normal and must render as "unknown", never as "today".
   */
  updatedAt?: string;
  /**
   * When a human last checked this record against the official site
   * (`contests.verified_at`). Deliberately NOT the same field as `updatedAt`:
   * re-checking and confirming nothing changed leaves `updated_at` untouched, so
   * a carefully verified record and one nobody ever opened are indistinguishable
   * if only the write time is known. `undefined` means never verified and must
   * render as "未核对", never as a date.
   */
  verifiedAt?: string;
};

/**
 * `relevance` is only offered while a query is active; without terms every
 * contest scores 0, so it is not a meaningful order on its own.
 */
export type SortKey = "start" | "deadline" | "prize" | "hot" | "relevance";

export type ContestQuery = {
  q?: string;
  category?: string;
  audience?: string;
  team?: string;
  venue?: string;
  status?: string;
  month?: number;
  year?: number;
  /** Minimum structured cash prize in USD. */
  minPrize?: number;
  /** Only contests with an actionable deadline in 0..closingDays days. */
  closingDays?: number;
  sort?: SortKey;
  saved?: boolean;
  lang?: Lang;
};
