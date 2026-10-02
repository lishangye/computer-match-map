-- Information-source registry.
--
-- The catalog records where a contest's facts come from, but it recorded them as
-- `official_url` plus an undifferentiated `extra_links` array: a URL and a label,
-- nothing else. That shape cannot answer the three questions that actually come up
--
--   * is this the organizer's own page, or a third-party aggregator that will be
--     wrong the moment the organizer moves?
--   * when did a human last open it and confirm the dates?
--   * did it move? (This site already has a "站点迁站" notice, so things do.)
--
-- A contest-level `verified_at` cannot answer any of them. It says "somebody looked
-- at this contest", not "somebody looked at *this page*", and `official_url` is
-- frequently the same domain for several contests (three of them point at noi.cn),
-- so a per-contest stamp says nothing about any particular link.
--
-- So links become rows. `kind` separates first-party from aggregated, `checked_at`
-- is per link rather than per contest, and `broken` records a move or a 404 without
-- deleting the row -- the old address is exactly what a reader who has it bookmarked
-- is going to try, and a moved site usually still explains itself there.

create table if not exists contest_sources (
  id bigserial primary key,
  contest_slug text not null references contests (slug) on delete cascade,
  -- A closed set, and the values must stay in step with `SOURCE_KINDS` in
  -- src/lib/sources.ts -- the two are checked against each other by
  -- sources.test.ts, because a backfill that writes a value the constraint rejects
  -- takes down every `getSql()` in the app rather than one row.
  kind text not null default 'other',
  label_zh text not null default '',
  label_en text not null default '',
  href text not null,
  -- When a human last opened this link and confirmed what it says. Null = never,
  -- and it renders as "未核对" rather than borrowing the contest's write time.
  checked_at timestamptz,
  -- Recorded broken/moved by hand. Kept as a flag, not a delete: see the header.
  broken boolean not null default false,
  note_zh text not null default '',
  note_en text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contest_slug, href),
  constraint contest_sources_kind_check
    check (kind in ('official', 'registration', 'schedule', 'rules', 'results', 'archive', 'aggregator', 'other')),
  -- These render as anchors, so a `javascript:` or `data:` href in here is stored
  -- XSS. `parseSourceInput` already refuses those, and the season editor refuses
  -- them for `extra_links`; this is the third layer, for any write that reaches the
  -- table without going through the validator (a hand-edited row, a future import).
  constraint contest_sources_href_check
    check (href ~* '^https?://')
);

-- The console's default view: everything for one contest, ordered by hand then kind.
create index if not exists contest_sources_slug_idx on contest_sources (contest_slug, sort_order, id);
-- "Which sources have nobody looked at", without scanning the table.
create index if not exists contest_sources_checked_at_idx on contest_sources (checked_at);
create index if not exists contest_sources_broken_idx on contest_sources (broken) where broken;

-- ---------------------------------------------------------------------------
-- Backfill from what is already stored.
--
-- This covers an existing database, which is the case this migration is for. It is
-- NOT enough on its own: migrations run inside `getSql()`, and the catalog is
-- seeded *after* that, so on a fresh database this statement sees an empty
-- `contests`, inserts nothing, and is recorded in `_migrations` as applied. The
-- runtime half of the backfill is `ensureContestSources` in
-- src/lib/sources-backfill.server.ts, called from the contest write path.
--
-- `official_url` becomes an `official` row. `extra_links` become `other`, which
-- means "registered, not classified" -- deliberately not a guess. Their labels are
-- things like "赛事日历聚合" and "报名站", and inferring a kind from a hand-written
-- label would be inventing exactly the first-party/third-party distinction the
-- table exists to keep honest. They get reclassified in the console, which is a
-- minute of work and a judgement somebody actually made.
--
-- `on conflict (contest_slug, href) do nothing` keeps this idempotent, so
-- re-running it against a populated table adds nothing. Both selects also skip a
-- link that is not http(s): the `contest_sources_href_check` above would reject the
-- whole file for one bad stored value, and a migration that cannot apply is worse
-- than a link that is not registered.
-- ---------------------------------------------------------------------------

insert into contest_sources (contest_slug, kind, label_zh, label_en, href, sort_order)
select c.slug,
       'official',
       '官方网站',
       'Official site',
       btrim(c.payload ->> 'official_url'),
       0
from contests c
where nullif(btrim(c.payload ->> 'official_url'), '') ~* '^https?://'
on conflict (contest_slug, href) do nothing;

-- `ord` rather than `ord - 1`: the official row already sits at 0, and starting the
-- extra links at 1 keeps the backfilled order readable in the console instead of
-- leaving a tie that only the kind tiebreak resolves.
insert into contest_sources (contest_slug, kind, label_zh, label_en, href, sort_order)
select c.slug,
       'other',
       coalesce(l.elem ->> 'label_zh', ''),
       coalesce(l.elem ->> 'label_en', ''),
       btrim(l.elem ->> 'href'),
       l.ord::int
from contests c
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(c.payload -> 'extra_links') = 'array' then c.payload -> 'extra_links'
    else '[]'::jsonb
  end
) with ordinality as l(elem, ord)
where nullif(btrim(l.elem ->> 'href'), '') ~* '^https?://'
on conflict (contest_slug, href) do nothing;
