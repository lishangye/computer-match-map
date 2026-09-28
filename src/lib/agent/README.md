# Agent API module

Stable HTTP surface: `/api/agent/v1/*`

## Auth

- Bearer token from Admin Console → API Tokens, **or**
- Env fallback `ADMIN_API_TOKEN` / `ATLAS_AGENT_TOKEN`

See `docs/agent-api.md` for curl examples.

## Extension points

1. Add a new server route under `src/routes/api/agent/v1/<resource>.ts` (and `$id.ts` if needed).
2. Reuse `requireAgentAuth(request, "resource:read"|"resource:write")` from `auth.server.ts`.
3. Mint new scopes when creating tokens (comma-separated). Env tokens currently get full contests scopes.
4. Call `auditAgent` on mutating operations.
5. Keep JSON envelope `{ ok: true, data }` / `{ ok: false, error: { code, message } }` and CORS helpers.
6. Optional: `admin_api_tokens.webhook_url` reserved for future outbound webhooks.

## Contests store

Business logic lives in `src/lib/contests-store.server.ts` — share it between Admin console server functions and Agent HTTP handlers.
