-- Persistent anti-brute-force state for the Better Auth endpoints.
--
-- Better Auth's built-in rate limiter is in-memory and resets on every cold
-- start (and is per instance on serverless). This table is the authoritative
-- layer: per-email progressive lockout, per-IP burst/failure caps, and
-- sign-up / password-reset throttles survive restarts and are shared across
-- instances. It stores counters and sanitized subjects only — never passwords
-- or raw session/reset tokens.

create table if not exists auth_login_guards (
  bucket_key text primary key,
  scope text not null check (scope in ('ip', 'email', 'reset', 'signup')),
  subject_label text not null default '',
  fail_count int not null default 0,
  -- Separate rolling counter for valid sign-in bursts so a 200 response never
  -- increments the failure counter. Both windows are independent.
  attempt_count int not null default 0,
  window_started_at timestamptz not null default now(),
  attempt_window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  last_failed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists auth_login_guards_scope_locked_idx
  on auth_login_guards (scope, locked_until);
create index if not exists auth_login_guards_subject_idx
  on auth_login_guards (subject_label);
