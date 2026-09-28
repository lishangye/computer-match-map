export type Lang = "zh" | "en";

export type Category =
  | "oi"
  | "algorithm"
  | "ctf"
  | "systems"
  | "dev"
  | "online";

export type Audience = "middle" | "college" | "open";

export type TeamFormat = "individual" | "team" | "both";

export type VenueFormat = "online" | "onsite" | "hybrid";

export type PhaseKey =
  | "registration"
  | "prelim"
  | "regional"
  | "final"
  | "contest"
  | "workshop";

export type ContestStatus =
  | "upcoming"
  | "open"
  | "ongoing"
  | "ended"
  | "periodic";

export type SeasonPhase = {
  year: number;
  phase: PhaseKey;
  start: string;
  end: string;
  note_zh: string;
  note_en: string;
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
  tags: string[];
};

export type SortKey = "start" | "deadline" | "hot";

export type ContestQuery = {
  q?: string;
  category?: string;
  audience?: string;
  team?: string;
  venue?: string;
  status?: string;
  month?: number;
  year?: number;
  sort?: SortKey;
  saved?: boolean;
  lang?: Lang;
};
