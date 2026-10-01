-- Admin console completion: notice editing, list pagination, and removal of the
-- legacy override table.
--
-- 1. `notices.updated_at` — notices became editable, so "when was this last
--    touched" stopped being the same question as "when was this published".
--    Backfilled from `created_at` so pre-existing rows read as never-edited.
--
-- 2. Indexes for the queries the paged lists now run. `favorites(contest_slug)`
--    in particular: the console aggregates favorite counts per contest on every
--    load of the contest list, and the primary key `(user_id, contest_slug)`
--    cannot serve that grouping.
--
-- 3. `contest_overrides` is dropped. It was superseded by the `contests` table
--    carrying `hidden` / `note_zh` / `note_en` directly — the admin write path
--    (`consoleUpsertContestOverride`) already goes to `contests`, and the only
--    remaining read of this table was the one-time legacy merge inside
--    `ensureSeeded`. Keeping a table whose name implies an override mechanism
--    that no longer exists is worse than removing it: the next reader assumes
--    two sources of truth and looks for the one that is not wired up.
--    Direction of authority is `contests`, so no data is copied forward.

alter table notices add column if not exists updated_at timestamptz;

update notices set updated_at = created_at where updated_at is null;

alter table notices alter column updated_at set default now();

create index if not exists favorites_contest_slug_idx on favorites (contest_slug);

create index if not exists agent_webhook_deliveries_created_at_idx
  on agent_webhook_deliveries (created_at desc);

drop table if exists contest_overrides;
