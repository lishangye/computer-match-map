# Contest Atlas Agent API

Stable base path: **`/api/agent/v1`**

中英说明 / English + 中文

Implementation: `src/routes/api/agent/v1/*`, auth helpers in `src/lib/agent/auth.server.ts`, contests logic in `src/lib/contests-store.server.ts`. Module notes: `src/lib/agent/README.md`.

## 1. Mint a token（签发 Token）

### Admin Console

1. Sign in as admin (bootstrap: `admin@example.com` / `admin` — temporary).
2. Open **Admin Console → API Tokens** (`/admin-console/api-tokens`).
3. Name the token; optional scopes (default `contests:read,contests:write`).
4. Create; **the full token is shown once** (shape `atlas_…`). Copy and store it securely.
5. Revoke from the list. The database keeps only SHA-256 hash + prefix.

### Env fallback（环境变量备用）

Without a DB token, set either:

- `ADMIN_API_TOKEN`
- `ATLAS_AGENT_TOKEN`

Value = full plaintext secret. Agent sends `Authorization: Bearer <secret>`; scopes are treated as full contests read+write.

## 2. Auth scheme

```
Authorization: Bearer <token>
```

No cookie dependency. CORS allows simple cross-origin Bearer (`Access-Control-Allow-Origin: *`).

Resolution order:

1. Exact match against env token
2. Else `admin_api_tokens.token_hash = sha256(token)` with `revoked_at IS NULL`

## 3. Endpoints

| Method | Path | Scope | Notes |
|--------|------|-------|-------|
| GET | `/api/agent/v1/health` | none | `{ status, version, service }` |
| GET | `/api/agent/v1/contests` | `contests:read` | query: `q`, `category`, `include_hidden=1` |
| GET | `/api/agent/v1/contests/:slug` | `contests:read` | `include_hidden=1` optional |
| POST | `/api/agent/v1/contests` | `contests:write` | create; body = Contest fields |
| PUT | `/api/agent/v1/contests/:slug` | `contests:write` | **upsert by slug** |
| DELETE | `/api/agent/v1/contests/:slug` | `contests:write` | delete |

Envelope:

```json
{ "ok": true, "data": { ... } }
{ "ok": false, "error": { "code": "not_found", "message": "..." } }
```

Field names match `Contest` in `src/data/types.ts` (snake_case). Admin fields may also include `hidden` / `note_zh` / `note_en` / `updated_at`.

`write` scope implies `read` for the same resource prefix.

### curl examples

Use a placeholder token — never commit real secrets.

```bash
export TOKEN='atlas_…'   # or env fallback secret
BASE=http://localhost:8080

# Health (no auth)
curl -s "$BASE/api/agent/v1/health"

# List
curl -s -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/agent/v1/contests?q=noi"

# Get one
curl -s -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/agent/v1/contests/noi"

# Create
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  "$BASE/api/agent/v1/contests" \
  -d '{"slug":"demo-cup","name_zh":"示例杯","name_en":"Demo Cup","category":"online","audience":"open","short_zh":"Demo","short_en":"Demo"}'

# Upsert (PUT)
curl -s -X PUT -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  "$BASE/api/agent/v1/contests/demo-cup" \
  -d '{"slug":"demo-cup","name_zh":"示例杯","name_en":"Demo Cup","category":"online","audience":"open","popularity":60}'

# Delete
curl -s -X DELETE -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/agent/v1/contests/demo-cup"
```

## 4. Idempotency / PUT behavior

**PUT is upsert-by-path-slug.**

- If `:slug` does not exist → create (**201**); slug forced to path param.
- If exists → **partial merge** update (**200**); omitted fields keep previous values; body may rename slug if `body.slug` differs and the new slug is free.
- Creating via PUT requires `name_zh`, `name_en`, `category`, `audience`.
- POST `/contests` always creates; duplicate slug → **409** `conflict`.

Clients that want update-without-create should GET first or branch on 201 vs 200.

Mutating calls write `audit_logs` with:

`agent.contests.create` / `agent.contests.update` / `agent.contests.delete`.

## 5. Admin Console CRUD

Path: `/admin-console/contests`

- List + search
- **Create** / **Edit** full Contest fields (including season / `extra_links` JSON)
- **Hide** toggle and operator notes
- **Delete** (confirm)

Table: `contests` (JSONB `payload` + index columns). Static `src/data/contests.ts` seeds only when the table is empty.

## 6. Future hooks（预留）

### Webhooks

Column `admin_api_tokens.webhook_url` is reserved (fillable when minting). **Callbacks are not sent yet.**

Planned contract (unimplemented):

- Events: `contest.created` / `contest.updated` / `contest.deleted`
- `POST <webhook_url>` JSON: `{ "event", "slug", "at", "actor" }`
- Signature header reserved: `X-Atlas-Signature`

### New resources

Add routes under `src/routes/api/agent/v1/`, reuse `requireAgentAuth` / `jsonOk` / `auditAgent`, and extend scopes. See `src/lib/agent/README.md`.
