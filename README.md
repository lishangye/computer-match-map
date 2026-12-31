# Contest Atlas (赛图)

[![CI](https://github.com/lishangye/computer-match-map/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lishangye/computer-match-map/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

A bilingual (zh-CN / en) computer-contest atlas: one contest, one bilingual record — intros, timelines, filters, and a calendar for algorithms, AI & data science, security, and systems contests. Built as **computer-match-map**.

[中文说明](./README.zh-CN.md) · [Live site](https://atlas.ztyrlsy.site) · [Documentation index](./docs/README.md)

![赛图中文界面实拍：筛选赛事 → 查看时间线 → 加进日历](./screenshots/readme-hero-zh.png)

[![直接试用（中文）](./docs/assets/readme/button-try-zh.svg)](https://atlas.ztyrlsy.site/?lang=zh) [![补一场比赛](./docs/assets/readme/button-submit.svg)](https://atlas.ztyrlsy.site/submit?lang=zh) [![给项目 Star](./docs/assets/readme/button-star.svg)](https://github.com/lishangye/computer-match-map)

**筛选 → 时间线 → 加进日历** — the screenshot shows the real Chinese UI from the live site: filter contests, read the timeline, and add dates to your calendar. The links above open the Chinese site, the contest submission form, and the GitHub repository homepage (never auto-stars).

## Quick start

Dependencies are managed with npm. From the repo root:

```bash
npm install
npm run dev
```

Dev server binds `0.0.0.0:8080`. Open `http://localhost:8080` (add `?lang=zh` for Chinese; English is the default).

```bash
npm run build      # vite build + db:migrate
npm run db:migrate # apply migrations/ only
npm run typecheck
npm test
```

**Windows note:** Prefer UTF-8 editors/scripts when editing Chinese content. PowerShell can mangle encoding; Python UTF-8 file writes are safer for docs and data.

## Features

- Contest catalog with filters (category, audience, team/venue format, status, month, search), structured USD prize data (`prize_usd`) with prize filter/sort, and quick filter pills
- Contest detail pages (rules, focus, awards, season timeline, sites, related contests, `.ics` export)
- Calendar view and bilingual UI (English is the bare canonical URL, Chinese is `?lang=zh`; the URL controls SSR/first paint — see [docs/seo.md](./docs/seo.md))
- Saves and notes: guests can save contests in `localStorage` (merged into the account on sign-in), with local JSON export/import and `.ics` export on `/saved`; signed-in users also get private notes
- One-click calendar subscribe (Google, Apple, Outlook, raw `.ics`) and a home-page closing-soon strip
- Accounts: email/password via Better Auth 1.7 (sign-up, sign-in, password reset, password policy, persistent progressive login lockout, self-service account management with email/password change, active sessions and per-device revoke, data export, account deletion)
- Community: per-contest comments (one-level replies, helpful votes, reporting) and a team-up / study-buddy board on `/teams` with applications, private contact unlock and a my-teams dashboard
- Separate **Admin Console** (`/admin-console`) for users (incl. lockout unlock), sessions (incl. login-guard buckets), community moderation, notices, contests CRUD, API tokens, audit logs
- **Agent API** (`/api/agent/v1`) — Bearer-token HTTP surface for contest read/write
- SEO collection landing pages (`/closing-soon`, `/ai`, `/cash-prizes`, `/online`, `/open-to-all`) and a public `/sources` source-status page
- **Ended contests auto-hide publicly** — once every phase is over on the Asia/Shanghai calendar day (`statusOf(contest, todayISO()) === "ended"`), a contest disappears from public pages, search/calendar, sitemap, `.ics` and detail routes (which return 404) at request time; it stays available in the Admin Console and Agent API for maintenance

## Tabbit skill

A ready-to-publish skill pack for the [Tabbit](https://www.tabbit.com/) Skills Market ships under [`skills/`](./skills/README.md): invoke 「计算机竞赛日历」 in Tabbit and it reads the public Contest Atlas pages (`/contest` filters, topic pages, `/contest/<slug>`) to list contests, deadlines, prizes and calendar subscription links.

- Task skill (Agent Skill): [skills/contest-atlas-calendar/SKILL.md](skills/contest-atlas-calendar/SKILL.md)
- Prompt skill (variable `{{需求}}`): [skills/contest-atlas-calendar/prompt.md](skills/contest-atlas-calendar/prompt.md)
- Publishing notes (title, intro, cover tips and examples): [skills/README.md](./skills/README.md)

## Stack

| Layer | Choice |
|-------|--------|
| UI | React 19, Tailwind CSS 4 |
| App / routing | Vite 8, TanStack Router, TanStack Start, TanStack Query |
| Auth | better-auth 1.7 (email/password) |
| Data | Postgres (`DATABASE_URL`) or local PGLite fallback |
| Deploy | Nitro / Vercel (`vercel.json`), or standalone Node server (`NITRO_PRESET=node-server`) |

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
| `VITE_AUTH_ENABLED` | Build-time public flag; set `"true"` (default) for real email/password login. |

### Optional

| Variable | Role |
|----------|------|
| `BETTER_AUTH_TRUSTED_PROXY_HEADERS` | Defaults to enabled (`advanced.trustedProxyHeaders: true` in Better Auth 1.7) so `x-forwarded-host` / `x-forwarded-proto` behind nginx / Cloudflare / Vercel work cleanly. Set `"false"` only if deployed without a trusted reverse proxy. |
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
migrations/         # 0001_auth … 0013_reminder_delivery_retries
docs/               # project documentation
scripts/            # migrate, migration-plan, sign-out-plan, auth-config tests
```

## Community & contributing

- [Contributing guide](./CONTRIBUTING.md) — setup, required checks, commit and PR flow, release-note rule, and the contest data correction path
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
