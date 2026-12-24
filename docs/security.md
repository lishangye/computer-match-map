# Security notes

Short operational checklist. Not a formal threat model.

## Bootstrap credentials

- Dev default seed: `admin@example.com` / `admin` (name `admin`). Override with `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`; use a password of **8+ characters** in production.
- **Rotate immediately** on any shared, staging, or production instance.
- Better Auth `minPasswordLength` is 8.
- Ordinary sign-up never becomes admin by itself.

## Secrets and client bundles

- Do **not** put `BETTER_AUTH_SECRET`, `ATLAS_WEBHOOK_SECRET`, Grok client secrets, `DATABASE_URL`, or Agent Bearer tokens in `VITE_*` vars or client code.
- `.grok/app-env.json` only carries `VITE_*` build flags — not a secret store.
- `.env` / `.env.*` are gitignored; never commit them.

## Agent API tokens

- Prefer console-minted tokens (`atlas_…`).
- DB stores **SHA-256 hash** + short **prefix** only; raw token shown once.
- Env fallback (`ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN`) grants all non-personal Agent API scopes (personal endpoints still require a user-bound DB token) — treat like a root API key; rotate by changing env.
- Docs and commits must use placeholders (`atlas_…`, `$TOKEN`), never real Bearer values.

## Auth hardening already in code

- Production missing auth secrets → **fail-closed** (no preview-secret fallback).
- Signup/login rate limiting (`signup_rate_limits`).
- `callbackURL` / `redirectTo` restricted to same-origin relative paths (safe-redirect helpers).
- Admin demotion guards: cannot demote bootstrap admin; cannot remove the last admin.
- Audit trail for sensitive mutations (`audit_logs`).

## Contest calendar

Status uses Asia/Shanghai calendar dates — document this when reasoning about “today” vs UTC servers.
