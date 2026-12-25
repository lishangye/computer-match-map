-- In-site contest submissions.
--
-- The public `/submit` form reuses the existing `feedback` queue (and its
-- feedback-prefixed quota buckets in `agent_rate_limits`) instead of creating a
-- second moderation inbox. A submission is still a reader-authored report, just
-- with structured fields that the admin console can promote into a real
-- `contests` row in one step.
--
-- `payload` is nullable because ordinary corrections keep using `body`/`contact`
-- only. The kind check constraint from 0007 is dropped and re-added so
-- `submission` is accepted without rewriting existing rows.

alter table feedback add column if not exists payload jsonb;

alter table feedback drop constraint if exists feedback_kind_check;
alter table feedback add constraint feedback_kind_check
  check (kind in ('correction', 'question', 'bug', 'other', 'submission'));

create index if not exists feedback_kind_idx on feedback (kind, created_at desc);
