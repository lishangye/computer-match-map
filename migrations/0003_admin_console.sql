-- Admin console: audit trail, contest overrides, signup rate buckets, system meta.
-- Bootstrap admin is seeded in application code (see src/lib/auth/bootstrap-admin.server.ts),
-- NOT via first-user-wins. Temporary credentials: email/username `admin`, password `admin`.

create table if not exists system_meta (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id bigserial primary key,
  actor_id text,
  action text not null,
  target_type text,
  target_id text,
  detail jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_created_at_idx on audit_logs (created_at desc);
create index if not exists audit_logs_actor_id_idx on audit_logs (actor_id);
create index if not exists audit_logs_action_idx on audit_logs (action);

create table if not exists contest_overrides (
  slug text primary key,
  hidden boolean not null default false,
  note_zh text not null default '',
  note_en text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists signup_rate_limits (
  bucket text primary key,
  count int not null default 0,
  window_start timestamptz not null default now()
);

create index if not exists profiles_role_idx on profiles (role);

-- At most one *bootstrap* admin marker (seeded account). Regular admins can still be many.
-- Enforced via system_meta key 'bootstrap_admin_user_id' written by the seed.
