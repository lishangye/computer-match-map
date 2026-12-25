-- Personal ICS subscriptions + scheduled multi-channel DDL reminders.
--
-- 1. Personal calendar token on `reminder_preferences`. A signed-in reader who
--    saved a few contests should not have to subscribe to the whole catalog.
--    Only the SHA-256 hash + a short prefix are stored; the raw token is
--    returned once on generation/rotation so a database read cannot mint a
--    working subscription URL. Rotating overwrites the hash, revoking clears
--    it, and `/api/ics?token=...` looks the hash up.
--
-- 2. Optional outbound reminder channels on the same preference row. A reader
--    can point `webhook_url` at a generic JSON receiver, Bark, Feishu, or a
--    Telegram bot (`telegram_chat_id` selects the chat). The channel column is
--    a closed set; URL validation happens on save and again before every send.
--
-- 3. `reminder_deliveries` is the dispatch ledger. One row per
--    (user, contest, phase, target date, channel) and a unique constraint over
--    exactly those five columns makes repeated or concurrent dispatcher runs
--    idempotent: a deadline that has already been sent is never sent again.

alter table reminder_preferences add column if not exists ics_token_hash text;
alter table reminder_preferences add column if not exists ics_token_prefix text;
alter table reminder_preferences add column if not exists ics_token_created_at timestamptz;

alter table reminder_preferences add column if not exists webhook_url text;
alter table reminder_preferences add column if not exists webhook_channel text;
alter table reminder_preferences add column if not exists telegram_chat_id text;

alter table reminder_preferences drop constraint if exists reminder_preferences_webhook_channel_check;
alter table reminder_preferences add constraint reminder_preferences_webhook_channel_check
  check (webhook_channel is null or webhook_channel in ('generic', 'bark', 'feishu', 'telegram'));

create unique index if not exists reminder_preferences_ics_token_hash_idx
  on reminder_preferences (ics_token_hash)
  where ics_token_hash is not null;

create table if not exists reminder_deliveries (
  id bigserial primary key,
  user_id text not null references "user" ("id") on delete cascade,
  contest_slug text not null,
  phase_key text not null,
  target_date date not null,
  channel text not null,
  delivered boolean not null default true,
  error text,
  created_at timestamptz not null default now(),
  constraint reminder_deliveries_channel_check
    check (channel in ('mail', 'generic', 'bark', 'feishu', 'telegram')),
  constraint reminder_deliveries_unique
    unique (user_id, contest_slug, phase_key, target_date, channel)
);

create index if not exists reminder_deliveries_user_idx
  on reminder_deliveries (user_id, created_at desc);
create index if not exists reminder_deliveries_created_at_idx
  on reminder_deliveries (created_at desc);
