# Development

## Prerequisites

- Node.js (compatible with Vite 8 / the repo’s `package.json`)
- npm
- Git

On Windows, use a UTF-8 capable editor. Prefer Python UTF-8 scripts when writing Chinese files — PowerShell often mangles encoding.

## Install and run

```bash
cd <repo-root>   # e.g. D:\服务器\computer-match-map
npm install
npm run dev
```

`npm run dev` runs:

```text
node scripts/with-app-env.mjs vite dev --host 0.0.0.0 --port 8080
```

- **Port:** `8080` (not Vite’s default 5173)
- **Host:** `0.0.0.0` so LAN/preview hosts can reach it
- **with-app-env:** merges `.grok/app-env.json` **`VITE_*` only** into the child env before Vite starts. Real `process.env` wins over the file. This is a flag carrier, not a secret store.

Open `http://localhost:8080`. Avoid killing a healthy `:8080` process unnecessarily when iterating on docs.

## Useful scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Local SSR/dev server on `:8080` |
| `npm run build` | Production build + `db:migrate` |
| `npm run db:migrate` | Apply `migrations/*.sql` once each |
| `npm run preview` | Preview built app (also via with-app-env) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit, data-integrity and i18n-parity tests (no server needed) |
| `npm run e2e` | End-to-end suite against a running server — see [testing.md](./testing.md) |
| `npm run lint` / `format` | ESLint / Prettier |

Before calling a change done: `npm run typecheck && npm test && npm run lint`, then
`npm run e2e` with a dev server up. The e2e suite is where SSR HTML, hydration and
API-contract defects show up; unit tests cannot see them.

## Database in dev

- Without `DATABASE_URL`, `@/lib/db` uses **PGLite** (in-process Postgres-compatible). Migrations still apply on startup/build.
- With `DATABASE_URL`, uses `pg` against real Postgres.
- Bootstrap admin and empty contests seed run from server bootstrap (`ensureBootstrapAdmin` / `ensureSeeded`).

## Adding UI copy vs contest content

- Fixed chrome strings → `src/i18n/dictionary.ts` (zh/en keys must stay aligned)
- Contest body fields → DB via admin console / Agent API (seed file `src/data/contests.ts` only for empty-table import)

## Route map (app)

| Path | Role |
|------|------|
| `/` | Home |
| `/contest` | List + filters |
| `/contest/:slug` | Detail + ICS |
| `/calendar` | Calendar |
| `/about` | About / disclaimer |
| `/login` | Sign-in / sign-up |
| `/saved` | Favorites (signed-in) |
| `/account` | Account |
| `/admin` | Redirect → admin console |
| `/admin-console/*` | Admin UI |
| `/api/auth/$` | Better Auth |
| `/api/agent/v1/*` | Agent API |

## Generated / local noise

Do not commit secrets or local logs. `.gitignore` already ignores `node_modules/`, `.env`, `.env.*`. Keep `dev*.log`, `_doc_dump/`, and similar scratch folders out of commits.
