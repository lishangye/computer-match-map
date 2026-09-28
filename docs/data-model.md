# Data model

Migrations under `migrations/` are the schema source of truth. Applied once by name into `_migrations` (local PGLite and remote Postgres).

## Migration map

| File | Contents |
|------|----------|
| `0001_auth.sql` | Better Auth: `user`, `session`, `account`, `verification` (camelCase quoted columns) |
| `0002_atlas.sql` | `profiles`, `favorites`, `contest_notes`, `notices` |
| `0003_admin_console.sql` | `system_meta`, `audit_logs`, `contest_overrides`, `signup_rate_limits` |
| `0004_contests_store.sql` | `contests`, `admin_api_tokens` |

There is also `migrations/auth/0001_auth.sql` (auth skill copy); the ordered root `0001_auth.sql` is what the app migrate script applies.

## Core tables

### Identity (Better Auth)

- `user` — id, name, email, emailVerified, image, timestamps
- `session` — token, expiresAt, userId, ipAddress, userAgent
- `account` — provider links + password hash for `credential`
- `verification` — email verification / similar flows

### Profiles and per-user data

- `profiles` — `user_id` PK → `user.id`, `role` in (`user`, `admin`)
- `favorites` — (`user_id`, `contest_slug`)
- `contest_notes` — private note body per user/slug

### Notices

- `notices` — bilingual title/body, `author_id`, `created_at`

### Contests store (`0004`)

```text
contests (
  id text PK,
  slug text UNIQUE NOT NULL,
  category, audience,
  featured, popularity, periodic,
  hidden, note_zh, note_en,
  payload jsonb NOT NULL,   -- Contest document (snake_case fields)
  updated_at, updated_by
)
```

Runtime reads/writes go through `src/lib/contests-store.server.ts`. Seed: when empty, import `src/data/contests.ts`.

`Contest` TypeScript shape: `src/data/types.ts` (`category`, `audience`, `format`, bilingual fields, `season`, `tags`, …). Stored rows may also expose `hidden`, `note_zh`, `note_en`, `updated_at`.

### Overrides (legacy / compat)

- `contest_overrides` — per-slug `hidden`, `note_zh`, `note_en`
- New admin UI prefers columns on `contests`; overrides remain for backward compatibility

### Agent tokens

```text
admin_api_tokens (
  id, name,
  token_prefix,          -- first 8 chars for display
  token_hash UNIQUE,     -- sha256 hex of full token
  scopes,                -- e.g. contests:read,contests:write
  webhook_url,           -- reserved; not dispatched yet
  created_by, created_at, last_used_at, revoked_at
)
```

Minted values look like `atlas_<base64url>` (`mintApiTokenValue` in `src/lib/agent/auth.server.ts`).

### Meta and audit

- `system_meta` — e.g. `bootstrap_admin_user_id`
- `audit_logs` — actor, action, target, detail jsonb, IP/UA, created_at
- `signup_rate_limits` — bucketed registration throttling

## Derived (not stored)

Contest **status** (`statusOf` in `src/lib/contest.ts`) is computed from season windows and Asia/Shanghai calendar date; `periodic` contests are treated as recurring.
