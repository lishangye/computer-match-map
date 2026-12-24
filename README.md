# Contest Atlas (赛图)

[![CI](https://github.com/lishangye/computer-match-map/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lishangye/computer-match-map/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Bilingual (zh-CN / en) computer-contest atlas: one contest, one bilingual record — intros, schedules, filters, and a calendar. Built as **computer-match-map**.

[中文说明](./README.zh-CN.md) · [Live site](https://atlas.ztyrlsy.site) · [Documentation index](./docs/README.md)

## Features

- Contest catalog with filters (category, audience, team/venue format, status, month, search)
- Contest detail pages (rules, focus, awards, season timeline, sites, related contests, `.ics` export)
- Calendar view and bilingual UI (`localStorage` key `atlas-lang`, or `?lang=zh` / `?lang=en`)
- Accounts: email/password plus federated Google / X via Grok auth broker
- Per-user favorites and private notes
- Separate **Admin Console** (`/admin-console`) for users, sessions, notices, contests CRUD, API tokens, audit logs
- **Agent API** (`/api/agent/v1`) — Bearer-token HTTP surface for contest read/write
- **Ended contests auto-hide publicly** — once every phase is over on the Asia/Shanghai calendar day (`statusOf(contest, todayISO()) === "ended"`), a contest disappears from public pages, search/calendar, sitemap, `.ics` and detail routes (which return 404) at request time; it stays available in the Admin Console and Agent API for maintenance

## Stack

| Layer | Choice |
|-------|--------|
| UI | React 19, Tailwind CSS 4 |
| App / routing | Vite 8, TanStack Router, TanStack Start, TanStack Query |
| Auth | better-auth (email/password + Grok OAuth broker) |
| Data | Postgres (`DATABASE_URL`) or local PGLite fallback |
| Deploy | Nitro / Vercel (`vercel.json`), or standalone Node server (`NITRO_PRESET=node-server`) |

## Quick start

Dependencies are managed with npm. From the repo root:

```bash
npm install
npm run dev
```

Dev server binds `0.0.0.0:8080` via `scripts/with-app-env.mjs` (merges `.grok/app-env.json` `VITE_*` flags before Vite starts). Open `http://localhost:8080`.

```bash
npm run build      # vite build + db:migrate
npm run db:migrate # apply migrations/ only
npm run typecheck
npm test
```

**Windows note:** Prefer UTF-8 editors/scripts when editing Chinese content. PowerShell can mangle encoding; Python UTF-8 file writes are safer for docs and data.

## Environment variables

### Required for self-hosted Vercel + auth

| Variable | Role |
|----------|------|
| `DATABASE_URL` | **Pooled** Postgres connection string (e.g. Neon pooler). Also used by migrations during `npm run build`. Absent → PGLite for local/preview. |
| `BETTER_AUTH_SECRET` | Session signing secret. **Required in production** (missing → fail-closed). |
| `BETTER_AUTH_URL` | Public app origin for Better Auth. Vercel preview hosts are not added to `trustedOrigins`. |
| `ATLAS_PUBLIC_ORIGIN` | Public site origin for canonical/feed URLs (recommended/required in production). |
| `BOOTSTRAP_ADMIN_EMAIL` | Email seeded for the Admin Console bootstrap admin. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Password for that account; use **≥ 8 characters** in production. |
| `VITE_AUTH_ENABLED` | Build-time public flag; set `"true"` for real email/password login. |
| `VITE_GROK_AUTH_ENABLED` | Build-time public flag; set `"false"` to hide Google/X broker buttons on self-hosted deployments without the broker (default visible). |

### Optional / federation

| Variable | Role |
|----------|------|
| `GROK_AUTH_CLIENT_ID` / `GROK_AUTH_CLIENT_SECRET` | Optional Grok OAuth broker client (Google/X). Both required together to mount OAuth; absent → email/password only. |
| `GROK_AUTH_ISSUER` | OAuth broker issuer (optional; has default). |
| `GROK_PROJECT_ID` | Set by Grok App Builder deployer; marks deployed (non-preview) mode. Not needed for Vercel when `NODE_ENV=production`. |
| `ATLAS_AGENT_TOKEN` or `ADMIN_API_TOKEN` | Optional env Bearer for Agent API (all non-personal scopes; personal endpoints still require a user-bound token). |
| `ATLAS_AGENT_WEBHOOK_URL` / `ATLAS_WEBHOOK_SECRET` | Optional callback URL for the env Agent token, and the HMAC-SHA256 signing secret for webhook deliveries (`X-Atlas-Signature`). |
| `ATLAS_AGENT_CORS_ORIGINS` | Comma-separated exact origins allowed for browser Agent API calls; CORS is off when unset. |
| `ATLAS_MAIL_WEBHOOK` / `ATLAS_MAIL_LOG_TOKEN` | Optional mail relay URL (password reset / digest delivery), and explicit dev-only opt-in (`1`) to print reset links in logs. |

`VITE_*` flags are build-time public values inlined into the client bundle — never put secrets there, and redeploy after changing them. Migrations under `migrations/` run during `npm run build` when `DATABASE_URL` is set.

See [docs/deployment.md](./docs/deployment.md) for self-hosted Vercel or VPS/node-server setup, origin/trustedOrigins notes, and production fail-closed behavior.

## Admin console

Path: **`/admin-console`** (legacy `/admin` redirects here). Requires `profiles.role = 'admin'`.

Temporary bootstrap credentials (seeded in app code — **rotate immediately** in any shared/prod environment):

- Email: `admin@example.com`
- Password: `admin`
- Display name: `admin`

Ordinary sign-ups only receive the `user` role. Details: [docs/admin-console.md](./docs/admin-console.md).

## Agent API

Stable base path: `/api/agent/v1`. Mint tokens under Admin Console → API Tokens (prefix `atlas_…`), or set `ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN`.

Full reference: [docs/agent-api.md](./docs/agent-api.md).

## Repository layout

```
src/
  routes/           # pages + API routes (TanStack file routes)
  data/             # Contest types + static seed catalog
  lib/              # auth, contests store, agent auth, admin functions, db
  components/       # UI pieces
  i18n/             # bilingual UI dictionary
migrations/         # 0001_auth … 0008_contest_sources
docs/               # project documentation
scripts/            # with-app-env, migrate, preview helpers
```

## Community & contributing

- [Contributing guide](./CONTRIBUTING.md) — setup, required checks, commit and PR flow, and the contest data correction path
- [Code of Conduct](./CODE_OF_CONDUCT.md) — Contributor Covenant v2.1
- [Security policy](./SECURITY.md) — private vulnerability reporting and secrets handling
- [GitHub Issues](https://github.com/lishangye/computer-match-map/issues) — bugs, feature requests, and contest data corrections (please use the issue templates)
- [GitHub Discussions](https://github.com/lishangye/computer-match-map/discussions) — questions, ideas, and general community discussion

Corrections to contest schedules and other data are welcome — include an official source URL so maintainers can verify the change.

## License

Released under the [MIT License](./LICENSE). Copyright (c) 2026 lishangye.

`package.json` keeps `"private": true` to prevent accidental npm publishing; it does not restrict use under the MIT License.

## Disclaimer

Schedules change. This site shows recent public season outlines; registration and start dates always follow the official organizer notices.
