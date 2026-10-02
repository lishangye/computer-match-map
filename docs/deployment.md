# Deployment

## Build and migrate

```bash
npm run build
```

Runs Vite/Nitro production build, then `npm run db:migrate` (`scripts/migrate.mjs`), which applies new files under `migrations/` once (tracked in `_migrations`).

Target shape: Nitro on Vercel (`vercel.json`). Deployer typically injects project env vars (including `GROK_PROJECT_ID`).

## Environment variables

### Required for real Postgres + auth in production

| Variable | Notes |
|----------|--------|
| `DATABASE_URL` | Postgres URL. With `GROK_PROJECT_ID` set, missing DB URL fails closed. |
| `BETTER_AUTH_SECRET` | Session signing. Missing in production → fail-closed. |
| `BETTER_AUTH_URL` | Public origin (scheme + host) for Better Auth. |
| `GROK_AUTH_CLIENT_ID` | Broker OAuth client id. |
| `GROK_AUTH_CLIENT_SECRET` | Broker OAuth client secret. |
| `GROK_PROJECT_ID` | Marks deployed app (non-workspace-preview). |
| `ATLAS_PUBLIC_ORIGIN` | **Set this in production.** The site's own origin, e.g. `https://contest-atlas.example`. See “Host header” below. |

### Optional / situational

| Variable | Notes |
|----------|--------|
| `GROK_AUTH_ISSUER` | Broker issuer; code has a default if unset. |
| `VITE_AUTH_ENABLED` | `"false"` disables auth UI at build time. Deployed builds usually force `"true"`. |
| `ATLAS_AGENT_TOKEN` | Plain Bearer secret for Agent API (full contests scopes). Prefer DB-minted tokens for rotation. |
| `ADMIN_API_TOKEN` | Alias accepted the same as `ATLAS_AGENT_TOKEN`. |

### Host header — set `ATLAS_PUBLIC_ORIGIN`

Absolute URLs in the page (`canonical`, `hreflang`), the sitemap, and the announcement feeds
(`/feed.xml`, `/atom.xml`, including their `rel=self` and every item link) are built from
the request's origin. Behind Vercel that comes from `x-forwarded-host`, which the platform
sets correctly — but the value is otherwise taken **verbatim from a client-supplied header**,
with no allowlist.

For a canonical tag that is a search-engine concern. For a feed it is worse: a reader's feed
client follows `rel=self` and the item links, so a poisoned host sends the reader's requests
somewhere else. Nothing in this app was *written* to be exploited by that — the exposure is
entirely a deployment property, which is why the fix is configuration rather than code:

```bash
ATLAS_PUBLIC_ORIGIN=https://your-host.example
```

Set it and `requestOrigin()` ignores the request headers completely. Leave it unset and
behaviour is exactly as before — the app is no less safe than it was, but the guarantee is
now the platform's rather than the app's.

### Time budget for change notifications

A contest write fans out to webhook subscribers and then to readers who saved it. Both
sweeps are bounded by count *and* by wall time, because a count says nothing about latency:
50 webhooks at a 5s timeout each is minutes inside one request. The default budget is 8000ms;
the console is told when a sweep was cut short (`truncated`, mail `reason:
budget-exhausted`) rather than being allowed to look like a clean run. Raise or lower it with

```bash
ATLAS_ANNOUNCE_BUDGET_MS=8000
```

Keep it comfortably under the platform's own request timeout.

### Local / preview only

Without `GROK_PROJECT_ID`, the app may use PGLite and process-local preview secrets for Better Auth. **Never rely on preview defaults in production.**

## Production fail-closed

From `src/lib/auth/server.ts` (summary):

- If production/deployed and `BETTER_AUTH_SECRET` or Grok client id/secret is missing → federated auth is disabled; preview secret fallback is refused.
- If `GROK_PROJECT_ID` is set but `DATABASE_URL` is missing → fail-closed messaging (no silent insecure DB).

## Agent tokens in production

Prefer Admin Console–minted tokens (`atlas_…`) stored only as hashes. If using env fallback, set a long random secret in the host env — do not commit it. Document placeholders only (`atlas_…`, `$TOKEN`).

## Bootstrap admin

After first migrate/boot, change `admin@example.com` / `admin` immediately. See [security.md](./security.md).

## Health check

```bash
curl -s https://<your-host>/api/agent/v1/health
```

Unauthenticated; returns service/version status.
