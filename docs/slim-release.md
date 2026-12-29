# Slim release package, verification, deploy and rollback

This guide covers the lightweight self-hosted Node deployment path. It builds a
small standalone release **on a build host**, verifies it, ships it to a server
without running `npm install` there, migrates explicitly before activation, and
switches releases atomically with automatic rollback on a failed health check.

All paths, hosts and credentials below are placeholders. Never commit an
environment file, token or production connection string.

## What is in the release

`scripts/build-slim-release.mjs` creates a directory (and optionally a
deterministic `.tar.gz`) containing:

- the complete Nitro `node-server` `.output/` directory, unchanged except that
  `.output/nitro.json`'s wall-clock `date` is normalized to the commit time for
  reproducible packaging. Every bundled file under `.output`, including the
  bundled `pg` and PGLite WASM/data assets, is preserved.
- the runtime `pg` dependency closure resolved dynamically from the original
  `package-lock.json` (14 packages with the current lockfile), placed under the
  package's own `node_modules/`. No parent `node_modules` is needed.
- `scripts/migrate.mjs`, `scripts/migration-plan.mjs`,
  `scripts/dispatch-reminders.mjs` and the local `src/` files they import
  (discovered recursively from imports).
- top-level `migrations/*.sql`.
- `package.json`, `package-lock.json` and `release.json`.

`release.json` records the git commit, commit timestamp, Node engine, Nitro
preset/version, the exact locked `pg` dependency closure (resolved URL and
integrity hash), and every packaged file's size and SHA-256. The package has no
symlinks, no `.env`/key files and no private-key/AWS-key content. The builder
refuses to publish over **40 MiB** uncompressed (the current package is about
23 MiB uncompressed / 7 MiB compressed).

## Build on a build host (never against production)

```bash
npm ci
# Original build commands are enough; db:migrate skips because DATABASE_URL is
# intentionally unset. If your shell has DATABASE_URL loaded, use env -u:
env -u DATABASE_URL VITE_AUTH_ENABLED=true NITRO_PRESET=node-server npm run build

node scripts/build-slim-release.mjs \
  --out /tmp/contest-atlas-release \
  --archive /tmp/contest-atlas-release.tar.gz
```

`--run-build` is available to invoke the original `npm run build` itself with
`DATABASE_URL` removed from the child environment. Without `--run-build`, the
builder refuses to run if `DATABASE_URL` is set, so a build cannot silently
assume it was database-free. It also refuses dirty tracked files when building
`HEAD`, so the recorded commit matches the packaged runtime files.

The archive has deterministic tar metadata (sorted names, commit mtime,
numeric owner 0/0, `gzip -n`) and a `<archive>.sha256` checksum file. Existing
output paths/archives are never overwritten.

`--source-ref <sha>` and `--build-dir <dir>` exist for isolated historical
builds (the local drill builds `12b0459a` this way from `git archive`).

## Verify a package

```bash
node scripts/verify-slim-release.mjs /tmp/contest-atlas-release
node scripts/verify-slim-release.mjs /tmp/contest-atlas-release.tar.gz
```

The verifier fails closed if any of these checks fail:

- `release.json` schema/metadata, exact file list, sizes and SHA-256 hashes
  (missing, extra or modified files fail);
- uncompressed size limit (default 40 MiB; override with `--max-bytes` only if
  approved);
- `pg` closure matches the package's original `package-lock.json`, installed
  `node_modules/<pkg>/package.json` versions match, and no unexpected files
  live under `node_modules/`;
- Node resolves `pg` from the package's own `node_modules`, not a parent
  directory;
- no symlinks, no sensitive filenames (`.env*`, keys, credential files) and no
  private-key/AWS-key content;
- packaged `scripts/`, `src/`, `migrations/`, `package.json` and
  `package-lock.json` are byte-identical to the recorded git commit's runtime
  closure (when that commit is available locally). On a host without git use
  `--source-ref skip`; do the source check in the build/control environment
  before shipping.

## Server layout and systemd (non-root app user)

Run the app as a dedicated non-root user (for example `atlas`) that owns the app
directory and the release tree. The deploy scripts only write inside the
releases directory and atomically update the `current` symlink; they do not
edit global service files.

```text
<app-root>/
  releases/<release-id>/
  current -> releases/<release-id>
<env-file>                  # mode 600, owned by the app user
```

Example systemd unit (system or `--user` unit; substitute placeholders):

```ini
[Service]
Type=simple
User=atlas
Group=atlas
WorkingDirectory=<app-root>/current
EnvironmentFile=<env-file>
ExecStart=/usr/bin/node <app-root>/current/.output/server/index.mjs
Restart=always
RestartSec=3
```

Use the same `WorkingDirectory`/`EnvironmentFile` pattern for the reminders
service, with `ExecStart=/usr/bin/node <app-root>/current/scripts/dispatch-reminders.mjs`.

The deploy scripts default to `systemctl --user`, which works for a non-root
deployment user with user units. To manage a system unit from a restricted
deploy account, set for example:

```bash
ATLAS_SYSTEMCTL="sudo -n systemctl" deploy/deploy-release.sh ...
```

`<env-file>` must provide at least `DATABASE_URL` (non-empty and reachable),
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `ATLAS_PUBLIC_ORIGIN`,
`BOOTSTRAP_ADMIN_EMAIL`/`BOOTSTRAP_ADMIN_PASSWORD`, `PORT`/`HOST`, and
`ATLAS_AGENT_TOKEN` if the Agent API is used. `DATABASE_URL` must not be blank:
`scripts/migrate.mjs` intentionally skips when it is unset (local PGLite
fallback), so the deploy preflight rejects an empty/missing value explicitly.

## Deploy (atomic switch + automatic rollback)

```bash
deploy/deploy-release.sh \
  --package /path/contest-atlas-release.tar.gz \
  --releases-dir "<app-root>/releases" \
  --release-id "<release-id>" \
  --current "<app-root>/current" \
  --service contest-atlas \
  --env-file "<env-file>" \
  --health-url "http://127.0.0.1:<port>/api/agent/v1/health"
```

What the script does, in order:

1. Verifies the candidate package manifest/hashes/versions/source and rejects
   symlinks/sensitive files. Extracts/copies it into a staging directory under
   the releases directory.
2. Runs `deploy/db-preflight.mjs` with the package's own `pg`: fails if
   `DATABASE_URL` is empty/unset or the database is unreachable.
3. Copies the candidate atomically into `releases/<release-id>` (refuses to
   overwrite an existing release).
4. Runs the packaged `scripts/migrate.mjs`, then re-runs preflight with
   `--expect-migrated`. A migration failure or leftover pending migration
   exits non-zero **without switching `current`**; the previous release keeps
   serving. The inactive candidate is kept for inspection.
5. Atomically updates `current` via a temp symlink and `mv -Tf` (same-filesystem
   rename).
6. Restarts the service and polls the health endpoint. If restart or health
   fails, it atomically restores the previous `current` symlink, restarts the
   previous release, polls health again, and exits non-zero. If the previous
   release also fails health, it exits 3 and reports `ROLLBACK FAILED`.

The script does not prune old releases automatically; keep the previous release
(and its package) until the new one has been accepted, then prune manually.

## Rollback

```bash
deploy/rollback-release.sh \
  --releases-dir "<app-root>/releases" \
  --to "<previous-release-id-or-dir>" \
  --current "<app-root>/current" \
  --service contest-atlas \
  --env-file "<env-file>" \
  --health-url "http://127.0.0.1:<port>/api/agent/v1/health"
```

Rollback verifies the target package, preflights the database (expecting the
target's migrations already recorded), switches `current` atomically, restarts
and polls health. It **never runs down-migrations**: migrations are additive
and older releases must stay compatible with the current schema. Migration
`0013_reminder_delivery_retries.sql` only adds nullable columns to
`reminder_deliveries`, and the `12b0459a` old release reads/writes the 0013
schema (verified by the local drill). If the rollback target fails health, the
script restores the previously active release and exits non-zero; if that
restore also fails health it exits 3.

## Database backup and restore verification

`deploy/backup-postgres.sh` remains the docker-based daily backup helper.
For a local/scratch backup-and-restore check (never restore over the source),
use `deploy/pg-backup-verify.mjs` with an **empty** scratch database on the
same or another reachable server:

```bash
# The scratch database must be empty; never point SCRATCH_DATABASE_URL at the
# source database. PostgreSQL client tools must match the server major version.
SOURCE_DATABASE_URL="<source-url>" \
SCRATCH_DATABASE_URL="<empty-scratch-url>" \
PG_BIN="/usr/lib/postgresql/16/bin" \
node deploy/pg-backup-verify.mjs \
  --package "<release-dir>" \
  --backup-file "/tmp/atlas-restore-check.sql.gz"
```

The helper refuses a missing URL or source==scratch, refuses a non-empty
scratch database, dumps with `pg_dump` (plain SQL, gzipped, mode `600`), restores
with `psql -v ON_ERROR_STOP=1`, and compares public table sets, column
definitions, row counts and `_migrations` rows. It prints counts only, never
connection strings or row contents. Always test a production backup restore on
a separate scratch instance before relying on it.

## Local isolated drill

`scripts/drill-slim-release.mjs` runs the full local rehearsal without touching
any existing service or production database:

```bash
PG_BIN="/usr/lib/postgresql/16/bin" node scripts/drill-slim-release.mjs
```

It creates a temporary PostgreSQL 16 cluster on `127.0.0.1` with an ephemeral
port and fictitious users/data, builds the old `12b0459a` package from
`git archive` and the current `HEAD` package, then checks:

- missing `DATABASE_URL` preflight failure; a limited-role migration failure
  leaves the active release untouched;
- old package (migrations 0001–0012) → new package (0012→0013), repeated
  migration no-op, unchanged session/calendar/favorite data, reminder
  `--dry-run` planning with no ledger writes or sends;
- rollback to old against the 0013 schema, old reading new writes and writing
  again, old dispatcher dry-run compatibility, then new again;
- health-failure deploy auto-rollback and an unhealthy rollback target restoring
  the active release; missing rollback target rejected;
- backup/restore into an empty scratch database with mode 600 and same-database
  refusal.

The drill cleans up its temporary cluster, servers and files at the end
(`ATLAS_DRILL_KEEP=1` keeps the temp directory for inspection). It never reads
an `.env` file, never sends mail/webhooks, and never connects outside loopback.

## Suggested release checks

```bash
npm ci
npm run typecheck
npm run lint
npm test
env -u DATABASE_URL npm run build
env -u DATABASE_URL VITE_AUTH_ENABLED=true NITRO_PRESET=node-server npm run build
npm run seo:verify-build

node scripts/build-slim-release.mjs --out /tmp/contest-atlas-release --archive /tmp/contest-atlas-release.tar.gz
node scripts/verify-slim-release.mjs /tmp/contest-atlas-release.tar.gz
```
