# Deployment

## Self-hosted Vercel (no Grok App Builder broker)

Contest Atlas can run on Vercel with its own Postgres and Better Auth using
email/password sign-in + the bootstrap Admin Console account. Grok OAuth
federation is optional.

1. Create a Postgres database (Neon works well) and copy its **pooled**
   connection string into `DATABASE_URL`.
2. Import the repo into Vercel and set the environment variables listed below
   for Production (and Preview if you want previews to boot with the same DB).
3. Deploy. `npm run build` runs `vite build` followed by `npm run db:migrate`, so
   pending migrations under `migrations/` are applied during the build using
   `DATABASE_URL`.
4. Open `/login` and sign in with `BOOTSTRAP_ADMIN_EMAIL` /
   `BOOTSTRAP_ADMIN_PASSWORD`, then rotate the password from the account page.
   The bootstrap admin is seeded idempotently on first boot.

### Required environment variables — self-hosted Vercel

| Variable | Notes |
|----------|--------|
| `DATABASE_URL` | **Pooled** Postgres connection string (e.g. Neon pooler URL). Used at runtime and by `npm run db:migrate` during `npm run build`. With `GROK_PROJECT_ID` set, missing DB URL fails closed. |
| `BETTER_AUTH_SECRET` | Long random secret for session signing/encryption (e.g. `openssl rand -hex 32`). **Required in production**; missing → auth fails closed. |
| `BETTER_AUTH_URL` | Public production origin (scheme + host), e.g. `https://contest-atlas.example`. Used as Better Auth's base URL and the trusted origin for credentialed requests. |
| `ATLAS_PUBLIC_ORIGIN` | **Set this in production.** The site's own origin, e.g. `https://contest-atlas.example`. See “Host header” below. |
| `BOOTSTRAP_ADMIN_EMAIL` | Email seeded for the built-in Admin Console account. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Password seeded for that account. Use **≥ 8 characters** in production; the default `admin` is dev-only and must not be used on a public deployment. |
| `VITE_AUTH_ENABLED` | **Build-time public flag.** Set to `true` to enable the login UI and real auth. `"false"` disables auth: dev-user fallback only when no database is configured, and fails closed when `DATABASE_URL` is set. |
| `VITE_GROK_AUTH_ENABLED` | **Build-time public flag.** Set to `false` on self-hosted deployments without the Grok broker; hides the Google/X buttons on `/login` and sign-in gates. Default is visible for backward compatibility with Grok deployments. |

### Optional / situational

| Variable | Notes |
|----------|--------|
| `GROK_AUTH_CLIENT_ID` / `GROK_AUTH_CLIENT_SECRET` | Optional Grok auth broker federation client. Grok OAuth (Google/X) is mounted **only when both** are present; when absent in production, email/password auth works without them. Providing just one logs a warning and disables Grok OAuth. |
| `GROK_AUTH_ISSUER` | Broker issuer; code has a default if unset. Only relevant with broker federation. |
| `GROK_PROJECT_ID` | Marks a deployed Grok App Builder app (non-workspace-preview) and enables production auth gating. Not needed for self-hosted Vercel when `NODE_ENV=production`. |
| `ATLAS_AGENT_TOKEN` | Plain Bearer secret for Agent API (all non-personal scopes; personal endpoints still require a user-bound token). Prefer DB-minted tokens for rotation. |
| `ADMIN_API_TOKEN` | Alias accepted the same as `ATLAS_AGENT_TOKEN`. |
| `ATLAS_AGENT_WEBHOOK_URL` | Webhook callback URL used with the env Agent token. Validated like per-token `webhook_url`; invalid URLs are ignored with a warning. |
| `ATLAS_WEBHOOK_SECRET` | Secret for HMAC-SHA256 webhook signing (`X-Atlas-Signature` over `<timestamp>.<raw body>`). Unset means deliveries carry no signature header. |
| `ATLAS_AGENT_CORS_ORIGINS` | Comma-separated exact origins allowed for browser Agent API calls (`*` opts into any origin). CORS is off by default. |
| `ATLAS_MAIL_WEBHOOK` | HTTP endpoint that accepts outgoing mail JSON (password reset / digest). Unset means no mail is delivered. |
| `ATLAS_MAIL_LOG_TOKEN` | Dev-only (`1`): print unredacted password-reset links to the server log. Never enable in production. |
| `ATLAS_ANNOUNCE_BUDGET_MS` | Time budget for announcement/notification fan-out (default `8000`). |

### Build-time `VITE_*` flags

`VITE_AUTH_ENABLED` and `VITE_GROK_AUTH_ENABLED` are **public, build-time**
flags: Vite inlines them into the client bundle, so they are visible to anyone
and changing them requires a fresh build/redeploy. Never put secrets in `VITE_*`
variables. Server-only secrets (`DATABASE_URL`, `BETTER_AUTH_SECRET`,
`BOOTSTRAP_ADMIN_PASSWORD`, Grok client secrets, Agent tokens) belong in
non-`VITE_` variables.

### Vercel preview hosts and `trustedOrigins`

When `BETTER_AUTH_URL` is set, Better Auth trusts that origin plus local
loopback dev origins. **Vercel preview deployment hosts (`*.vercel.app`) are not
in `trustedOrigins`**, so credentialed email/password POSTs made from a preview
host can fail with `Invalid origin`. Use the production domain for sign-in; if
you need working auth on preview deployments, that host must be added to the
origin allowlist in code/config before relying on it.

### Migrations during build

`npm run build` is `vite build && npm run db:migrate`. `scripts/migrate.mjs`
connects to `DATABASE_URL`, applies pending `migrations/*.sql` files once each
(tracked in `_migrations`), and is safe to re-run. Without `DATABASE_URL` the
migrate step logs and skips (local PGLite migrates itself at startup).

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

Without `NODE_ENV=production` / `GROK_PROJECT_ID`, the app may use PGLite and
process-local preview secrets for Better Auth, and falls back to the shared
preview Grok OAuth client if no broker credentials are injected. **Never rely on
preview defaults in production.**

## Self-hosted VPS / node-server

`vite.config.ts` defaults the Nitro preset to `vercel`. On a plain VPS you can
build the standalone Node server instead by setting `NITRO_PRESET=node-server`.
Everything else (Postgres, Better Auth email/password, Admin Console) is the
same as the Vercel setup above.

### Build and run

```bash
npm ci
# Build-time public flags must be exported for the build:
VITE_AUTH_ENABLED=true VITE_GROK_AUTH_ENABLED=false \
  NITRO_PRESET=node-server npm run build
# Output: .output/server/index.mjs (listens on $HOST:$PORT, defaults 0.0.0.0:3000)
```

`npm run build` runs `vite build` followed by `npm run db:migrate`, so set
`DATABASE_URL` (pointing at a reachable Postgres) before building to apply
`migrations/*.sql`. Keep the generated `.output/` directory together with a
production `node_modules/` (or run `npm ci --omit=dev` after building if your
bundling needs it).

### Environment

Put server-only secrets in an `EnvironmentFile` (mode `600`), never in git.
Required keys:

| Variable | Notes |
|----------|--------|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Postgres connection string, e.g. `postgresql://atlas:***@127.0.0.1:5433/atlas?sslmode=disable` |
| `BETTER_AUTH_SECRET` | Long random secret (`openssl rand -hex 32`) |
| `BETTER_AUTH_URL` | Public origin, e.g. `https://atlas.example.com` |
| `ATLAS_PUBLIC_ORIGIN` | Public origin, used for canonical/sitemap/feeds |
| `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` | Initial Admin Console account (password ≥ 8 chars; rotate after first login) |
| `VITE_AUTH_ENABLED` / `VITE_GROK_AUTH_ENABLED` | Build-time only; export when running the build (`true` / `false` for email+password without Grok OAuth) |
| `PORT` / `HOST` | e.g. `18003` and `127.0.0.1` behind nginx |
| `ATLAS_AGENT_TOKEN` | Optional Bearer token for the Agent API (random hex, all non-personal scopes) |
| `ATLAS_WEBHOOK_SECRET` | Optional HMAC-SHA256 secret for signed webhook deliveries |
| `ATLAS_MAIL_WEBHOOK` | Optional mail relay URL (password reset / digest delivery) |

### systemd

Copy `deploy/contest-atlas.service` to
`/etc/systemd/system/contest-atlas.service`, adjust paths if needed, then:

```bash
systemctl daemon-reload
systemctl enable --now contest-atlas
systemctl status contest-atlas
```

### nginx and TLS

Copy `deploy/nginx.conf` to `/etc/nginx/sites-available/contest-atlas.conf`,
replace `atlas.example.com` and the upstream port, symlink it into
`/etc/nginx/sites-enabled`, then:

```bash
nginx -t && systemctl reload nginx
certbot --nginx -d atlas.example.com --redirect --non-interactive --agree-tos
```

The example keeps `/.well-known/acme-challenge/` on the HTTP block so certbot's
webroot authenticator can renew certificates. Do not alter unrelated nginx sites.

### Postgres

Any Postgres 13+ works. A small local container bound to loopback is enough:

```bash
docker run -d --name atlas-postgres --restart unless-stopped \
  -p 127.0.0.1:5433:5432 \
  -v /opt/contest-atlas/pgdata:/var/lib/postgresql/data \
  -e POSTGRES_USER=atlas -e POSTGRES_DB=atlas -e POSTGRES_PASSWORD='***' \
  postgres:16-alpine
```

## Production fail-closed

From `src/lib/auth/server.ts` / `src/lib/auth/auth-config.mjs` (summary):

- If production/deployed and `BETTER_AUTH_SECRET` is missing → auth fails closed:
  email/password and federated auth are disabled and preview secret fallback is
  refused.
- Grok OAuth is optional: it is mounted only when **both**
  `GROK_AUTH_CLIENT_ID` and `GROK_AUTH_CLIENT_SECRET` are present. Missing broker
  credentials do **not** disable email/password auth; a partial pair disables
  only Grok OAuth with a warning.
- If `GROK_PROJECT_ID` is set but `DATABASE_URL` is missing → fail-closed
  messaging (no silent insecure DB).
- `VITE_AUTH_ENABLED=false` forces auth off (dev user with no DB, fail-closed
  when a DB is configured).

## Agent tokens in production

Prefer Admin Console–minted tokens (`atlas_…`) stored only as hashes. If using env fallback, set a long random secret in the host env — do not commit it. Document placeholders only (`atlas_…`, `$TOKEN`).

## Bootstrap admin

Set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` (≥ 8 chars) before
exposing a production deployment. Without overrides the dev seed is
`admin@example.com` / `admin` — rotate immediately anywhere shared. See
[security.md](./security.md) and [admin-console.md](./admin-console.md).

## Health check

```bash
curl -s https://<your-host>/api/agent/v1/health
```

Unauthenticated; returns service/version status.
