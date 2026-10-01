-- User agency + notification: the five tables/columns that turn a read-only
-- account and a manually-maintained catalog into one the reader can act on.
--
-- 1. `contests.verified_at` — the single most load-bearing addition. `updated_at`
--    answers "when was this row last written", which is NOT "did a human check
--    the dates against the official site". Re-checking a contest and confirming
--    nothing changed leaves `updated_at` untouched, so a record that was
--    carefully verified two months ago and one that was never opened look
--    identical to a reader. `verified_at` is written only by an explicit
--    "mark as verified" action, so the public page can distinguish
--    "核对过" from "可能已过期". Nullable: a null means never verified, and the
--    UI says "未核对" rather than inventing a date.
--
-- 2. `notices` lifecycle — `active` / `expires_at` / `pinned` / `severity`.
--    Notices previously rendered unconditionally forever, so a one-off warning
--    ("站点迁移中") stayed on the home page until someone remembered to delete
--    it. `expires_at` is the intended fix and `active` is the manual override,
--    because a deadline computed in advance is exactly the thing that needs to be
--    adjustable when the situation changes. `pinned` and `severity` are what
--    make the remaining notices scannable once they stop accumulating.
--
-- 3. `reminder_preferences` — one row per user, created on first read. The site
--    promises "don't miss a registration deadline" and the only mechanism was a
--    manually-subscribed calendar, so the default has to live somewhere.
--
-- 4. `feedback` — the correction channel. 18 contests and 36 phases are typed by
--    hand from official sites; without a way to say "this date is wrong" the only
--    correction path is for the reader to already know the right answer and email
--    the operator. `user_id` is nullable so an anonymous reader can report too;
--    `contact` is free text and optional, so a correction never requires an
--    account.
--
-- 5. `admin_api_tokens.user_id` — binds a token to one user so the personal
--    endpoints (favorites, notes) can be reached by an agent. Unbound tokens keep
--    working for everything that is not user-scoped; the personal endpoints
--    return 403 rather than acting on an arbitrary user supplied per request.

alter table contests add column if not exists verified_at timestamptz;
alter table contests add column if not exists verified_by text;

create index if not exists contests_verified_at_idx on contests (verified_at desc);

alter table notices add column if not exists active boolean not null default true;
alter table notices add column if not exists pinned boolean not null default false;
alter table notices add column if not exists severity text not null default 'info';
alter table notices add column if not exists expires_at timestamptz;

-- Severity is a closed set; the renderer maps unknown values to "info" anyway,
-- but the check makes a typo fail at the write instead of at the read.
alter table notices drop constraint if exists notices_severity_check;
alter table notices add constraint notices_severity_check
  check (severity in ('info', 'warning', 'critical'));

create index if not exists notices_active_idx on notices (active, pinned desc, created_at desc);
create index if not exists notices_expires_at_idx on notices (expires_at);

create table if not exists reminder_preferences (
  user_id text primary key references "user" ("id") on delete cascade,
  enabled boolean not null default true,
  lead_days int not null default 14,
  favorites_only boolean not null default true,
  email_digest boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint reminder_preferences_lead_days_check check (lead_days between 1 and 90)
);

create table if not exists feedback (
  id bigserial primary key,
  user_id text references "user" ("id") on delete set null,
  kind text not null default 'correction',
  contest_slug text,
  body text not null,
  contact text,
  status text not null default 'new',
  resolution text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint feedback_kind_check check (kind in ('correction', 'question', 'bug', 'other')),
  constraint feedback_status_check check (status in ('new', 'ack', 'resolved', 'rejected'))
);

create index if not exists feedback_status_idx on feedback (status, created_at desc);
create index if not exists feedback_contest_slug_idx on feedback (contest_slug);
create index if not exists feedback_user_id_idx on feedback (user_id);

alter table admin_api_tokens add column if not exists user_id text references "user" ("id") on delete cascade;

create index if not exists admin_api_tokens_user_id_idx on admin_api_tokens (user_id);
