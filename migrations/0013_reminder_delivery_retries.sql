-- Recoverable reminder delivery claims.
--
-- `0009` made (user, contest, phase, target date, channel) unique so a
-- successful delivery is never repeated. Its ledger treated every existing row
-- as final, though, so a provider error (`delivered = false`) permanently
-- suppressed retries. Add an explicit in-flight claim:
--
--   * claim: `delivered = false, error = null, claim_token = <attempt>`,
--     `claimed_at = now()`
--   * finish: only the matching `claim_token` may write the result and clears
--     the token, so a stale/slow attempt cannot overwrite a newer retry
--   * failed (`delivered = false, error is not null`) rows are reclaimable
--     immediately; an in-flight row is reclaimable only after its lease
--     expires (a crashed dispatcher).
--
-- A fresh claim dedupes concurrent/repeated attempts while the lease is live.
-- There is no provider-level exactly-once guarantee: a crash or unknown
-- provider outcome before completion becomes retryable after lease expiry and
-- can result in a duplicate delivery.
--
-- Legacy rows keep `claim_token = null`; `claimed_at` falls back to
-- `created_at` when evaluating their in-flight lease. Apply this migration
-- before running the updated dispatcher (rollout order in docs/deployment.md).

alter table reminder_deliveries add column if not exists claim_token text;
alter table reminder_deliveries add column if not exists claimed_at timestamptz;
