# Security notes

Short operational checklist. Not a formal threat model.

## Bootstrap credentials

- Seeded account: `admin@example.com` / `admin` (name `admin`).
- **Rotate immediately** on any shared, staging, or production instance.
- After rotation, raise Better Auth `minPasswordLength` back to 8+ (temporarily 5 for the seed).
- Ordinary sign-up never becomes admin by itself.

## Secrets and client bundles

- Do **not** put `BETTER_AUTH_SECRET`, Grok client secrets, `DATABASE_URL`, or Agent Bearer tokens in `VITE_*` vars or client code.
- `.grok/app-env.json` only carries `VITE_*` build flags — not a secret store.
- `.env` / `.env.*` are gitignored; never commit them.

## Agent API tokens

- Prefer console-minted tokens (`atlas_…`).
- DB stores **SHA-256 hash** + short **prefix** only; raw token shown once.
- Env fallback (`ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN`) is full-privilege for contests — treat like a root API key; rotate by changing env.
- Docs and commits must use placeholders (`atlas_…`, `$TOKEN`), never real Bearer values.

## Auth hardening already in code

- Production missing auth secrets → **fail-closed** (no preview-secret fallback).
- Signup/login rate limiting (`signup_rate_limits`).
- `callbackURL` / `redirectTo` restricted to same-origin relative paths (safe-redirect helpers).
- Admin demotion guards: cannot demote bootstrap admin; cannot remove the last admin.
- Audit trail for sensitive mutations (`audit_logs`).

## Contest calendar

Status uses Asia/Shanghai calendar dates — document this when reasoning about “today” vs UTC servers.
