# Data model

Migrations under `migrations/` are the schema source of truth. Applied once by name into `_migrations` (local PGLite and remote Postgres).

## Migration map

| File | Contents |
|------|----------|
| `0001_auth.sql` | Better Auth: `user`, `session`, `account`, `verification` (camelCase quoted columns) |
| `0002_atlas.sql` | `profiles`, `favorites`, `contest_notes`, `notices` |
| `0003_admin_console.sql` | `system_meta`, `audit_logs`, `contest_overrides`, `signup_rate_limits` |
| `0004_contests_store.sql` | `contests`, `admin_api_tokens` |
| `0005_agent_hardening.sql` | `agent_rate_limits`, `agent_webhook_deliveries` |
| `0006_admin_completion.sql` | `notices.updated_at`, `favorites(contest_slug)` and webhook-log indexes, **drops `contest_overrides`** |
| `0007_user_agency.sql` | `contests.verified_at`/`verified_by`, notice lifecycle (`active`, `pinned`, `severity`, `expires_at`), `reminder_preferences`, `feedback`, `admin_api_tokens.user_id` |
| `0008_contest_sources.sql` | `contest_sources` — the information-source registry |
| `0009_personal_ics_and_reminders.sql` | personal ICS token hash on `reminder_preferences`, multi-channel webhook columns (`webhook_url`, `webhook_channel`, `telegram_chat_id`), `reminder_deliveries` dedupe ledger |
| `0010_contest_submissions.sql` | `feedback.kind` accepts `submission`; optional `feedback.payload jsonb` for structured contest submissions; `feedback_kind_idx` |
| `0011_community_teams_and_comments.sql` | `contest_comments`, `comment_helpful_votes`, `team_posts`, `team_applications`, `community_reports` — per-contest comments and the team-up board |
| `0012_auth_security.sql` | `auth_login_guards` — persistent anti-brute-force buckets (login lockout, IP burst, sign-up/reset throttles) |
| `0013_reminder_delivery_retries.sql` | `reminder_deliveries` in-flight claim lease (`claim_token`, `claimed_at`): failed reminders retry, fresh claims dedupe concurrent attempts, stale finishes cannot overwrite newer attempts, and crash/unknown outcomes may duplicate after lease expiry |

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

```text
notices (
  id, title_zh, title_en, body_zh, body_en,
  author_id, created_at, updated_at,
  active boolean NOT NULL DEFAULT true,     -- 0007: 手动下线
  pinned boolean NOT NULL DEFAULT false,    -- 0007: 排序键，置顶在前
  severity text CHECK (severity in (info,warning,critical)),  -- 0007
  expires_at timestamptz                     -- 0007: 到期即退出公开列表
)
```

生命周期由三个字段承担。公开列表只返回 `active` 且未过期的行（`listNotices` 的
`includeInactive` / `includeExpired`）：一条过了期的公告不是错误状态，是一条把话说完的
公告，所以它被过滤而不是被删——行还留在后台记录里。`pinned` 与 `severity` 只影响展示，
不影响是否可见。

### Contests store (`0004`)

```text
contests (
  id text PK,
  slug text UNIQUE NOT NULL,
  category, audience,
  featured, popularity, periodic,
  hidden, note_zh, note_en,
  payload jsonb NOT NULL,   -- Contest document (snake_case fields)
  updated_at, updated_by,
  verified_at, verified_by  -- 0007: 人工核对信号，与 updated_at 分开
)
```

Runtime reads/writes go through `src/lib/contests-store.server.ts`. Seed: when empty, import `src/data/contests.ts`.

### Declarative contest files (`data/contests/<slug>.json`)

The database is the runtime source of truth, but contest data can also be
reviewed and contributed as one JSON document per contest under
`data/contests/<slug>.json`:

- `npm run contests:export` writes every `contests` row to
  `data/contests/<slug>.json` in stable order (fixed key order, sorted season
  phases/tags, files sorted by slug, stale files pruned). Files contain only the
  public contest document — never favorites, private notes, hidden state, or
  verification stamps.
- `npm run contests:import -- --dry-run` validates every file first (JSON,
  slug/filename match, schema, categories, dates) and prints create/update
  counts without writing.
- `npm run contests:import` upserts idempotently. Unchanged files are skipped;
  updates deliberately leave `hidden`, `note_zh`, `note_en`, `verified_at`,
  `verified_by` and all user-owned tables (`favorites`, `contest_notes`)
  untouched.
- The script uses `pg` when `DATABASE_URL` is set and the embedded PGLite
  fallback (with `migrations/*.sql` applied) otherwise. Export falls back to the
  seed catalog when the table is empty.

`verified_at` 与 `updated_at` 是两件事，不能合并。重新核对一遍、结果一个字都没改，是一次
「确认它仍然准确」，不是一次内容变更；把它写进 `updated_at` 会让「多久没动过」和「多久没被
人看过」变成同一个数，于是每次核对都假装赛事被更新过。`verified_at` 为 `null` 表示从未核对，
UI 据此显示「未核对」而不是替它编一个日期。

`Contest` TypeScript shape: `src/data/types.ts` (`category`, `audience`, `format`, bilingual fields, `season`, `tags`, …). `category` is one of `oi`, `algorithm`, `ctf`, `systems`, `dev`, `online`, `ai` (AI / 数据科学, `catAi`). Stored rows may also expose `hidden`, `note_zh`, `note_en`, `updated_at`.

### Overrides (removed)

- `contest_overrides` is **dropped** by `0006_admin_completion.sql`.
- `hidden` / `note_zh` / `note_en` live on `contests` as real columns, which is where the admin console has always written them. The old table's only remaining read was the one-time legacy merge inside `ensureSeeded`; keeping it would imply an override mechanism that no longer exists. `contests` is authoritative, so no data was copied forward.

### Information sources (`0008`)

```text
contest_sources (
  id, contest_slug FK -> contests(slug) ON DELETE CASCADE,
  kind CHECK (kind in (official, registration, schedule, rules,
                       results, archive, aggregator, other)),
  href CHECK (href ~* '^https?://'),
  label_zh, label_en,        -- 读者看到的名字；留空时回退到域名
  note_zh, note_en,          -- 「站点已搬到 X」这类解释
  checked_at NULL,           -- 人最后打开核对过的日期；NULL = 从未核对
  broken boolean,            -- 标记而非删除：读者手里存的正是旧地址
  sort_order, created_at, updated_at,
  UNIQUE (contest_slug, href)
)
```

**为什么链接要变成行。** 目录里原本只有 `official_url` 加一个不分类型的
`extra_links` 数组，回答不了三个真问题：这是主办方自己的页面还是第三方聚合
（主办方一搬家聚合站就会过期）、谁上次打开核对过是什么时候、它是不是搬走了。
赛事级的 `verified_at` 回答的是另一个问题（「有人看过这场比赛」），而且三场
赛事共用 `noi.cn`，赛事级的时间戳对任何单个链接都没有意义。

**回填跑两遍，这是有意的。** 迁移里的回填覆盖已部署的库；运行时的
`ensureContestSources`（`src/lib/sources-backfill.server.ts`，挂在赛事写入路径上）
覆盖全新库。原因见该文件头：迁移在 `getSql()` 里执行，而目录是在那之后才播种
的，所以全新库上迁移看到的是空表。两边都是 `on conflict do nothing`，因此
人力填过的标签、分类、`checked_at` 和 `broken` 都不会被覆盖。

**`extra_links` 一律登记为 `other`。** 它们的 label 是「赛事日历聚合」这类手写
文本，从 label 猜类型等于伪造这张表唯一要守住的区分。在后台重新分类是一分钟
的事，而且那是一条 somebody 真的做过的判断。

### Reminders and corrections

```text
reminder_preferences (
  user_id PK,        -- 无行 = 默认值；读取路径不写库
  enabled boolean,
  lead_days int CHECK (lead_days between 1 and 90),
  favorites_only boolean,
  email_digest boolean,
  -- 0009: 个人收藏日历订阅令牌只存 SHA-256 + 前缀，原始 token 仅生成/轮换时返回
  ics_token_hash text UNIQUE NULL, ics_token_prefix text, ics_token_created_at timestamptz,
  -- 0009: 可选 DDL 推送渠道
  webhook_url text, webhook_channel CHECK (webhook_channel in ('generic','bark','feishu','telegram')),
  telegram_chat_id text
)

reminder_deliveries (  -- 0009: 提醒去重账本 / 0013: 可重试领取租约
  id, user_id FK -> user ON DELETE CASCADE,
  contest_slug, phase_key, target_date, channel,
  delivered boolean, error text, created_at,
  claim_token text, claimed_at timestamptz,
  UNIQUE (user_id, contest_slug, phase_key, target_date, channel)
)

feedback (
  id, user_id NULL,   -- 允许匿名：要求登录才能报 typo 是最有效的「收不到反馈」
  kind CHECK (kind in ('correction','question','bug','other','submission')),
  contest_slug NULL,  -- 站内纠错指向某场赛事时填
  body, contact NULL,
  payload jsonb NULL, -- 0010: kind='submission' 时的结构化投稿字段
  status CHECK (status in (...)),  -- 终态 resolved/rejected 不可回退
  resolution NULL, created_at, resolved_at
)
```

`kind = 'submission'` 来自公开 `/submit` 表单：中英文名、官网 URL、分类（含
`ai`）、受众、报名/比赛日期、简介与来源链接存进 `payload`，`body` 保存一份可读
摘要供后台队列直接展示。投稿复用反馈的限流桶（`agent_rate_limits` 中
`feedback:*` 前缀），后台 `/admin-console/feedback` 的「一键转正」会校验
`payload`、生成唯一 slug、写入 `contests` 并记录 `audit_logs`，同时把该反馈标记
为 `resolved`。`/archive` 则直接读取 `contests` 中 `hidden = false` 且
`statusOf(contest, today) === 'ended'` 的非周期赛事，不另建归档表。

`reminder_preferences` 用「没有行就是默认值」建模，所以读偏好不会在读路径上写库
（`defaultReminderPrefFor` 是 insert-on-conflict-do-nothing 后再选一次）。写偏好才建行。

### Community: comments and teams (`0011`)

Post-moderation: comments and team posts publish immediately and admins review
reports later, so writes are gated by a signed-in session in application code
rather than a review queue. Reads project rows through the pure helpers in
`src/lib/community.ts`, which strip user ids/emails from public shapes.

```text
contest_comments (
  id bigserial PK,
  contest_slug text NOT NULL,           -- no FK; comments follow contest visibility rules
  user_id text NOT NULL FK -> user(id) ON DELETE CASCADE,
  parent_id bigint NULL FK -> contest_comments(id) ON DELETE CASCADE,
  tag text NULL CHECK (tag in ('question','rules','experience','resource')),
  body text NOT NULL CHECK (char_length(body) between 1 and 1500),
  helpful_count int NOT NULL DEFAULT 0 CHECK (helpful_count >= 0),
  hidden boolean NOT NULL DEFAULT false,
  pinned boolean NOT NULL DEFAULT false,
  created_at, updated_at,
  -- indexes: (contest_slug, created_at desc), (parent_id), (user_id)
)

comment_helpful_votes (
  comment_id bigint FK -> contest_comments(id) ON DELETE CASCADE,
  user_id text FK -> user(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id),
  -- index: (user_id)
)

team_posts (
  id bigserial PK,
  contest_slug text NOT NULL,
  owner_user_id text NOT NULL FK -> user(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'team' CHECK (mode in ('team','study_buddy')),
  title text NOT NULL CHECK (char_length(title) between 3 and 120),
  roles_needed jsonb NOT NULL DEFAULT '[]'::jsonb,
  spots_total int NOT NULL DEFAULT 2,
  spots_left int NOT NULL DEFAULT 2,
  goal text NOT NULL CHECK (goal in ('learn','portfolio','award')),
  timezone text NOT NULL DEFAULT '',
  commitment text NOT NULL DEFAULT '',
  intro text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 800),
  contact_channel text NOT NULL CHECK (contact_channel in
    ('wechat','discord','telegram','email','github','other')),
  contact_value text NOT NULL CHECK (char_length(contact_value) between 1 and 200),
  status text NOT NULL DEFAULT 'open' CHECK (status in ('open','full','closed')),
  hidden boolean NOT NULL DEFAULT false,
  created_at, updated_at,
  CHECK (spots_total >= 2 and spots_left >= 0 and spots_left <= spots_total),
  -- indexes: (contest_slug, created_at desc), (owner_user_id, created_at desc),
  --          (status, created_at desc)
)

team_applications (
  id bigserial PK,
  post_id bigint NOT NULL FK -> team_posts(id) ON DELETE CASCADE,
  applicant_user_id text NOT NULL FK -> user(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role in
    ('ai_ml','algorithm','backend','frontend','security','systems','design','hardware','other')),
  intro text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 500),
  contact_channel text NOT NULL CHECK (contact_channel in
    ('wechat','discord','telegram','email','github','other')),
  contact_value text NOT NULL CHECK (char_length(contact_value) between 1 and 200),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status in ('pending','accepted','declined','withdrawn')),
  created_at, updated_at,
  UNIQUE (post_id, applicant_user_id),
  -- indexes: (post_id, created_at desc), (applicant_user_id, created_at desc)
)

community_reports (
  id bigserial PK,
  target_type text NOT NULL CHECK (target_type in ('comment','team_post')),
  target_id bigint NOT NULL,       -- polymorphic; no FK, resolved in app code
  reporter_user_id text NOT NULL FK -> user(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason in ('spam','harassment','scam','off_topic','other')),
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 500),
  status text NOT NULL DEFAULT 'open' CHECK (status in ('open','resolved','dismissed')),
  created_at, resolved_at, resolved_by text NULL FK -> user(id) ON DELETE SET NULL,
  -- indexes: (status, created_at desc), (reporter_user_id, created_at desc),
  --          (target_type, target_id)
)
```

**One-level replies.** The self-FK allows arbitrary depth, but the write handler
checks `canReplyToParent` (parent exists, same `contest_slug`, not hidden, and
itself top-level). Replies to a reply are rejected with "Replies can only be
one level deep / 仅支持一层回复". `helpful_count` is a denormalized counter kept
in sync with `comment_helpful_votes` (composite PK prevents double-voting).

**Contact privacy.** `team_posts.contact_channel`/`contact_value` and
`team_applications.contact_channel`/`contact_value` live in the database but are
projected out of every public read (`toPublicTeamPost`). The unlock matrix:

- A post's contact is visible only to the post owner or a viewer with an
  `accepted` application for that post.
- The owner sees an applicant's contact while the application is `pending` or
  `accepted` (to follow up), not after `declined`/`withdrawn`.
- An applicant sees the owner's contact **only** after `accepted`.

**Spots.** Accepting an application atomically decrements `spots_left` and flips
the post to `full` when it reaches 0; declining or withdrawing a previously
accepted application restores the spot. `(post_id, applicant_user_id)` is unique
so a user can apply to a post once.

### Auth security guards (`0012`)

```text
auth_login_guards (
  bucket_key text PK,          -- hashed/normalized subject bucket, never raw secrets
  scope text NOT NULL CHECK (scope in ('ip','email','reset','signup')),
  subject_label text NOT NULL DEFAULT '',   -- sanitized label for audit/display
  fail_count int NOT NULL DEFAULT 0,
  attempt_count int NOT NULL DEFAULT 0,     -- separate per-IP sign-in burst window
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempt_window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz NULL,
  last_failed_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- indexes: (scope, locked_until), (subject_label)
)
```

Persistent anti-brute-force layer in front of Better Auth, since its built-in
limiter is in-memory and per instance. It enforces progressive per-email lockout
(5 fails = 15m, 10 = 1h, 15+ = 24h), a per-IP failure cap (15 / 5m), a separate
per-IP sign-in burst cap counted in `attempt_count` (default 60 / 1m, override via
`ATLAS_AUTH_SIGNIN_IP_BURST_LIMIT`), and per-IP sign-up / password-reset
throttles. Successful sign-ins reset the email failure counter. Rows store only
counters and sanitized subjects — never passwords or raw session/reset tokens;
failures and lockouts are recorded in `audit_logs`.

### Agent tokens

```text
admin_api_tokens (
  id, name,
  token_prefix,          -- first 8 chars for display
  token_hash UNIQUE,     -- sha256 hex of full token
  scopes,                -- e.g. contests:read,contests:write
  user_id NULL,           -- 0007: 令牌绑定的用户；未绑定则不能碰个人资源
  webhook_url,           -- HMAC-SHA256 回调，赛事写入后派发
  created_by, created_at, last_used_at, revoked_at
)
```

Minted values look like `atlas_<base64url>` (`mintApiTokenValue` in `src/lib/agent/auth.server.ts`).

`user_id` 是个人资源的唯一入口。绑定之后，收藏/备忘/反馈这三个 Agent 端点才可用，
且只能读写该用户自己的行；未绑定的令牌调这些端点返回 403 `token_not_user_scoped`，
**不回落到默认身份**。理由很直接：曾经用 `?user=` 参数，任何一枚有效令牌都能读写
任意用户的收藏。`reminders?scope=all` 是唯一对未绑定令牌开放的例外——截止日期从公开
目录推导，不含任何私人内容。

### Meta and audit

- `system_meta` — e.g. `bootstrap_admin_user_id`
- `audit_logs` — actor, action, target, detail jsonb, IP/UA, created_at
- `signup_rate_limits` — bucketed registration throttling
- `auth_login_guards` — persistent auth anti-brute-force state (`0012`): per-email/IP/reset/signup buckets with lockout windows (`fail_count`, `attempt_count`, `locked_until`)

## Derived (not stored)

Contest **status** (`statusOf` in `src/lib/contest.ts`) is computed from season windows and Asia/Shanghai calendar date; `periodic` contests are treated as recurring.
