# Contest Atlas (赛图)

Bilingual (zh-CN / en) computer-contest atlas: one contest, one bilingual record — intros, schedules, filters, and a calendar. Built as **computer-match-map**.

[中文说明](./README.zh-CN.md) · [Documentation index](./docs/README.md)

## Features

- Contest catalog with filters (category, audience, team/venue format, status, month, search)
- Contest detail pages (rules, focus, awards, season timeline, sites, related contests, `.ics` export)
- Calendar view and bilingual UI (`localStorage` key `atlas-lang`, or `?lang=zh` / `?lang=en`)
- Accounts: email/password plus federated Google / X via Grok auth broker
- Per-user favorites and private notes
- Separate **Admin Console** (`/admin-console`) for users, sessions, notices, contests CRUD, API tokens, audit logs
- **Agent API** (`/api/agent/v1`) — Bearer-token HTTP surface for contest read/write

## Stack

| Layer | Choice |
|-------|--------|
| UI | React 19, Tailwind CSS 4 |
| App / routing | Vite 8, TanStack Router, TanStack Start, TanStack Query |
| Auth | better-auth (email/password + Grok OAuth broker) |
| Data | Postgres (`DATABASE_URL`) or local PGLite fallback |
| Deploy | Nitro / Vercel (`vercel.json`) |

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

Server-only (never put secrets in client bundles):

| Variable | Role |
|----------|------|
| `DATABASE_URL` | Postgres connection string. Absent → PGLite for local/preview. |
| `BETTER_AUTH_SECRET` | Session signing secret. **Required in production** (fail-closed). |
| `BETTER_AUTH_URL` | Public app origin for Better Auth. |
| `GROK_AUTH_ISSUER` | OAuth broker issuer (optional; has default). |
| `GROK_AUTH_CLIENT_ID` / `GROK_AUTH_CLIENT_SECRET` | Broker client. **Required in production** with secret. |
| `GROK_PROJECT_ID` | Set by deployer; marks deployed (non-preview) mode. |
| `VITE_AUTH_ENABLED` | Build flag (`"false"` disables auth UI). |
| `ATLAS_AGENT_TOKEN` or `ADMIN_API_TOKEN` | Optional env Bearer for Agent API (full contests scopes). |

See [docs/deployment.md](./docs/deployment.md) for production fail-closed behavior.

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
migrations/         # 0001_auth … 0004_contests_store
docs/               # project documentation
scripts/            # with-app-env, migrate, preview helpers
```

## License

Private package (`"private": true` in `package.json`). No public license file is published yet.

## Disclaimer

Schedules change. This site shows recent public season outlines; registration and start dates always follow the official organizer notices.
