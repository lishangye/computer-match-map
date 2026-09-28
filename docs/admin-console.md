# Admin console

Path: **`/admin-console`**. Legacy `/admin` redirects here. Layout is separate from the public site chrome.

## Access

1. Sign in at `/login`.
2. User must have `profiles.role = 'admin'`.
3. Non-admins see a forbidden page; anonymous users are redirected to sign-in.

## Temporary bootstrap admin

Seeded by `src/lib/auth/bootstrap-admin.server.ts` (idempotent, not “first registered user wins”):

| Field | Value |
|-------|--------|
| Email | `admin@example.com` |
| Password | `admin` |
| Name | `admin` |
| User id | `bootstrap-admin` |

**These credentials are temporary.** Rotate or change the password before any shared or production deployment. Ordinary registration only creates `user` role accounts. Password policy currently allows length ≥ 5 so this seed works — raise `minPasswordLength` after rotation.

## Navigation

| Route | Purpose |
|-------|---------|
| `/admin-console` | Overview counts (users, sessions, notices, favorites, audits, …) |
| `/admin-console/users` | List users; edit name, email, and password; promote/demote role; revoke sessions. Password changes sign that user out. Cannot demote the bootstrap admin; cannot remove the last admin. The seed does not overwrite a password that was already set. |
| `/admin-console/sessions` | Active Better Auth sessions (IP / UA); delete one |
| `/admin-console/notices` | Create / delete bilingual site notices |
| `/admin-console/contests` | Full contests CRUD (create, edit, hide, notes, delete) |
| `/admin-console/api-tokens` | Mint / revoke Agent API tokens |
| `/admin-console/logs` | `audit_logs` viewer |

Server entry points live in `src/lib/admin/console.functions.ts` (and some legacy helpers in `src/lib/atlas.functions.ts`).

## Contests CRUD

UI: `/admin-console/contests`.

- List + search
- **Create / edit** full `Contest` fields (including season / `extra_links` JSON)
- **Hide** toggle and operator notes (`note_zh` / `note_en`)
- **Delete** (with confirmation)

Persistence: table `contests` via `src/lib/contests-store.server.ts`. Static `src/data/contests.ts` is only the empty-table seed. Older `contest_overrides` rows remain for compatibility; new UI writes `contests.hidden` / `note_*`.

## API tokens

UI: `/admin-console/api-tokens`.

1. Enter a name; optional scopes (default `contests:read,contests:write`).
2. Create — **full token shown once**, shape `atlas_…`. Copy immediately.
3. DB stores `token_prefix` + SHA-256 `token_hash` only (never the raw secret again).
4. Revoke from the list (`revoked_at`).

Optional env fallback (no DB row): `ATLAS_AGENT_TOKEN` or `ADMIN_API_TOKEN` — see [agent-api.md](./agent-api.md).

## Audit

Mutating admin and agent actions append to `audit_logs` (login-related, role changes, notices, contest overrides/CRUD, `agent.contests.*`, etc.).
