# Agent API module

Stable HTTP surface: `/api/agent/v1/*`

## Auth

- Bearer token from Admin Console → API Tokens, **or**
- Env fallback `ADMIN_API_TOKEN` / `ATLAS_AGENT_TOKEN`

See `docs/agent-api.md` for curl examples.

## Extension points

1. Add a new server route under `src/routes/api/agent/v1/<resource>.ts` (and `$id.ts` if needed).
2. Reuse `requireAgentAuth(request, "resource:read"|"resource:write")` from `auth.server.ts`.
3. Mint new scopes when creating tokens (comma-separated). Env tokens get all non-personal scopes (`contests:*`, `notices:read`, `reminders:read`, `feedback:write`) and are never user-bound.
4. Call `auditAgent` on mutating operations.
5. Keep JSON envelope `{ ok: true, data }` / `{ ok: false, error: { code, message } }` and CORS helpers.
6. Contest writes dispatch to `webhook_url` (or `ATLAS_AGENT_WEBHOOK_URL`) via `dispatchAgentWebhook` in `webhook.server.ts`; `ATLAS_WEBHOOK_SECRET` signs the body and deliveries are logged in `agent_webhook_deliveries`. See `docs/agent-api.md`.

## Contests store

Business logic lives in `src/lib/contests-store.server.ts` — share it between Admin console server functions and Agent HTTP handlers.
