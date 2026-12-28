# Architecture

Contest Atlas is a TanStack Start (Vite) full-stack React app with server functions, Better Auth sessions, and a Postgres/PGLite data layer.

## High-level

```
Browser (React 19 + Tailwind 4)
    │  TanStack Router file routes
    ├─ public pages: /, /contest, /contest/:slug, /calendar, /teams, /about, /saved, /account, /login
    ├─ machine-readable: /feed.xml (RSS), /atom.xml, /api/ics, /sitemap.xml
    ├─ admin UI: /admin-console/*  (admin role gate)
    └─ HTTP APIs
         ├─ /api/auth/$          Better Auth handler
         └─ /api/agent/v1/*      Bearer Agent API
              │
Nitro / Vite SSR server
    ├─ server functions (@/lib/atlas.functions, @/lib/admin/console.functions,
    │                 @/lib/account.functions, @/lib/reminders.functions,
    │                 @/lib/community.functions)
    ├─ contests store (@/lib/contests-store.server)
    ├─ agent auth (@/lib/agent/auth.server) + personal resources (@/lib/agent/personal.server)
    ├─ announcements (@/lib/admin/announce.server) → webhooks + favourite notifications
    └─ getSql() (@/lib/db)
         ├─ DATABASE_URL → Postgres (pg)
         └─ else → PGLite (dev/preview)
```

## Runtime sources of truth

| Concern | Source |
|---------|--------|
| Contest catalog (runtime) | DB table `contests` (JSONB `payload` + index columns) |
| Contest seed | `src/data/contests.ts` — imported only when `contests` is empty (`ensureSeeded`) |
| UI strings | `src/i18n/dictionary.ts` — default language is English (`en`); canonical language comes from the URL (`?lang=zh` for Chinese, bare path for English) so SSR and first paint agree; `localStorage["atlas-lang"]` is only a compatibility write |
| Contest status | Derived in `src/lib/contest.ts` (`statusOf`) using Asia/Shanghai “today” |
| Public contest visibility | Hidden rows plus contests with `statusOf(contest, todayISO()) === "ended"` are filtered at request time (`listPublic` / `getPublicBySlug` and client pages); Admin Console and Agent API keep using `listAll` / `getBySlug` so ended rows remain editable/readable |
| User identity | Better Auth tables (`user`, `session`, `account`, `verification`) |
| App roles | `profiles.role` (`user` \| `admin`) |
| Favorites / notes | `favorites`, `contest_notes` |
| Community comments & team-up | `contest_comments`, `comment_helpful_votes`, `team_posts`, `team_applications`, `community_reports`; privacy/unlock rules live in `src/lib/community.ts` |
| Login guards | `auth_login_guards` — persistent per-email/per-IP lockout and sign-up / reset throttles (`src/lib/auth/guard.server.ts`), pure policy in `src/lib/auth/security.ts` |
| Notices | `notices` (public list = active and unexpired) |
| Contest trust signal | `contests.verified_at` / `verified_by` — set by a human re-check, deliberately **not** folded into `updated_at` |
| Where a contest's links come from | `contest_sources` — one row per link, with its own `kind`, `checked_at` and `broken` |
| Deadline reminders | Derived from the public catalog; only the reader's *preferences* are stored (`reminder_preferences`) |
| Reader corrections | `feedback`, submittable anonymously |
| Contest hide/notes | `contests.hidden` / `note_zh` / `note_en` — the legacy `contest_overrides` table was dropped in `0006_admin_completion.sql` |
| Agent tokens | `admin_api_tokens` (SHA-256 hash + prefix) or env `ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN` |
| Audit | `audit_logs` |

## Auth model

1. **Local dev:** uses `BETTER_AUTH_SECRET` if provided, else a process-stable dev secret, backed by Postgres (`DATABASE_URL`) or embedded PGLite.
2. **Production (`NODE_ENV=production`):** missing `BETTER_AUTH_SECRET` → **fail-closed** (email/password auth disabled; no dev secret fallback). `BETTER_AUTH_URL` sets the canonical origin and `trustedOrigins`; `advanced.trustedProxyHeaders` is enabled by default for Better Auth 1.7+ behind reverse proxies (nginx / Cloudflare / Vercel).
3. Email/password is enabled for Atlas (`src/lib/auth/email-password.ts`). `minPasswordLength` is **8**; the bootstrap password is overridable via `BOOTSTRAP_ADMIN_PASSWORD` so the floor no longer has to accommodate the five-letter default. Password policy (min/max length, common-password denylist, email/local-part rejection) is evaluated by `src/lib/auth/security.ts`.
4. Persistent anti-brute-force guards (`auth_login_guards`, `src/lib/auth/guard.server.ts`) run in front of Better Auth credential POSTs: progressive per-email lockout, per-IP failure/burst caps, and sign-up / password-reset throttles. The admin console can inspect and unlock guard buckets.
5. Admin console requires signed-in user + `profiles.role === 'admin'`.

## Agent API

Stable path prefix `/api/agent/v1`. Handlers live under `src/routes/api/agent/v1/`. Auth and JSON envelope helpers are in `src/lib/agent/auth.server.ts`. Contests mutations share `src/lib/contests-store.server.ts` with the admin console.

Personal resources (favorites, notes, feedback) go through `requireUserScope` in
`src/lib/agent/personal.server.ts`, which is the single place that refuses a token not bound
to a user. Identity is an attribute of the token, never a request parameter — a `?user=`
argument would let any valid token read any user's favorites.

See [agent-api.md](./agent-api.md).

## Pure logic sits outside the framework

Anything with a decision in it — trust verdicts, reminder windows, feed serialization,
feedback state transitions, credential validation, contest diffs — lives in a plain module
under `src/lib/` with no React and no server imports, and is unit-tested with
`node --test`. The routes and server functions only wire them up.

| Module | Decides |
|--------|---------|
| `trust.ts` | verified / fresh / stale / unknown, and whether a warning is warranted |
| `sources.ts` | per-link state, coverage, display order, and the SQL form of the staleness cutoff |
| `reminders.ts` | which deadlines are inside the lead window, and their labels |
| `feed.ts` | RSS and Atom bodies from one item list, so the two cannot disagree |
| `feedback.ts` | what a submission means and which status transitions are legal |
| `notify.ts` | reminder and change mail bodies; empty content yields `null`, not an empty mail |
| `account-input.ts` | email / password / delete-confirmation validation |
| `community.ts` | comment/team validators, contact unlock matrix, reply depth, spot transitions, community rate buckets |
| `auth/security.ts` | password policy, trusted-proxy client IP resolution, progressive lockout schedule, safe auth error keys |
| `admin/contest-diff.ts` | field-level before/after for a contest write |

Two rules the shapes enforce: **an empty digest is not sent** (“nothing this week” teaches
readers to filter the sender), and **periodic contests produce no reminder** — a weekly
contest's “a date is coming” is always true, which would pin the digest at its limit forever.

## Deploy shape

- Build: `npm run build` → Vite/Nitro output + `npm run db:migrate`
- Vercel adapter via `vercel.json` / Nitro (default); static assets under `.vercel/output` after build
- Standalone Node server: `NITRO_PRESET=node-server npm run build` → `.output/server/index.mjs` (see [deployment.md](./deployment.md))
