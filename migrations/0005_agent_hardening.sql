-- Agent API quota accounting.
--
-- Keyed by the authenticated actor (env fallback or token id), not by IP, so
-- the limit holds across serverless instances where an in-memory counter would
-- reset on every cold start. IP-shaped attempts that never authenticate are
-- throttled in memory instead (see src/lib/agent/rate-limit.server.ts) so that
-- an unauthenticated flood cannot turn into a row write per packet.

create table if not exists agent_rate_limits (
  bucket text primary key,
  count int not null default 0,
  window_start timestamptz not null default now()
);

create index if not exists agent_rate_limits_window_idx on agent_rate_limits (window_start);

-- Webhook delivery log. The admin console shows the last attempt per token so a
-- silently-failing endpoint is visible instead of being discovered months later.
create table if not exists agent_webhook_deliveries (
  id bigserial primary key,
  token_id text,
  event text not null,
  target_slug text,
  url text not null,
  status_code int,
  ok boolean not null default false,
  error text,
  duration_ms int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists agent_webhook_deliveries_token_idx
  on agent_webhook_deliveries (token_id, created_at desc);
