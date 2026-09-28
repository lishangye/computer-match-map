create table if not exists profiles (
  user_id text primary key references "user" ("id") on delete cascade,
  role text not null default 'user',
  created_at timestamptz not null default now(),
  constraint profiles_role_check check (role in ('user', 'admin'))
);

create table if not exists favorites (
  user_id text not null references "user" ("id") on delete cascade,
  contest_slug text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, contest_slug)
);

create index if not exists favorites_user_id_idx on favorites (user_id);

create table if not exists contest_notes (
  user_id text not null references "user" ("id") on delete cascade,
  contest_slug text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, contest_slug)
);

create table if not exists notices (
  id serial primary key,
  title_zh text not null,
  title_en text not null,
  body_zh text not null,
  body_en text not null,
  author_id text not null,
  created_at timestamptz not null default now()
);
