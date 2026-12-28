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
vite dev --host 0.0.0.0 --port 8080
```

- **Port:** `8080` (not Vite’s default 5173)
- **Host:** `0.0.0.0` so LAN/preview hosts can reach it

Open `http://localhost:8080`. Avoid killing a healthy `:8080` process unnecessarily when iterating on docs.

## Useful scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Local SSR/dev server on `:8080` |
| `npm run build` | Production build + `db:migrate` (`NITRO_PRESET=node-server` for standalone Node) |
| `npm run db:migrate` | Apply `migrations/*.sql` once each |
| `npm run preview` | Preview built app (`vite preview` on `:8081`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit, data-integrity and i18n-parity tests (no server needed) |
| `npm run e2e` | End-to-end suite against a running server — see [testing.md](./testing.md) |
| `npm run seo:verify-build` | Check the Search Console verification meta survives build output |
| `npm run lint` / `format` | ESLint / Prettier |

### Previewing the production build

`npm run preview` needs a database. Without `DATABASE_URL` it falls back to PGLite, whose WASM assets are
not in the Nitro bundle — `.vercel/output/functions/__server.func/_libs/` holds only the `.mjs` — so the
first request that touches the DB fails with a 500 (the process stays up and retries on the next request,
but the page still has no data). The SSR shell serves (`GET /` returns 200 with real HTML), so a working
home page is **not** evidence the build is sound.

To verify the built output for real, point `DATABASE_URL` at a reachable Postgres first.
The full explanation, with the measured evidence, is in [test-report.md](./test-report.md).

Required before calling a change done: `npm run typecheck && npm test && npm run lint && npm run build`.
When you touch SSR, hydration or API contracts, also run `npm run e2e` with a dev server up — that is
where those defects show up; unit tests cannot see them.

## Database in dev

- Without `DATABASE_URL`, `@/lib/db` uses **PGLite** (in-process Postgres-compatible). PGLite applies `migrations/*.sql` when it first opens; `npm run build`'s `db:migrate` step skips without `DATABASE_URL`.
- With `DATABASE_URL`, uses `pg` against real Postgres.
- Bootstrap admin and empty contests seed run from server bootstrap (`ensureBootstrapAdmin` / `ensureSeeded`).

## Adding UI copy vs contest content

- Fixed chrome strings → `src/i18n/dictionary.ts` (zh/en keys must stay aligned; English is the bare default URL, Chinese is `?lang=zh`, and the URL controls SSR/first-paint language — see [seo.md](./seo.md))
- Contest body fields → DB via admin console / Agent API (seed file `src/data/contests.ts` only for empty-table import)

## Route map (app)

| Path | Role |
|------|------|
| `/` | Home |
| `/contest` | List + filters |
| `/contest/:slug` | Detail + ICS + community comments / team-up section |
| `/calendar` | Calendar |
| `/teams` | Team-up / study-buddy board and my teams dashboard |
| `/closing-soon` | Closing-soon collection |
| `/ai` | AI & data-science collection |
| `/cash-prizes` | Cash-prize collection |
| `/online` | Online collection |
| `/open-to-all` | Open-to-all collection |
| `/category/:category` | Data-driven category topic (except AI → `/ai`; empty → 404) |
| `/year/:year` | Data-driven calendar-year topic (only observed years; invalid/empty → 404) |
| `/archive` | Past-contest archive |
| `/submit` | Contest submission form |
| `/sources` | Public source-status dashboard |
| `/about` | About / disclaimer |
| `/login` | Sign-in / sign-up |
| `/forgot-password` | Password reset request |
| `/reset-password` | Password reset |
| `/saved` | Saved contests (guests and signed-in) |
| `/account` | Account |
| `/admin` | Redirect → admin console |
| `/admin-console/*` | Admin UI |
| `/api/auth/$` | Better Auth |
| `/api/agent/v1/*` | Agent API |
| `/api/ics` | ICS calendar feed |
| `/api/mail-status` | Mail delivery status |
| `/feed.xml` | RSS feed |
| `/atom.xml` | Atom feed |
| `/sitemap.xml` | Bilingual sitemap (two language entries per canonical page) |
| `/robots.txt` | Robots |

## Generated / local noise

Do not commit secrets or local logs. `.gitignore` already ignores `node_modules/`, `.env`, `.env.*`. Keep `dev*.log`, `_doc_dump/`, and similar scratch folders out of commits.
