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

Value = full plaintext secret. Agent sends `Authorization: Bearer <secret>`; it receives all non-personal scopes (`contests:read`, `contests:write`, `notices:read`, `reminders:read`, `feedback:write`) and is never user-bound, so personal endpoints still return 403 `token_not_user_scoped`.

## 2. Auth scheme

```
Authorization: Bearer <token>
```

No cookie dependency. CORS is **off by default** (no `Access-Control-Allow-Origin`); set `ATLAS_AGENT_CORS_ORIGINS` to a comma-separated list of exact origins (or `*`) to opt browser clients in. `Vary: Origin` is always sent.

Resolution order:

1. Exact match against env token
2. Else `admin_api_tokens.token_hash = sha256(token)` with `revoked_at IS NULL`

## 3. Endpoints

| Method | Path | Scope | Notes |
|--------|------|-------|-------|
| GET | `/api/agent/v1/health` | none | `{ status, version, service, endpoints }` (index with `userBound` flags) |
| GET | `/api/agent/v1/contests` | `contests:read` | query: `q`, `category` (`oi`, `algorithm`, `ctf`, `systems`, `dev`, `online`, `ai`), `include_hidden=1` |
| GET | `/api/agent/v1/contests/:slug` | `contests:read` | `include_hidden=1` optional |
| POST | `/api/agent/v1/contests` | `contests:write` | create; body = Contest fields |
| PUT | `/api/agent/v1/contests/:slug` | `contests:write` | **upsert by slug** |
| DELETE | `/api/agent/v1/contests/:slug` | `contests:write` | delete |

Envelope:

```json
{ "ok": true, "data": { ... } }
{ "ok": false, "error": { "code": "not_found", "message": "..." } }
```

Field names match `Contest` in `src/data/types.ts` (snake_case). `category` is one of `oi`, `algorithm`, `ctf`, `systems`, `dev`, `online`, `ai`. Admin fields may also include `hidden` / `note_zh` / `note_en` / `updated_at`.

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

# Notices (public, no user binding needed)
curl -s -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/agent/v1/notices?limit=20"

# Upcoming deadlines — ?scope=all works with an unbound token
curl -s -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/agent/v1/reminders?scope=all&lead_days=21"

# Personal resources: require a token bound to a user (userBound in /health)
curl -s -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/agent/v1/favorites"
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  "$BASE/api/agent/v1/favorites" -d '{"slug":"noip"}'
curl -s -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  "$BASE/api/agent/v1/notes/noip" -d '{"body":"省队报名要盯紧"}'

# File a correction (anonymous is allowed)
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  "$BASE/api/agent/v1/feedback" \
  -d '{"kind":"correction","contestSlug":"noip","body":"决赛日期写错了，应为 12 月 1 日"}'
```

## 3b. Personal resources and user-bound tokens

`GET /api/agent/v1/health` publishes the endpoint index and marks each entry `userBound`.
A client can therefore plan its calls before spending a request, instead of probing endpoints
one at a time and being unable to tell a 403 from a 404.

| Endpoint | Scope | Needs a user-bound token |
|----------|-------|---------------------------|
| `GET/POST/DELETE /favorites` | `contests:read` / `contests:write` | yes |
| `GET /notes`, `GET/PUT /notes/:slug` | `contests:read` / `contests:write` | yes |
| `GET /notices` | `notices:read` | no |
| `GET /reminders` | `reminders:read` | only for the default scope |
| `POST /feedback` | `feedback:write` | no |

**A token is bound to a user by attribute, never by parameter.** An earlier shape took
`?user=`, which let any valid token read and write any user's favorites — a private-reading
list is only private while the identity is not a request field. Bound tokens act on their own
user and nothing else; an unbound token asking for a personal resource gets **403**
`token_not_user_scoped` and **never** falls back to a default identity.

`GET /reminders?scope=all` is the one deliberate exception: deadlines are derived from the
public catalog and contain nothing private, so it answers for an unbound token. Without
`scope=all` the endpoint reports the caller's own preferences and needs the binding.

`POST /feedback` deliberately does **not** require a signed-in user. Making people log in to
report a typo is the most reliable way to receive no typo reports; abuse is bounded by rate
limiting rather than by a login wall.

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
- **Create** / **Edit** full Contest fields (with structured row editors for `season` / `extra_links`)
- **Hide** toggle and operator notes
- **Delete** (confirm)

Table: `contests` (JSONB `payload` + index columns). Static `src/data/contests.ts` seeds only when the table is empty.

## 6. Webhooks

**Shipped.** `admin_api_tokens.webhook_url` (or `ATLAS_AGENT_WEBHOOK_URL` for the env
token) is dispatched on contest writes by `announceContestWrite`
(`src/lib/admin/announce.server.ts`).

- Events: `contest.created` / `contest.updated` / `contest.deleted`
- `POST <webhook_url>` JSON: `{ "event", "slug", "data" }` — `data` is the contest payload, or `{ "slug", "deleted": true }` for a delete
- Headers: `X-Atlas-Event` and `X-Atlas-Timestamp`; when `ATLAS_WEBHOOK_SECRET` is set, `X-Atlas-Signature: sha256=<hex>` is HMAC-SHA256 over `<timestamp>.<raw body>`
- URL validation at save time: HTTPS public addresses, with HTTP allowed only for loopback local receivers; private ranges, `.internal`/`.local` names and cloud metadata addresses are refused
- At most **50** endpoints per write, so one admin edit cannot fan out without bound
- The same write also notifies users who favorited that contest

Deliveries are recorded in `agent_webhook_deliveries` and surfaced in the console, because a
webhook that silently stops being called is indistinguishable from one that never worked.

## 7. Adding a resource

Add routes under `src/routes/api/agent/v1/`, reuse `requireAgentAuth` / `jsonOk` /
`auditAgent`, and extend scopes. Anything touching a user's own rows goes through
`requireUserScope` in `src/lib/agent/personal.server.ts` — that helper is the single place
that refuses an unbound token, so a new personal endpoint cannot forget to. Register the
endpoint in the `ENDPOINTS` index in `health.ts` at the same time, including its
`userBound` flag. See `src/lib/agent/README.md`.
