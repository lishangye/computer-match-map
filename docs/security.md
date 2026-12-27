# Security notes

Short operational checklist. Not a formal threat model.

## Bootstrap credentials

- Dev default seed: `admin@example.com` / `admin` (name `admin`). Override with `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`; use a password of **8+ characters** in production.
- **Rotate immediately** on any shared, staging, or production instance.
- Better Auth `minPasswordLength` is 8.
- Ordinary sign-up never becomes admin by itself.

## Secrets and client bundles

- Do **not** put `BETTER_AUTH_SECRET`, `ATLAS_WEBHOOK_SECRET`, `DATABASE_URL`, or Agent Bearer tokens in `VITE_*` vars or client code.
- `.env` / `.env.*` are gitignored; never commit them.

## Agent API tokens

- Prefer console-minted tokens (`atlas_…`).
- DB stores **SHA-256 hash** + short **prefix** only; raw token shown once.
- Env fallback (`ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN`) grants all non-personal Agent API scopes (personal endpoints still require a user-bound DB token) — treat like a root API key; rotate by changing env.
- Docs and commits must use placeholders (`atlas_…`, `$TOKEN`), never real Bearer values.

## Auth hardening already in code

- Production missing `BETTER_AUTH_SECRET` → **fail-closed** (no dev-secret fallback).
- `__Host-` prefixed `HttpOnly`, `Secure`, `SameSite=Lax` session cookies + `Sec-Fetch-Site` isolation (`src/lib/auth/isolation.server.ts`).
- Better Auth 1.7 `advanced.trustedProxyHeaders` enabled for nginx / Cloudflare reverse proxies alongside `BETTER_AUTH_URL`.
- Persistent anti-brute-force guards in `auth_login_guards` (`src/lib/auth/guard.server.ts`), running in front of Better Auth credential POSTs and surviving restarts / shared across instances: progressive per-email lockout (5 fails = 15m, 10 = 1h, 15+ = 24h), per-IP sign-in failure cap (15 / 5m) and burst cap (60 / 1m), sign-up cap (5 / 15m), and password-reset request / submit throttles (5 / 15m). Better Auth's in-memory rate limits remain the fast first layer; admins can inspect and unlock guard buckets from `/admin-console/sessions` (audited as `admin.auth_guard_unlock`).
- Password policy (`src/lib/auth/security.ts`): minimum 8 / maximum length, common-password denylist, and rejection of passwords matching the account email or its local part; enforced on sign-up, password reset, and account password change.
- Throttle client IPs come from `CF-Connecting-IP` / `X-Forwarded-For` / `X-Real-IP` only when `trustedProxyHeaders` is enabled; otherwise every request shares the `unknown` bucket.
- `callbackURL` / `redirectTo` restricted to same-origin relative paths (`src/lib/auth/safe-redirect.ts`).
- Admin demotion guards: cannot demote bootstrap admin; cannot remove the last admin.
- Audit trail for sensitive mutations (`audit_logs`).

## Contest calendar

Status uses Asia/Shanghai calendar dates — document this when reasoning about “today” vs UTC servers.
