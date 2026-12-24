# Security Policy

## Supported versions

Contest Atlas is maintained on the latest `main` branch only. Security fixes land
on `main`; older commits, forks, and deployed copies are not backported or
supported. Please reproduce issues against the current `main` before reporting.

## Reporting a vulnerability

**Do not open a public GitHub issue, discussion, or pull request containing
exploit details, proof-of-concept payloads, leaked secrets, or personal data.**

Use GitHub's private vulnerability reporting:

1. Open the repository's Security tab:
   <https://github.com/lishangye/computer-match-map/security>
2. Click **Report a vulnerability** (direct link:
   <https://github.com/lishangye/computer-match-map/security/advisories/new>).
3. Include the affected component, route, or file; the commit or version;
   reproduction steps; impact; and any suggested fix. Redact real secrets and
   user data.

Private vulnerability reporting is enabled on the repository. Reports are
visible only to you and the maintainers. We aim to acknowledge reports as soon
as practical and will coordinate disclosure with you; please do not disclose
the issue publicly until a fix is available or a disclosure timeline is agreed.

## Secrets handling

Never commit secrets or include them in issues, pull requests, screenshots, or
documentation. `.env` and `.env.*` are gitignored. If a secret ever reaches git
history, treat it as compromised and rotate it immediately.

Server-only variables that must **never** be exposed to the browser include:

- `DATABASE_URL`
- `BETTER_AUTH_SECRET`
- `BOOTSTRAP_ADMIN_PASSWORD`
- `ATLAS_AGENT_TOKEN` (and the legacy alias `ADMIN_API_TOKEN`)
- `ATLAS_WEBHOOK_SECRET` (signs Agent API webhook deliveries)
- `GROK_AUTH_CLIENT_SECRET` and any other `GROK_AUTH_*` credentials
- any other OAuth, database, or broker credentials

Do **not** put these values (or any other secret) in `VITE_*` variables,
`.grok/app-env.json`, or client code. `VITE_*` values are build-time public
flags inlined into the client bundle (for example `VITE_AUTH_ENABLED` and
`VITE_GROK_AUTH_ENABLED`); they are not a secret store. Configure production
secrets in the hosting provider's server-side environment. Use placeholders
such as `atlas_…` or `$TOKEN` in docs, commits, and examples.

## Bootstrap admin account

- Development seeds a well-known bootstrap admin account for local use only.
  Never leave those default credentials in any shared, staging, or production
  environment.
- Before first boot in a shared environment, set `BOOTSTRAP_ADMIN_EMAIL` and a
  strong, generated `BOOTSTRAP_ADMIN_PASSWORD` (minimum 8 characters enforced),
  or rotate the seeded admin immediately.
- Ordinary sign-ups receive the `user` role only. Code-side guards protect the
  bootstrap admin and the last remaining admin from demotion, but they do not
  replace operational credential hygiene.
- To rotate credentials, change the password in the account/admin UI or update
  `BOOTSTRAP_ADMIN_PASSWORD` before provisioning, then restart. Rotating
  `BETTER_AUTH_SECRET` signs out existing sessions; use a long random value.

## Agent API tokens

- Prefer tokens minted in **Admin Console → API Tokens** (`atlas_…` prefix). The
  database stores only a SHA-256 hash and a short prefix; the raw token is shown
  once. If a token is lost or exposed, revoke it and mint a new one.
- The environment fallback (`ATLAS_AGENT_TOKEN` or `ADMIN_API_TOKEN`) grants all
  non-personal Agent API scopes (contests, notices, reminders, feedback) and
  bypasses per-token database records; it is never user-bound. Treat it as a
  root API key; rotate it by updating the server environment and redeploying/restarting.
- Agent API tokens are bearer credentials. Never log them, paste them into
  issues or pull requests, or expose them in client-side code.

See [docs/security.md](./docs/security.md), [docs/admin-console.md](./docs/admin-console.md),
and [docs/agent-api.md](./docs/agent-api.md) for operational details.
