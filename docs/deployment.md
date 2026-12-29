# Deployment

## Self-hosted Vercel

Contest Atlas runs on Vercel with its own Postgres and Better Auth 1.7 using
email/password sign-in + the bootstrap Admin Console account.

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

### Required environment variables — Vercel

| Variable | Notes |
|----------|--------|
| `DATABASE_URL` | **Pooled** Postgres connection string (e.g. Neon pooler URL). Used at runtime and by `npm run db:migrate` during `npm run build`. |
| `BETTER_AUTH_SECRET` | Long random secret for session signing/encryption (e.g. `openssl rand -hex 32`). **Required in production**; missing → auth fails closed. |
| `BETTER_AUTH_URL` | Public production origin (scheme + host), e.g. `https://contest-atlas.example`. Used as Better Auth's base URL and the trusted origin for credentialed requests. |
| `ATLAS_PUBLIC_ORIGIN` | **Set this in production.** The site's own origin, e.g. `https://contest-atlas.example`. See “Host header” below. |
| `BOOTSTRAP_ADMIN_EMAIL` | Email seeded for the built-in Admin Console account. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Password seeded for that account. Use **≥ 8 characters** in production; the default `admin` is dev-only and must not be used on a public deployment. |
| `VITE_AUTH_ENABLED` | **Build-time public flag.** Set to `true` (default) to enable the login UI and real auth. `"false"` disables auth: dev-user fallback only when no database is configured, and fails closed when `DATABASE_URL` is set. |

### Optional / situational

| Variable | Notes |
|----------|--------|
| `BETTER_AUTH_TRUSTED_PROXY_HEADERS` | Defaults to enabled (`advanced.trustedProxyHeaders: true` in Better Auth 1.7) so `x-forwarded-host` / `x-forwarded-proto` behind nginx / Cloudflare / Vercel work cleanly. Set to `"false"` only if deployed directly without a trusted reverse proxy. |
| `ATLAS_AGENT_TOKEN` | Plain Bearer secret for Agent API (all non-personal scopes; personal endpoints still require a user-bound token). Prefer DB-minted tokens for rotation. |
| `ADMIN_API_TOKEN` | Alias accepted the same as `ATLAS_AGENT_TOKEN`. |
| `ATLAS_AGENT_WEBHOOK_URL` | Webhook callback URL used with the env Agent token. Validated like per-token `webhook_url`; invalid URLs are ignored with a warning. |
| `ATLAS_WEBHOOK_SECRET` | Secret for HMAC-SHA256 webhook signing (`X-Atlas-Signature` over `<timestamp>.<raw body>`). Unset means deliveries carry no signature header. |
| `ATLAS_AGENT_CORS_ORIGINS` | Comma-separated exact origins allowed for browser Agent API calls (`*` opts into any origin). CORS is off by default. |
| `ATLAS_MAIL_WEBHOOK` | HTTP endpoint that accepts outgoing mail JSON (password reset / digest). Unset means no mail is delivered. |
| `ATLAS_MAIL_LOG_TOKEN` | Dev-only (`1`): print unredacted password-reset links to the server log. Never enable in production. |
| `ATLAS_ANNOUNCE_BUDGET_MS` | Time budget for announcement/notification fan-out (default `8000`). |

### Build-time `VITE_*` flags

`VITE_AUTH_ENABLED` is a **public, build-time** flag: Vite inlines it into the
client bundle, so it is visible to anyone and changing it requires a fresh
build/redeploy. Never put secrets in `VITE_*` variables. Server-only secrets
(`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BOOTSTRAP_ADMIN_PASSWORD`, Agent
tokens) belong in non-`VITE_` variables.

### Vercel preview hosts and `trustedOrigins`

In production with `BETTER_AUTH_URL` set, Better Auth trusts only that origin.
**Vercel preview deployment hosts (`*.vercel.app`) are not in `trustedOrigins`**,
so credentialed email/password POSTs made from a preview host fail with
`Invalid origin`. Use the production domain for sign-in; if you need working
auth on preview deployments, set `BETTER_AUTH_URL` accordingly or add the host
to the allowlist before relying on it.

### Migrations during build

`npm run build` is `vite build && npm run db:migrate`. `scripts/migrate.mjs`
connects to `DATABASE_URL`, applies pending `migrations/*.sql` files once each
(tracked in `_migrations`), and is safe to re-run. Without `DATABASE_URL` the
migrate step logs and skips (local PGLite migrates itself at startup).

### Host header — set `ATLAS_PUBLIC_ORIGIN`

Absolute URLs in the page (`canonical`, `hreflang`), the sitemap, and the announcement feeds
(`/feed.xml`, `/atom.xml`, including their `rel=self` and every item link) are built from
the request's origin. Behind Vercel or nginx that comes from `x-forwarded-host`, which a
trusted reverse proxy sets — but the value is otherwise taken **verbatim from a
client-supplied header**, with no allowlist.

For a canonical tag that is a search-engine concern. For a feed it is worse: a reader's feed
client follows `rel=self` and the item links, so a poisoned host sends the reader's requests
somewhere else. Configure the site's real address explicitly:

```bash
ATLAS_PUBLIC_ORIGIN=https://your-host.example
```

Set it and `requestOrigin()` ignores the request headers completely.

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

### Local dev only

Without `NODE_ENV=production`, the app may use PGLite and a process-local dev
secret for Better Auth. **Never rely on dev defaults in production.**

## Self-hosted VPS / node-server

`vite.config.ts` defaults the Nitro preset to `vercel`. On a plain VPS you can
build the standalone Node server instead by setting `NITRO_PRESET=node-server`.
Everything else (Postgres, Better Auth 1.7 email/password, Admin Console) is
the same as the Vercel setup above.

For the minimal standalone release package (no server-side `npm install`),
manifest/hash verification, non-root systemd layout, atomic deploy/rollback and
local backup/restore drill, see [slim-release.md](./slim-release.md).

### Build and run

```bash
npm ci
# Build-time public flags must be exported for the build:
VITE_AUTH_ENABLED=true NITRO_PRESET=node-server npm run build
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
| `VITE_AUTH_ENABLED` | Build-time only; export `true` when running the build |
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


### Scheduled deadline reminders (`dispatch-reminders.mjs`)

`scripts/dispatch-reminders.mjs` sends upcoming registration/start reminders for
readers who enabled reminders and configured email digest and/or a personal
webhook (generic JSON, Bark, Feishu, Telegram). It reuses `upcomingReminders`,
validates reader webhook URLs with SSRF protection immediately before every
request (private, loopback, cloud-metadata and non-http(s) targets are refused),
and deduplicates deliveries in `reminder_deliveries` via the unique
`(user_id, contest_slug, phase_key, target_date, channel)` key. Failed sends
(`delivered = false` with an error) are retried on the next run; an in-flight
claim is only reclaimed after its lease expires, and only the attempt that owns
`claim_token` can finish the row. A fresh claim dedupes concurrent/repeated
attempts, and a slow stale attempt cannot overwrite a newer retry. There is no
provider-level exactly-once guarantee: a crash or unknown provider outcome
before the ledger write leaves an in-flight claim that can be retried after
lease expiry, so that failure window may produce a duplicate delivery.

Rollout order: apply `migrations/0013_reminder_delivery_retries.sql` before
starting the updated dispatcher (`npm run db:migrate`, or a deploy whose build
runs it). The old dispatcher remains schema-compatible with the nullable
columns, but do not run old and new dispatcher versions concurrently during
the switch.

```bash
# dry run: reads and plans only, sends no request, writes no DB rows,
# prints counts only (never tokens, hashes or webhook URLs)
npm run reminders:dispatch -- --dry-run

# one real dispatch (uses DATABASE_URL and ATLAS_MAIL_WEBHOOK / ATLAS_PUBLIC_ORIGIN)
npm run reminders:dispatch
```

Install the reference timer/service on a self-hosted node-server host:

```bash
cp deploy/contest-atlas-reminders.service /etc/systemd/system/
cp deploy/contest-atlas-reminders.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now contest-atlas-reminders.timer
systemctl list-timers | grep contest-atlas
```

The timer runs at 08:00 and 20:00 host time. Digest mail uses
`ATLAS_MAIL_WEBHOOK`; reader webhook channels are stored per user in
`reminder_preferences` (raw personal ICS tokens are stored only as SHA-256
hashes; the subscription URL `/api/ics?token=...` is `Cache-Control: private,
no-store` and returns 401 for invalid tokens).

### nginx and TLS

Copy `deploy/nginx.conf` to `/etc/nginx/sites-available/contest-atlas.conf`,
replace `atlas.example.com` and the upstream port, symlink it into
`/etc/nginx/sites-enabled`, then:

```bash
nginx -t && systemctl reload nginx
certbot --nginx -d atlas.example.com --redirect --non-interactive --agree-tos
```

Better Auth 1.7 sets `advanced.trustedProxyHeaders: true` by default in
`src/lib/auth/server.ts`, so `X-Forwarded-Host` / `X-Forwarded-Proto` from
nginx / Cloudflare work alongside `BETTER_AUTH_URL`. The example nginx config
keeps `/.well-known/acme-challenge/` on the HTTP block so certbot's webroot
authenticator can renew certificates. Do not alter unrelated nginx sites.

The reference config also sets production security headers on every response:
`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
`X-Frame-Options: SAMEORIGIN`, `Referrer-Policy:
strict-origin-when-cross-origin`, and a restrictive `Permissions-Policy`.
HSTS is only honoured over HTTPS; it starts applying once certbot adds the TLS
server block. Keep the header values in sync when copying the file.

### Postgres

Any Postgres 13+ works. A small local container bound to loopback is enough:

```bash
docker run -d --name atlas-postgres --restart unless-stopped \
  -p 127.0.0.1:5433:5432 \
  -v /opt/contest-atlas/pgdata:/var/lib/postgresql/data \
  -e POSTGRES_USER=atlas -e POSTGRES_DB=atlas -e POSTGRES_PASSWORD='***' \
  postgres:16-alpine
```

### Postgres backups

`deploy/backup-postgres.sh` takes a compressed daily dump with
`docker exec atlas-postgres pg_dump`, writes
`$BACKUP_DIR/atlas-YYYY-MM-DD.sql.gz` with mode `600`, and prunes backups older
than 14 days. It never hardcodes a password: it relies on the container's local
Postgres access (or a `PGPASSWORD` exported in the environment and forwarded via
`docker exec -e`, never echoed or placed on the command line).

```bash
# preview the command, target path and retention deletions without writing
deploy/backup-postgres.sh --dry-run

# one real backup (defaults: container atlas-postgres, db atlas, dir /var/backups/contest-atlas)
BACKUP_DIR=/var/backups/contest-atlas deploy/backup-postgres.sh
```

Environment overrides: `ATLAS_PG_CONTAINER`, `POSTGRES_USER`, `POSTGRES_DB`,
`BACKUP_DIR`, `RETENTION_DAYS` (default 14). Example daily cron entry:

```cron
15 3 * * * /opt/contest-atlas/deploy/backup-postgres.sh >> /var/log/atlas-backup.log 2>&1
```

Restore a backup with the usual `gunzip -c ... | docker exec -i atlas-postgres psql -U atlas -d atlas`
(always test a restore on a scratch database first). The script's `--dry-run`
mode and `bash -n deploy/backup-postgres.sh` are exercised by `npm test`.

## Production fail-closed

From `src/lib/auth/server.ts` / `src/lib/auth/auth-config.mjs` (summary):

- If `NODE_ENV=production` and `BETTER_AUTH_SECRET` is missing → auth fails
  closed: email/password auth is disabled and dev secret fallback is refused.
- `VITE_AUTH_ENABLED=false` forces auth off (dev user with no DB, fail-closed
  when `DATABASE_URL` is configured).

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
