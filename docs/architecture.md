# Architecture

Contest Atlas is a TanStack Start (Vite) full-stack React app with server functions, Better Auth sessions, and a Postgres/PGLite data layer.

## High-level

```
Browser (React 19 + Tailwind 4)
    │  TanStack Router file routes
    ├─ public pages: /, /contest, /contest/:slug, /calendar, /about, /saved, /account, /login
    ├─ admin UI: /admin-console/*  (admin role gate)
    └─ HTTP APIs
         ├─ /api/auth/$          Better Auth handler
         └─ /api/agent/v1/*      Bearer Agent API
              │
Nitro / Vite SSR server
    ├─ server functions (@/lib/atlas.functions, @/lib/admin/console.functions)
    ├─ contests store (@/lib/contests-store.server)
    ├─ agent auth (@/lib/agent/auth.server)
    └─ getSql() (@/lib/db)
         ├─ DATABASE_URL → Postgres (pg)
         └─ else → PGLite (dev/preview)
```

## Runtime sources of truth

| Concern | Source |
|---------|--------|
| Contest catalog (runtime) | DB table `contests` (JSONB `payload` + index columns) |
| Contest seed | `src/data/contests.ts` — imported only when `contests` is empty (`ensureSeeded`) |
| UI strings | `src/i18n/dictionary.ts` |
| Contest status | Derived in `src/lib/contest.ts` (`statusOf`) using Asia/Shanghai “today” |
| User identity | Better Auth tables (`user`, `session`, `account`, `verification`) |
| App roles | `profiles.role` (`user` \| `admin`) |
| Favorites / notes | `favorites`, `contest_notes` |
| Notices | `notices` |
| Contest hide/notes | `contests.hidden` / `note_zh` / `note_en` — the legacy `contest_overrides` table was dropped in `0006_admin_completion.sql` |
| Agent tokens | `admin_api_tokens` (SHA-256 hash + prefix) or env `ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN` |
| Audit | `audit_logs` |

## Auth model

1. **Preview / local without `GROK_PROJECT_ID`:** may use process-local preview secrets and PGLite.
2. **Production / deployed (`GROK_PROJECT_ID` or `NODE_ENV=production`):** missing `BETTER_AUTH_SECRET` or `GROK_AUTH_CLIENT_ID`/`SECRET` → **fail-closed** (federated auth disabled; no insecure preview fallback). `GROK_PROJECT_ID` without `DATABASE_URL` also fails closed.
3. Email/password is enabled for Atlas (`src/lib/auth/email-password.ts`). Min password length is temporarily `5` so the bootstrap password `admin` works — raise after rotation.
4. Admin console requires signed-in user + `profiles.role === 'admin'`.

## Agent API

Stable path prefix `/api/agent/v1`. Handlers live under `src/routes/api/agent/v1/`. Auth and JSON envelope helpers are in `src/lib/agent/auth.server.ts`. Contests mutations share `src/lib/contests-store.server.ts` with the admin console.

See [agent-api.md](./agent-api.md).

## Deploy shape

- Build: `npm run build` → Vite/Nitro output + `npm run db:migrate`
- Vercel adapter via `vercel.json` / Nitro; static assets under `.vercel/output` after build
