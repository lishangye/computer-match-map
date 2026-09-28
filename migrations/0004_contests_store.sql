-- Contests document store + admin API tokens for Agent API.
-- Seeded from src/data/contests.ts when empty (see contests-store.server.ts).
-- contest_overrides remains for backward compat; new UI writes contests.hidden / note_*.

create table if not exists contests (
  id text primary key,
  slug text unique not null,
  category text not null,
  audience text not null,
  featured boolean not null default false,
  popularity int not null default 0,
  periodic boolean not null default false,
  hidden boolean not null default false,
  note_zh text not null default '',
  note_en text not null default '',
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

create index if not exists contests_slug_idx on contests (slug);
create index if not exists contests_category_idx on contests (category);
create index if not exists contests_audience_idx on contests (audience);
create index if not exists contests_featured_idx on contests (featured);
create index if not exists contests_hidden_idx on contests (hidden);
create index if not exists contests_popularity_idx on contests (popularity desc);

create table if not exists admin_api_tokens (
  id text primary key,
  name text not null,
  token_prefix text not null,
  token_hash text not null unique,
  scopes text not null default 'contests:read,contests:write',
  webhook_url text,
  created_by text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists admin_api_tokens_hash_idx on admin_api_tokens (token_hash);
create index if not exists admin_api_tokens_created_at_idx on admin_api_tokens (created_at desc);
