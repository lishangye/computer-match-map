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

**These credentials are temporary.** Rotate or change the password before any shared or production deployment. Ordinary registration only creates `user` role accounts.

Both fields are overridable by environment, and the console **names the variables without printing a value**:

| Variable | Effect |
|----------|--------|
| `BOOTSTRAP_ADMIN_EMAIL` | Overrides the seeded address. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Overrides the seeded password. In production a value shorter than `minPasswordLength` logs a loud error rather than silently creating a weak account. |

`minPasswordLength` is now **8**, not 5. It was 5 so the hard-coded `admin` seed would pass; the correct fix was to make the password overridable, not to keep the floor low enough for a five-letter default. The default itself is intentionally left working — rewriting it on boot would lock an operator out of their own deployment — so rotating it stays a real step, and the footer says so without printing what the password is.

**The password is never rendered in the UI.** It used to be printed in the console footer and on the overview page — meaning any screen share, screenshot or bug report leaked the admin login. The account is named in the interface; the password is only ever known to whoever set it.

## Navigation

| Route | Purpose |
|-------|---------|
| `/admin-console` | Overview counts (users, admins, sessions, notices, favorites, audits, hidden contests) |
| `/admin-console/contests` | Full contests CRUD, batch edits, season/link editors, popularity-order preview |
| `/admin-console/sources` | Information-source registry: classify, date, and mark links broken; "needs attention" sweep |
| `/admin-console/notices` | Create / **edit** / delete bilingual site notices, with lifecycle (severity / expiry / pinned / active) |
| `/admin-console/favorites` | Who favorited what, grouped per user |
| `/admin-console/users` | List users; edit name, email, and password; promote/demote role; revoke sessions; locked-account badge and one-click unlock |
| `/admin-console/sessions` | Active Better Auth sessions (IP / UA); delete one; login guards panel (locked / failed email & IP buckets, unlock, recent auth failures) |
| `/admin-console/api-tokens` | Mint / revoke Agent API tokens; webhook delivery log |
| `/admin-console/feedback` | Reader corrections queue: triage, resolve / reject with a note |
| `/admin-console/community` | Community moderation: reports (resolve / dismiss), hide or pin comments, hide team posts; each list capped at 100 |
| `/admin-console/logs` | `audit_logs` viewer, filters and CSV export |
| `/admin-console/backup` | Whole-site export (contests + notices) and full audit CSV |

Server entry points live in `src/lib/admin/console.functions.ts`. Client-side helpers are split by concern:

| Module | Role |
|---|---|
| `pagination.ts` | Pure page clamping and the `Paged<T>` envelope |
| `csv.ts` | CSV building, formula-injection guard, truncation reporting |
| `sql-where.ts` | Parameterized dynamic filters (see “Dynamic SQL” below) |
| `contest-diff.ts` | Pure before/after diff for a contest write |
| `season-editor.ts` | `season` / `extra_links` encode-decode-validate |
| `bulk.ts` | Batch-edit payload validation |
| `popularity.ts` | Rank preview, matching the public `hot` sort |
| `ui.tsx` / `paging-ui.ts` | Components vs. hooks/download helper (Fast Refresh) |

Server entry points for the source registry live in their own module,
`src/lib/admin/sources.functions.ts`, not in `console.functions.ts`. That module is
imported by the client (`AtlasProvider` calls `listPublicContests`), so a plain
runtime export from it drags `bootstrap-admin.server` into the browser graph and
fails the build's import-protection check — `assertAdmin` is duplicated in its five
lines for the same reason.

## Information sources

`/admin-console/sources` is the screen for “where these dates come from”. Filters
(`?slug=`, `?state=`, `?kind=`, `?q=`) live in the URL, because this is the screen an
operator works down a list on and losing the filter to a refresh is what sends
people back to a text file. It is deliberately not paginated: the whole registry is
one query with the filters in SQL, and `consoleListSources` is where `limit`/`offset`
would go if it ever outgrows a screen.

Three rules the screen enforces, each of which was a bug first:

- **Marking as checked is a separate, one-shot action.** The "我刚打开过这个链接" box
  is never pre-ticked and never stays ticked. Saving a label is not evidence that
  anybody opened the page, and `consoleSaveSource` carries `checked` through to
  `checked_at` only when it is explicitly sent — re-saving preserves the existing
  stamp rather than clearing or re-dating it.
- **An unchecked link shows no date, anywhere.** `checked_at` is null until somebody
  really opened it, and it renders as 未核对 rather than borrowing today's date or
  the contest's write time. A link nobody has opened and one opened this morning
  must not be able to look the same.
- **Broken is a flag, not a delete.** A site that moved is exactly the link a reader
  has bookmarked; the row stays and the note explains what happened. "从清单移除"
  exists and is destructive, and the confirm dialog says plainly that saving the
  contest will register the link again as long as the catalog still lists it.

The "needs attention" panel is a `left join` from `contests`, so a contest with
**no** registered source is the first thing on the screen rather than invisible.
The coverage counts there answer a different question from `coverage.state`: a
contest whose only sources are aggregators has no authoritative source whatever its
`verified_at` says, which is what `lacksFirstParty` reports.

## Lists are paged and say so

Each list takes `{limit, offset}`, clamps both, and returns `{rows, total, limit, offset}`. The page renders “第 21–40 条 / 共 137 条” and, when rows remain, “（还有 N 条未显示，请翻页或导出）”.

This is a rule, not a preference. The lists previously capped themselves at 100 or 200 rows with no offset and no total, so past that size the console showed a prefix and **looked complete**. For an audit log that is the worst possible failure: it cannot be detected from the UI, and it removes exactly the history you opened the page to find.

Exception: the `/admin-console/community` moderation lists are not paged yet. `adminListCommunityModeration` caps each of its three lists at 100 rows (reports with open first, comments with pinned first, team posts newest first) and returns no total or offset.

## Contests CRUD

UI: `/admin-console/contests`.

- List + search
- **Create / edit** full `Contest` fields
- **Hide** toggle and operator notes (`note_zh` / `note_en`)
- **Delete** (with confirmation)
- **Batch** hide / feature / re-rank up to 100 contests at once
- **Popularity order preview** (see below)
- **Mark as verified** (see below)

### Every write records a diff

A contest edit writes `audit_logs` with the field-level before/after diff (`contestDiff` in `src/lib/admin/contest-diff.ts`), not just “somebody edited this”. Previously the log could tell you *that* a contest changed and *when*, which is not enough to answer the only question anyone opens the log for: what actually changed.

The diff compares `season` and `extra_links` as sets keyed by phase / key, so reordering two rows is not reported as every row changing, and `updatedAt` is excluded — a diff that includes the write's own timestamp is noise in every single entry.

### Verified is separate from updated

**Mark as verified** stamps `contests.verified_at` / `verified_by` and nothing else. The public detail page turns that into a trust signal, and shows “未核对 / not verified” when it is null rather than inventing a date.

Re-checking a contest and finding nothing wrong is a real, frequent event, and folding it into `updated_at` would make “nobody has looked at this in a year” and “somebody looked yesterday” indistinguishable. Trust is computed by `trustSignals` in `src/lib/trust.ts`: verified outranks age, a verified record stays verified however old it is (the label carries its date so a reader can judge), and only `stale` / `unknown` render a warning — a warning shown on every card is the same as no warning at all.

Persistence: table `contests` via `src/lib/contests-store.server.ts`. Static `src/data/contests.ts` is only the empty-table seed.

### Season and extra-links editors

`season` and `extra_links` are **structured row editors**, not raw JSON textareas. The textareas were replaced because a malformed array produced one message — “season JSON 无效” — naming neither the phase nor the character, and a stray bracket could drop every phase while still reading as a successful save.

Each row validates on its own and errors name the row and the field: `第 2 行 · 结束日期：早于开始日期 2026-10-05`. Rules:

- dates must be real calendar days (`2026-02-30` and `2025-02-29` are rejected, not silently rolled over)
- `end` must not precede `start`
- `phase` must be one of `PHASE_KEYS`
- extra links must be `http:` / `https:` — the detail page renders them as anchors, so a `javascript:` href editable from the console is stored XSS

The rules live in `src/lib/admin/season-editor.ts` as pure functions and are unit-tested; the component only renders.

### Batch edits

Select rows, then choose *hidden*, *featured* and/or *popularity*. Each field is tri-state: an untouched checkbox means **leave alone**, which is different from `false` (set to false). A request that changes nothing is refused rather than reported as success, and a malformed slug aborts the whole batch — half-applying is worse than refusing.

### `popularity` is manual, and load-bearing

`popularity` (0–100) is hand-entered and is the default order of the public list, the `hot` sort key, and the tie-break for the `start` / `deadline` / `relevance` sorts. Nothing derives it from favorites; the two are unrelated, and the console now labels the preview accordingly instead of sitting an unexplained `hot 78` next to a real `favorites 3`.

`consoleRankedContests` returns the catalog in the order the public `hot` sort would produce it, with ties marked, so the consequence of an edit is visible before saving.

## Notices

Create, **edit**, and delete. Editing was the missing operation: correcting a typo previously meant delete-and-republish, which reset `created_at` and `author_id` and left `admin.notice_delete` as the only trace. An edit keeps the original authorship, sets `notices.updated_at`, and writes `admin.notice_update` with the before/after values.

Both language bodies render in the list. The English body was selected and typed but never displayed, so an operator could not proof what English readers actually see.

### Lifecycle

A notice has an end, and the console says when. Each row carries `severity` (`info` / `warning` / `critical`, rendered in that colour), `pinned` (sorts above the rest), `expires_at`, and `active`. The public list returns only rows that are active and unexpired; an expired notice is filtered out and **kept**, not deleted. “It finished saying what it had to say” is not an error state, and the row stays in the console as a record.

One-click buttons set the common cases (clear the expiry, expire in 7 / 30 days, deactivate, reactivate); the fields stay editable for everything else.

The same notices are the payload of `/feed.xml` and `/atom.xml`. A reader who wants to follow the site used to have to load the home page and hope.

## Favorites

`/admin-console/favorites` lists favorites grouped per user: name, email, count, the slugs, and when they were last added. The dashboard’s “收藏 Favorites” card points here.

Before this, favorites existed only as a per-contest total on the contest list — you could see that three people favorited `noip` and not who, when, or what else they had favorited. Favorites are the only user-initiated data the site collects.

`contest_notes` is deliberately **not** exposed. It is keyed by user and holds notes users write for themselves.

## API tokens

UI: `/admin-console/api-tokens`.

1. Enter a name; optional scopes (default `contests:read,contests:write`).
2. Create — **full token shown once**, shape `atlas_…`. Copy immediately.
3. DB stores `token_prefix` + SHA-256 `token_hash` only (never the raw secret again).
4. Revoke from the list (`revoked_at`).

Optional env fallback (no DB row): `ATLAS_AGENT_TOKEN` or `ADMIN_API_TOKEN` — see [agent-api.md](./agent-api.md).

### Binding a token to a user

The mint form takes an optional **user id**, stored on `admin_api_tokens.user_id`. A bound token can read and write that user's own favorites, notes and feedback through the Agent API.

Binding is an attribute of the token, never a request parameter. A `?user=` argument would have let any valid token touch any user's favorites. An unbound token asking for a personal resource gets 403 `token_not_user_scoped` and is not quietly served a default identity.

### Webhooks

`webhook_url` is validated at mint time (HTTPS public addresses; loopback may use HTTP for a local receiver, while private ranges, `.internal`/`.local` names and the cloud metadata address are refused immediately) and is dispatched on every agent mutation. When `ATLAS_WEBHOOK_SECRET` is set, `X-Atlas-Signature` carries an HMAC-SHA256 over `<timestamp>.<raw body>`. Delivery failure never fails the mutation — the write is already committed, and a 500 would invite the client to retry a create.

The **投递记录** panel on the same page lists every attempt: event, target slug, URL, status, duration, and error, paged and filterable by `token_id`. The table, the writer and the query function all existed while nothing could read them, and the form field was labelled “预留” — so a callback that had been 404ing for a month was indistinguishable from one that worked.

## Audit

Mutating admin and agent actions append to `audit_logs` (login-related, role changes, notices, contest CRUD/batch, `agent.contests.*`, etc.).

`/admin-console/logs` filters on `action` **prefix**, `actor`, `target_type`, `target_id` and a date range, all AND-combined, with a real total and working pagination. `user_agent` renders on every row — it was stored and typed but never shown, even though the sessions page displays the same field, and a log entry you cannot attribute is one you cannot act on.

**Export** writes CSV for the whole filtered set (not the visible page — a page size is a reading aid, and an incident reconstruction that stops at page 1 of 7 is not a reconstruction). The file carries a UTF-8 BOM so Excel reads Chinese correctly, and `csv.ts` prefixes any cell starting with `=`, `+`, `@`, TAB or CR with `'`. This is reachable, not theoretical: `user_agent` is whatever the client sent.

## Feedback queue

`/admin-console/feedback` is where reader corrections land. Submissions come from the contest detail page (a wrong date, a stale link, a wrong category) or the Agent API, and may be **anonymous** — requiring a login to report a typo is the most reliable way to receive none. Abuse is bounded by rate limiting, not by a login wall.

Each row shows kind, the contest it points at, the body, the contact the submitter chose to leave, and a status. Transitions are validated by `canTransition` / `assertTransition` in `src/lib/feedback.ts`, and `resolved` / `rejected` are **terminal** — including terminal → terminal. Relabelling a handled report as ignored rewrites history rather than recording a new decision. The list is exportable as CSV for the same reason the audit log is.

This is the intake half of a capability the site lacked outright: a reader who saw a wrong date had no way to say so, and the operator had no way to know the date was wrong.

## Community moderation

`/admin-console/community` is the post-moderation surface for contest comments and the team-up board. Comments and team posts publish immediately; this screen handles the report queue (resolve / dismiss with audit), hides or pins comments, and hides or unhides team posts. It is linked from the console navigation as “社区 Community”.

Each report row resolves its target summary and hidden flag directly from the report's target id rather than from the 100-row comment/team-post lists, so an older target still shows its context (even when hidden). A deleted target renders without a summary or hidden state instead of breaking the list.

The users page shows a locked badge for accounts currently locked out by `auth_login_guards` and offers one-click unlock (`consoleUnlockAuthGuard`, recorded as `admin.auth_guard_unlock`). The sessions page lists the locked / failing guard buckets (email, IP, signup, reset) with an unlock button, plus recent auth failure/lockout audit events. Unlocking deletes the bucket, clearing its failure count and lockout.

## Mail is not configured, and the operator should be told

A banner appears in the console when no mail provider is configured. `sendMail` never throws — with nothing configured it logs and returns `delivered: false` — so a reader asking for a password reset is told the same neutral “if the account exists, we sent a link” either way. That is correct for anti-enumeration and completely invisible to the person who could fix it.

The signal is therefore **not** shown to readers (it would leak whether an account exists) and **is** shown here, on the one screen the operator already opens. If the probe itself fails, the banner renders `null` rather than asserting a configuration it could not read.

## Backup

`/admin-console/backup` exports the whole catalog and all notices as one JSON file. Before this, everything editable was only reachable one record at a time and there was no way to take a copy — a bad bulk edit was corrected by retyping.

**What is not in it, stated on the page:** user accounts, password hashes, sessions and IPs, API tokens, audit logs (exported separately as CSV). A convenience export that quietly carried credentials would be the site’s worst data-exfiltration path.

## Dynamic SQL

`src/lib/db.ts` exposes a deliberately minimal `Sql` surface: a tagged template that concatenates string parts and binds each interpolated value as a `$N` parameter. It does **not** support postgres.js-style nested fragments, so

```ts
const where = q ? sql`and name ilike ${q}` : sql``;
const rows = await sql`select … where true ${where}`;   // binds the fragment as a value
```

does not compose a condition — it fails at the database. Dynamic filters are built as text plus params by `whereBody()` in `src/lib/admin/sql-where.ts` and passed to `sql.query(text, params)`. Each part is written with local `$1…$n` numbering and renumbered into place, so a caller never tracks a global parameter counter. The renumbering is unit-tested, including the two-digit `$10` case.

**`whereBody` owns the conjunction.** Parts are joined with ` and `; a caller never writes one itself. They used to be joined with a bare space, which produced `where a = $1 b = $2` — not a statement Postgres accepts. It survived because every test fixture passed exactly one part and because four assertions pinned the broken output verbatim, which reads as a guarantee. Three call sites ship a multi-part filter (the public notice list, the audit log, the feedback queue), so all three were one filter combination away from a 500. There is now a test whose only subject is the conjunction.

## What is deliberately not administered

| Table | Why |
|-------|-----|
| `agent_rate_limits` | Self-managing Agent API / community quota window counters. A management surface would invite edits that break the limit's semantics; a throttled client waits out its window. |
| `signup_rate_limits` | Legacy sign-up window table; live sign-up, sign-in and password-reset throttling moved to `auth_login_guards`, which is visible and unlockable on `/admin-console/sessions` (and per-user unlock on `/admin-console/users`). |
| `system_meta` | One key, `bootstrap_admin_user_id`. No UI warranted. |
| `contest_overrides` | **Dropped** in `migrations/0006_admin_completion.sql`. The admin write path moved `hidden` / `note_zh` / `note_en` onto `contests`; the only remaining read was the one-time legacy merge inside `ensureSeeded`. Keeping a table whose name implies an override mechanism that no longer exists is worse than removing it — the next reader assumes two sources of truth and looks for the one that is not wired up. `contests` is authoritative, so no data was copied forward. |

Site-wide configuration (name, navigation, copy) is **not** in the database — it lives in code (`src/i18n/dictionary.ts`, components) and the public origin comes from `ATLAS_PUBLIC_ORIGIN`, so changing it means a deploy. That is a deliberate trade: the operational surface an admin can change is contests, notices, accounts, feedback, and the source registry, and nothing else.
