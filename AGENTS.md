# Contest Atlas (`computer-match-map`)

Developer and coding-agent guidelines for this repository.

## Overview

Contest Atlas (赛图) is a bilingual (zh-CN / en) computer-contest catalog and schedule web app built with:

- **UI:** React 19, Tailwind CSS 4, Radix UI, Lucide icons
- **Framework / Routing:** Vite 8, TanStack Router, TanStack Start, TanStack Query
- **Auth:** Better Auth 1.7 (self-hosted email + password at `/api/auth/*`, `minPasswordLength: 8`, `__Host-` `HttpOnly` cookies, `advanced.trustedProxyHeaders: true`)
- **Database:** PostgreSQL (`pg` via `DATABASE_URL`) in production, embedded PGLite fallback in local dev (`migrations/*.sql` auto-applied on both)
- **Deploy:** Nitro `vercel` preset by default, or `NITRO_PRESET=node-server` for standalone Node (`.output/server/index.mjs`)

## Repository layout

- `src/routes/` — TanStack file routes (public pages, `/admin-console/*`, `/api/auth/$`, `/api/agent/v1/*`, `/api/ics`, `/feed.xml`, `/atom.xml`, `/sitemap.xml`, `/robots.txt`)
- `src/lib/` — Domain logic, auth (`src/lib/auth/`), DB (`src/lib/db.ts`), contests store, admin server functions, Agent API helpers
- `src/data/` — Contest types, enums, and seed catalog (`contests.ts`, imported only when `contests` is empty)
- `src/components/` — Shared UI components
- `src/i18n/` — Bilingual UI dictionary (`dictionary.ts` — zh and en leaf paths must stay identical)
- `migrations/` — Ordered SQL migrations (`0001_auth.sql` … `0013_reminder_delivery_retries.sql`)
- `scripts/` — Migration runner (`migrate.mjs`, `migration-plan.mjs`), sign-out sequencing, and Node tests
- `tests/e2e/` — Playwright E2E suite (`tests/e2e/run.mjs`)
- `deploy/` — Reference `systemd` unit and `nginx` config for self-hosted deployments
- `docs/` — Architecture, deployment, security, admin console, Agent API, development, and testing docs

## Commands

```bash
npm run dev                              # Vite dev server on 0.0.0.0:8080 (PGLite when DATABASE_URL unset)
npm run typecheck                        # tsc --noEmit
npm test                                 # Node unit, data-integrity, and i18n-parity tests
npm run lint                             # ESLint
npm run build                            # vite build + db:migrate (default Nitro preset: vercel)
NITRO_PRESET=node-server npm run build   # Standalone Node server (.output/server/index.mjs)
npm run e2e                              # Playwright E2E suite against a running server
```

Run `npm run typecheck && npm test && npm run lint && npm run build` before opening a PR.

## Architecture & security invariants

- **Production auth fail-closed:** When `NODE_ENV=production` and `BETTER_AUTH_SECRET` is missing/blank, `resolveAuthConfig` disables auth rather than falling back to a dev secret (`src/lib/auth/auth-config.mjs`, `src/lib/auth/server.ts`).
- **Reverse-proxy headers (Better Auth 1.7):** `advanced.trustedProxyHeaders` defaults to `true` so `X-Forwarded-Host` / `X-Forwarded-Proto` behind nginx / Cloudflare / Vercel work cleanly alongside `BETTER_AUTH_URL`.
- **Admin access:** Gate on signed-in session + `profiles.role === "admin"`. Ordinary sign-up never grants admin; bootstrap admin uses `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` (≥ 8 chars in production).
- **Client/server boundary:** Never import `*.server.ts` statically at the top level of client-reachable `*.functions.ts` modules — use dynamic `await import(...)` inside server handlers so Vite's import protection passes.
- **Pure testable logic:** Modules under `src/lib/` covered by `node --experimental-strip-types --test` must use relative imports with `.ts` extensions (not `@/` value imports).
- **Secrets:** Never commit `.env` files, real tokens, or passwords, and never put secrets in `VITE_*` variables.
- **Calendar & visibility:** Contest status uses Asia/Shanghai calendar dates (`statusOf(contest, todayISO())`). Ended contests are hidden from public pages, search, calendar, sitemap, and `.ics`, while remaining accessible in Admin Console and Agent API.
- **Bilingual parity:** Fixed chrome strings belong in `src/i18n/dictionary.ts` with matching `zh` and `en` keys; contest copy belongs in the database.
