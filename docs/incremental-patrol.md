# 无凭据增量巡检（Incremental Patrol）

`scripts/patrol/cli.mjs` 是一个仅依赖 Node.js 22 内置模块的轻量、只读、无凭据增量采集 CLI，用于在人工审批之前发现并复核赛图（Contest Atlas）的赛程变化与新候选。它**不会写数据库、不会应用审批、不会修改已有赛事或官方核对状态**；输出是本地 JSON 报告，供现有审批/人工复核流程消费。

这套工具独立于站点运行时：不修改 `package.json`、`src/`、已有测试/CI 或线上配置。缓存默认写在仓库之外，CLI 也会拒绝把缓存目录放到 git 工作区内。

## 设计目标与边界

- **无凭据、只读**：只发 `GET`，不发送 Cookie、Authorization 或任何账号凭据，不执行 JavaScript，不登录、不提交表单。
- **默认受信来源**：只请求内置受信来源（HackathonTracker RSS、AtCoder 公开赛程、CTFtime 公开 API）；普通官网页面必须显式使用 `--official` 才会上限受控地检查输入里的 https `official_url`。**`http://` 官网不会被抓取**，会记入 `skipped`（`unsupported_http_official`）与 `manual_verification.unsupported_http_official_sites`。
- **SSRF / 重定向防护**：所有链接（包括重定向目标）逐跳校验；只允许 http/https，拒绝凭据、内网/回环/链路本地/云元数据/保留地址、单标签主机名、非 80/443 端口和危险主机后缀；DNS 解析出的所有地址都必须是公网地址，并在真正连接时固定已校验地址。https 到 http 的降级重定向直接被拒绝。
- **公共网络约束**：默认超时 15s、单响应 1 MiB、并发 2、单次最多 8 个来源；临时网络错误最多重试 1 次；遇到 403/429 立即停止该来源（默认 72h 冷却），不绕过拦截。
- **不把失败当删除或无变化**：403/429、超时、解析失败、JS 壳页面、空响应守卫、时间不确定或无效原生 ID 的条目都会进入 `blocked`；缓存保留最后一次可信快照，绝不产生“删除”结论。
- **304 不掩盖未批准变更**：304 只更新检查时间，分类始终拿缓存里最后一次可信快照与当前输入重新做差异比较；因此未批准的 `changed` / `new` / `conflict` 在 304 或来源失败后仍会再次出现在报告里（带 `from_retained_snapshot: true`）。
- **缓存不存全页、不把整页交给模型**：缓存只保存 URL、ETag/Last-Modified、稳定摘要、完整解析后的结构化观测（用于轮转与复核）和短证据（官网正文摘要不超过 220 字符）；报告只带短证据和字段差异，不会整页发给模型。
- **官网日期只取赛程语境**：普通官网只提取带有明确赛程语境（deadline/closes/phase/timeline/schedule/报名/截止/阶段等）的日期，忽略新闻、文章、页脚、版权、Last updated/Posted 等日期；时区按完整 `UTC/GMT±HH[:MM]` 解析（`UTC+2`/`GMT+9:30`/`UTC−5` 等不会被误标成 UTC 零偏移；`UTC±2` 视为歧义）。当某个日期邻近且仅有一个明确截止时刻+明确偏移时，按该时刻精确换算到上海日历日（如 `31 March 2027 18:00 Paris time (UTC+2)` → 上海 `2027-04-01 00:00`，不跨天例 `31 March 2027 10:00 UTC-5` → 上海 `2027-03-31 23:00`）；明确标注 AoE（UTC−12）的结束日期在无时刻时按原截止日 +1 天换算。多时区混合、`UTC±`、缺少时刻/时区不一致等歧义一律不猜测并标记 `timezone_confidence: "ambiguous"`（或 `none`），进入 `official_schedule_review` 待人工核验；若抽取的是目录日期子集、或时区不明确导致与现有日期集不一致，只输出 `official_schedule_review` 待人工/AI 核验（`review_only: true`, `apply_allowed: false`），**绝不自动提议覆盖整个 season 日期集合**。
- **原审批与官方复核不变**：所有条目都标记 `approval_required` 与 `approval_status: "not_applied"`；报告附带 `approval_flow` 说明仅提议、写入前需人工再核对 `proposed_diffs[].current`、来源时间和官方来源，再走现有审批流程；本工具不写 `verified_at`、不写入竞赛库。
- **跳过与被阻断区分**：TTL/周期内 `fresh` 跳过的可信快照仍可复核待审批项，带 `from_retained_snapshot: true` 但 `source_blocked: false`；只有 403/429/解析失败/JS 壳/超时等真正阻断来源才 `source_blocked: true` 并保留 `blocked` 条目。采集解析版本变化（`configVersion`）会自动失效该来源旧缓存与旧快照并完整重取。

## 来源、原生 ID 与时区

| 来源 ID | URL | 解析与原生 ID | 说明 |
| --- | --- | --- | --- |
| `hackathon-tracker-new` | `https://hackathontracker.com/feeds/new.xml` | RSS `guid` → `hackathontracker:<guid>`（如 `hackathontracker:devpost:30119`） | 完整解析全部 item（通常约 60 条），标题、链接、报名截止日（日期粒度）、`$N in prizes` 奖金 |
| `hackathon-tracker-best-odds` | `https://hackathontracker.com/feeds/best-odds.xml` | 同上 | 完整解析全部 item（通常约 18 条）；与 `new.xml` 同一 `guid` 按原生 ID 合并 |
| `atcoder-upcoming` | `https://atcoder.jp/contests/` | 链接 `/contests/<id>` → `atcoder:<id>`（如 `atcoder:abc491`） | 解析 Upcoming Contests 表格，`+0900` 起止时间转 Asia/Shanghai，含 `start_time`/`end_time` |
| `ctftime-events` | `https://ctftime.org/api/v1/events/?limit=100&start=...&finish=...` | 数字 `id` → `ctftime:<id>`（如 `ctftime:3511`） | 查询窗口按 UTC 日对齐（前 1 天到下 30 天），UTC 起止时间转 Asia/Shanghai；`limit=100`，若返回条数触及上限会明确记 `source_limit_reached` / `incomplete_sources` 待复核 |
| `official:<slug>` | 输入里的 https `official_url` | 针对该赛事的官网正文/赛程语境日期 | 仅在 `--official` 时启用；按规范化 URL 去重，多个赛事共用同一 URL（含末尾斜杠变体）只抓取一次并共享快照；与内置可信来源 URL 相同（如 `https://atcoder.jp/contests/` 与 `atcoder-upcoming`）时不再重复创建官网源；抓取保留原始 URL 末尾斜杠以避免无谓重定向；`http://` 站点跳过并列入人工核验范围 |

- 所有时间统一转换为 `Asia/Shanghai`（固定 +08:00，无夏令时）的日历日与可选 `HH:mm`，与站点 `season.start/end/start_time/end_time` 对齐。
- 没有具体时刻的来源（例如 HackathonTracker 的 `Closes Jan 9, 2027`）标记为 `date_confidence: "date_only"`，只提出 `end` 日期，不伪造 `start` 或时刻。
- 来源原生 ID 必须是 1–200 个可打印 Unicode 字符；拒绝控制字符、孤立代理项、非字符，不截断；不合法条目进入 `blocked`（`invalid_event_id`）。
- 匹配优先级：① 季节上的持久 `event_id` 精确匹配（或季节备注 `note_zh`/`note_en`、输入链接中可信平台的赛事链接：`atcoder.jp/contests/<id>`、`ctftime.org/event/<id>`，以及备注里的精确 URL）→ ② 输入 `official_url` / `extra_links` 精确 URL 匹配；不会仅凭标题、同日或“第一条”猜测赛次。
- 匹配到已有赛事后，**只提议目标赛次（`season[index].field`）改期**，不替换旧 `event_id`/UID，也不再用整个 `season` 数组覆盖既有记录。
- 对无原生 ID/链接的周期平台聚合记录（如 `ctf-calendar` 对应 `ctftime.org`），未匹配到具体赛次时不会误建独立新赛事，也不会仅凭同日错配；输出 `conflict` + `kind: "append_season_suggestion"`，建议人工向目标周期记录追加一个 season。
- 同一平台的多场真实比赛（不同 `event_id`/不同季节）不会被互相标记为冲突；冲突只发生在同一原生 ID 字段不一致、同一具体赛次被不同来源给出不同日期、或一个观测命中多个候选。
- 不同届同标题的不同 `event_id` 不会被按标题合并；新候选的建议 `slug` 用有界递增后缀处理冲突，长标题不会死循环。

## 官网页面周期分级（Asia/Shanghai 自然日）

官网来源不再固定 3× TTL，而是按上海自然日分级，避免不同抓取时分导致次日 08:30 因差几分钟被误跳过：

| 条件（赛事的 `start`/`end` 相对今天） | 周期 | 到期规则 |
| --- | --- | --- |
| `periodic`、无日期、或任一 start/end 距今 ±7 天内（含进行中、近 7 天刚过期） | `daily` | 上海日历日变化即到期（不要求满 24 小时） |
| 最近日期在 8–30 天内 | `every_2_days` | 相隔 2 个上海自然日到期 |
| 最近日期在 31 天以后（或更早前已过期很久） | `weekly` | 相隔 7 个上海自然日兜底 |

- 缓存 `next_due_at` 对齐上海自然日 00:00（UTC 前一日 16:00Z）；`fresh` 跳过的来源不会发起请求。
- 官网正文日期解析细节：只扫描带赛程关键词的行（或紧邻赛程关键词的日期行），按子句排除 News/Posted/Published/Updated/Archive/© 等日期；支持 `YYYY-MM-DD`、`YYYY年M月D日`、`Dec 14, 2026`、`14 Dec 2026`、`Dec 14, 2026 – Jun 13, 2027`、`31 March 2027` 等；时区识别严格区分 `UTC`/`GMT`、正负偏移 `±HH[:MM]`、AoE（UTC−12）、Asia/Shanghai 等，绝不把 `UTC+2` 当作 UTC；时刻/时区优先取日期同行，其次取同一日期行前后邻近且不含其他日期的行，若邻近窗口出现多个不同时刻或时区则标记歧义不换算。明确、邻近且唯一的时刻+偏移按精确换算；AoE 无时刻的结束日按 +1 天（例：Jun 13/20/30 2027 AoE → Jun 14/Jun 21/Jul 1 上海日期）。只有当官网抽取日期覆盖当前目录的全部日期（可含额外截止里程碑）且不存在换算歧义时才视为无日期差异；严格子集/时区不明确/混合歧义/不一致都只列入 `conflict` 的 `official_schedule_review` 待核验。
- Feed 来源若 `--ttl-hours` 为 24 的整数倍，也按上海自然日计算到期，默认每日一次；其他小时数仍按精确时长。
- `--force` 忽略新鲜度与普通失败退避做强制复查，但仍尊重 403/429 停用窗口、不支持的 `http://` 官网与安全限制。

## 输入格式（脱敏 JSON）

接受三种形状：JSON 数组、`{ "contests": [...] }` 对象，或单个赛事对象。只保留下列已知字段，其余字段会被丢弃，不读取任何凭据或运行环境。

```json
[
  {
    "slug": "example-contest",
    "name_zh": "示例赛事",
    "periodic": false,
    "official_url": "https://example.org/contest",
    "extra_links": ["https://example.org/contest/rules"],
    "prize_usd": 5000,
    "season": [
      {
        "year": 2027,
        "phase": "contest",
        "start": "2027-01-02",
        "end": "2027-01-02",
        "start_time": "20:00",
        "end_time": "21:40",
        "note_zh": "可选备注，可包含可信平台赛事链接",
        "note_en": "Optional note; URLs in notes are used only for matching",
        "event_id": "atcoder:abc491"
      }
    ]
  }
]
```

约束：

- `slug` 必须匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$` 且唯一；`name_zh` 必填（1–300 字符）。
- `periodic` 可选布尔；`prize_usd` 可选非负数字；`extra_links` 可选数组（字符串或 `{href}`），每条都做 URL 安全检查。
- `season[].phase` 只能是 `registration | prelim | regional | final | contest | workshop`；`start`/`end` 是真实日历日 `YYYY-MM-DD` 且 `end >= start`；`start_time`/`end_time` 是 `HH:mm`。
- `season[].event_id` 可选；若提供必须是 1–200 个可打印字符，拒绝控制字符/无效 Unicode，且**不截断**；建议使用源输出中的持久 ID（`atcoder:abc491`、`ctftime:3511`、`hackathontracker:...`）。
- 可选字段缺失是允许的；源观测缺少字段时**不会**提议删除输入里已有的值。

## CLI 命令

无需安装额外依赖，在仓库根目录运行：

```bash
# 1) 只校验并脱敏输入，不联网、不写缓存
node scripts/patrol/cli.mjs validate --input input.json

# 2) 离线计划：根据缓存/时间/周期/退避/优先级计算 due 与 skipped，不联网、不写缓存
node scripts/patrol/cli.mjs plan --input input.json --cache-dir ~/.cache/atlas-incremental-patrol

# 3) 联网巡检（默认只抓受信来源，写缓存与报告）
node scripts/patrol/cli.mjs run --input input.json \
  --cache-dir ~/.cache/atlas-incremental-patrol \
  --out /tmp/atlas-patrol-report.json

# 4) 同时检查输入赛事的 https 官网公开页面（http:// 站点跳过并列入人工核验）
node scripts/patrol/cli.mjs run --input input.json \
  --cache-dir ~/.cache/atlas-incremental-patrol \
  --official --out /tmp/atlas-patrol-report.json

# 5) 只跑指定来源 / 限制报告窗口 / 强制复查（不绕过 403/429 停用冷却）
node scripts/patrol/cli.mjs run --input input.json \
  --sources atcoder-upcoming,ctftime-events \
  --max-sources 4 --max-items 5 --force --out /tmp/atlas-patrol-report.json

# 6) 离线固定样本可复验（不访问网络）
node scripts/patrol/cli.mjs run \
  --input scripts/patrol/fixtures/offline/input.json \
  --fixture-dir scripts/patrol/fixtures/offline \
  --cache-dir "$(mktemp -d)" --official \
  --now 2026-12-29T10:00:00Z --out /tmp/atlas-patrol-offline.json

# 7) dry-run：照常抓取/分类并输出报告，但不写缓存
node scripts/patrol/cli.mjs run --input input.json --dry-run --out /tmp/atlas-patrol-dry.json
```

主要参数：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--input <file|->` | 必填 | 输入 JSON；`-` 从 stdin 读取（上限 5 MiB） |
| `--out <file>` | 输出到 stdout | 原子写入 JSON 报告 |
| `--cache-dir <dir>` | `$XDG_CACHE_HOME/atlas-incremental-patrol` 或 `~/.cache/atlas-incremental-patrol` | 必须在任何 git 工作区之外，否则退出码 2 |
| `--fixture-dir <dir>` | 无 | 离线固定样本目录（`<source-key>.body` + `.json` 元数据），完全不联网 |
| `--now <ISO>` | 当前时间 | 可复现测试/回放时钟 |
| `--force` | 关 | 忽略新鲜度与普通失败退避；仍尊重 403/429 停用窗口和不支持来源 |
| `--official` | 关 | 将输入赛事的 https `official_url` 作为额外来源；`http://` 跳过并列入人工核验 |
| `--sources <ids>` | 全部受信来源 | 逗号分隔的来源 ID；未知 ID 报错退出 2 |
| `--max-sources <n>` | 8 | 单次最多抓取来源数；周期/紧急来源优先，其余记入 `skipped`（`max_sources`） |
| `--ttl-hours <n>` | 24 | Feed 新鲜度；官网使用上海自然日分级周期 |
| `--max-items <n>` | 10 | 每个观测来源的报告窗口；完整读取全量 feed 后按优先级排序并轮转窗口，高奖金/近期/变更优先，未选中的记 `skipped`（`item_cap` + `rotated`），待审批项仍保留在 `pending` |
| `--timeout-ms` / `--max-bytes` / `--concurrency` | 15000 / 1048576 / 2 | 网络与资源上限 |
| `--dry-run` | 关 | 不写缓存；报告仍可写 `--out` 或 stdout |

退出码：`0` 成功；`2` 非法输入/用法/缓存目录在仓库内；`3` 缓存被另一个写者锁定；`4` 输出/缓存写入失败。

## 输出报告

```jsonc
{
  "schema_version": 1,
  "generated_at": "2026-12-29T10:00:00.000Z",
  "now": "2026-12-29T10:00:00.000Z",
  "dry_run": false,
  "plan_only": false,
  "policy": {
    "trusted_sources_only": true,
    "read_only": true,
    "javascript_execution": false,
    "approvals_applied": false,
    "no_deletion_on_error": true,
    "official_cadence": "shanghai_calendar_day_tiers: daily(periodic/no-date/±7d), every_2_days(8-30d), weekly(31d+)",
    "full_pages_sent_to_model": false,
    "evidence_mode": "short_excerpt_and_field_diffs_only"
  },
  "input_digest": "<sha256>",
  "summary": {
    "http_requests": 8, "retries": 0, "bytes_fetched": 4527,
    "changed": 3, "new": 3, "conflict": 0, "blocked": 0,
    "unchanged": 4, "due": 8, "skipped": 0, "needs_ai_review": 5,
    "pending": 6, "pending_rotated": 0, "incomplete_sources": 0, "sources_invalidated": 0,
    "cache_loaded": false, "cache_written": true
  },
  "due": [{ "source_id": "atcoder-upcoming", "priority": "high", "cadence": "daily", "reason": "first_run" }],
  "skipped": [
    { "kind": "source", "source_id": "...", "reason": "fresh|backoff|stopped_http_403|max_sources|unsupported_http_official" },
    { "kind": "observation", "source_id": "...", "reason": "item_cap", "count": 50, "total": 60, "selected": 10, "rotated": true, "pending_deferred": 0 }
  ],
  "changed": [{
    "status": "changed", "slug": "example-contest", "season_index": 0, "event_id": "atcoder:abc491",
    "source_ids": ["atcoder-upcoming"], "source_time": "2027-01-02 21:00:00+0900",
    "evidence": "短证据…",
    "proposed_diffs": [{ "path": "season[0].start", "current": "2027-01-03", "proposed": "2027-01-02" }],
    "approval_required": true, "approval_status": "not_applied",
    "needs_ai_review": false, "first_seen_at": "…", "last_seen_at": "…"
  }],
  "new": [{ "status": "new", "event_id": "ctftime:9999", "proposed": { "slug": "…", "event_id": "ctftime:9999", "season": [{ "event_id": "ctftime:9999", "start": "…", "end": "…" }] }, "missing_fields": [] }],
  "conflict": [
    { "status": "conflict", "field": "season.end", "proposed_diffs": [{ "path": "season.end", "values": ["…", "…"] }] },
    { "status": "conflict", "kind": "official_schedule_review", "slug": "algonauts-2027", "review_only": true, "apply_allowed": false, "reason": "schedule_dates_subset|schedule_dates_timezone_unclear_or_mismatch|schedule_dates_mismatch_review_only", "timezone": "UTC+2", "timezone_offset_minutes": 120, "timezone_offsets": [120], "timezone_confidence": "explicit", "catalog_dates": ["…"], "observed_dates": ["…"], "proposed_diffs": [{ "path": "official.schedule_dates", "current": ["…"], "proposed": ["…"], "apply_allowed": false, "review_only": true }] },
    { "status": "conflict", "kind": "append_season_suggestion", "slug": "ctf-calendar", "event_id": "ctftime:3511", "suggested_action": "append_season", "suggested_target_slug": "ctf-calendar", "proposed_diffs": [{ "path": "season.append", "current": null, "proposed": { "phase": "contest", "start": "…", "end": "…", "event_id": "ctftime:3511" } }] }
  ],
  "blocked": [{ "status": "blocked", "kind": "source", "source_id": "…", "reason": "http_403|js_shell|parse_error|uncertain_time|empty_snapshot_guard", "kept_snapshot": true, "no_deletion": true }],
  "unchanged": [{ "status": "unchanged", "slug": "…", "event_id": "…", "source_ids": ["…"], "source_time": "…", "evidence": "…" }],
  "pending": [{ "pending_key": "…", "status": "new", "slug": "…", "event_id": "…", "in_current_window": false, "first_seen_at": "…", "last_seen_at": "…" }],
  "approval_flow": { "mode": "proposal_only", "applied": false, "human_approval_required": true, "old_values_included": "proposed_diffs[].current" },
  "manual_verification": {
    "unsupported_http_official_sites": [],
    "scope": ["http:// official sites are not fetched; provide https or verify manually", "…"]
  },
  "source_status": [{ "source_id": "…", "status": "ok|not_modified|blocked|skipped", "http_status": 200, "requests": 1, "etag": "…", "cadence": "daily", "coverage_complete": true }]
}
```

字段含义：

- `changed`：匹配到现有赛事，且提议字段与当前输入不同；只包含目标赛次的 `season[index].field` 提议，`proposed_diffs[].current` 保留旧值，`season_index` 指出赛次。
- `new`：未匹配到任何输入赛事或周期平台聚合记录的新候选，带持久 `event_id`、建议 `slug`、缺失字段和短证据。
- `conflict`：同一原生 ID 的跨来源字段冲突、同一赛事的不同来源日期冲突、一个观测命中多个输入赛事、`official_schedule_review`（官网赛程日期子集/时区不明确/不一致，仅待核验，不覆盖 season），或 `append_season_suggestion`（无原生 ID/链接的周期平台观测，建议人工追加赛季，不直接新建/覆盖/替换 UID）。
- `blocked`：来源级失败或条目级不确定时间/无效 ID；`kept_snapshot` 表示保留最后可信快照，`no_deletion: true`。
- `unchanged`：本次成功抓取（200 解析或 304 可信快照）且和当前输入无差异、且在当前报告窗口内的条目。来源被跳过或失败时不会伪造 `unchanged`。
- `due` / `skipped`：本次调度决定；`skipped` 也记录 `item_cap` 轮转窗口、CTFtime `source_limit_reached`（带 `needs_ai_review: true`）及 `unsupported_http_official`。
- `pending`：所有仍未应用的待审批项摘要；被轮转出当前 `new`/`unchanged` 窗口的待审批项仍在缓存与 `pending` 中可复核（`in_current_window: false`），轮转回来后继续出现在 `new`/`changed`。
- `needs_ai_review`：需要 AI/人工进一步判断的条目标记（新候选、冲突、官网正文变化、不确定时间、模糊匹配、来源上限未覆盖）；结构化 `event_id` 精确匹配的确定性日期/奖金差异为 `false`，但仍 `approval_required: true`。

## 缓存、轮转与失败语义

- 默认缓存目录在仓库外；`--cache-dir` 若落在任意 git 工作区内会直接拒绝（退出码 2）。**缓存不要提交到仓库。**
- `state.json` 原子写入（同目录临时文件 + rename），写入中断时保留旧文件；所有写操作先获取 `state.lock` 独占锁，并发的第二个写者返回 `cache_locked`（退出码 3）且不发起网络请求；超过 10 分钟的陈旧锁可恢复。
- 每个来源缓存：`url`、`etag`、`lastModified`、`fetchedAt`、`checkedAt`、`httpStatus`、`contentType`、`digest`（规范化观测摘要）、`raw_digest`（响应体摘要）、`lastTrustedAt`、`selection_cursor`（公平轮转游标）、最后一次可信的结构化快照（完整解析后的观测，不存整页 HTML；官网只存正文摘要/关键日期/≤220 字符证据）以及失败计数/退避时间。
- 容量与公平性：解析阶段完整读取全部条目（两份 RSS 正常约 60/18 条）不做截断；分类后每个来源按优先级（周期/紧急、新候选、奖金从高到低、日期更近、稳定 ID）排序，用持久 `selection_cursor` 在 `--max-items` 窗口内轮转，同批靠前条目不会永久占位；高奖金尾部（如 best-odds 高额奖金）会优先进入首轮窗口。被截断条数、总数、`selected`、`rotated` 与延后的 `pending_deferred` 明确写入 `skipped.item_cap`；待审批项即使轮转出窗口也保留在 `pending` 与缓存里。
- 安全缓存失效：缓存 schema 版本变化、JSON 损坏、来源配置版本变化（如官网日期解析规则升级到 `configVersion: 4`）、静态来源 URL 变化时丢弃该来源的校验器与快照并重新完整拉取（不发送条件头）；报告 `due[].invalidated_cache: true`、`summary.sources_invalidated` 与 `source_status[].invalidated_cache` 可见；不会因此删除输入数据。
- CTFtime 滚动窗口：`limit=100` 查询 30 天窗口；URL 的日期窗口变化时**不沿用旧 ETag/Last-Modified 条件头**，且仍受每日周期限制，不会在间隔未到时反复请求；若返回条数达到 `limit=100`，明确输出 `source_limit_reached` 与 `incomplete_sources` 待人工复核，不悄悄漏掉后续场次。
- 失败退避：普通失败 24h → 48h → 72h 递增；403/429 立即停用 72h 且同一轮不重试；临时网络错误/408/5xx 每轮最多重试 1 次；成功一次即清零。
- 周期/紧急优先：`periodic` 或 7 天内开赛/进行中的赛事对应来源标为 `high`，在 `--max-sources` 截断时先抓取。
- 官网正文如果只剩 JS 壳、可读正文过短或解析失败 → `blocked`，保留上一份可信快照，不视为删除或未变化。已批准进输入的新日期会清除对应的待复核变更。TTL/周期内跳过的可信快照在报告里 `source_blocked: false`；403/429 等真正阻断的来源 `source_blocked: true` 并保留 `blocked`。

## 离线固定样本与测试

固定样本位于 `scripts/patrol/fixtures/offline/`（脱敏、公开 URL、无个人路径），覆盖 4 个受信来源 + 4 个官网样本，可直接用 `--fixture-dir` 重复运行。测试文件 `scripts/patrol.test.mjs` 会被现有 `npm test` 自动发现（当前 53 个测试），覆盖：

- 输入校验/脱敏、非法日期/阶段/URL、私网/元数据/凭据/非 http(s) 链接拒绝、`event_id` 1–200 可打印/控制字符/无效 Unicode 拒绝且不截断；
- 时区换算（JST/UTC → Asia/Shanghai）、原生 ID 去重、跨来源冲突、歧义匹配、同标题不同届不误并、ABC491 备注链接匹配只提议目标赛次改期且不替换旧 UID、周期平台追加赛季建议；
- 首跑、重跑 304、未批准变更不被 304 掩盖、批准进输入后清除；
- 403/429 立即停用、24/48/72h 退避、重试 1 次、失败/JS 壳/空响应/不确定时间保留快照；
- 上海自然日周期分级（daily/every_2_days/weekly 与次日 08:30 边界）、全量 RSS 读取、高奖金尾部选择、`item_cap` 轮转与 pending 保留、重名 slug 有界递增；
- CTFtime `limit=100` 覆盖上限显式标记、滚动 URL 不复用旧条件头且同周期不重复请求、`http://` 官网跳过并列入人工核验范围；
- 官网正文与关键日期变化、JS 壳、周期/紧急来源优先级、官网同 URL 去重；
- 官网只提取赛程语境日期（忽略 News/Posted/Updated/Archive/版权日期）、Explicit AoE 截止日换算上海日期（Algonauts 回归）、`UTC+2` Paris 18:00→上海次日 00:00、`UTC-5`/`GMT+9:30`/`UTC±`/未知时区/混合时区与不跨天转换、子集/时区不明确只列 `official_schedule_review` 待核验且不覆盖 season、旧采集版本缓存自动失效、TTL 跳过 `source_blocked: false` 与 403 `source_blocked: true`、`--official` 不重复请求 `atcoder.jp/contests` 与末尾斜杠同名源；
- dry-run 不写缓存、缓存 schema/损坏失效、并发锁、写中断原子性、CLI 错误码与离线两轮可重复。

```bash
node --test scripts/patrol.test.mjs
npm test
```

## 实际公开源小样本两轮记录（2026-12-29 UTC）

样本输入：2 个脱敏示例赛事（`atcoder-abc-491-live` 保存旧日期以触发字段差异；`ctftime-3511-live` 为日期/时刻基线），启用 `--official`、`--max-items 3`，6 个来源（4 个受信来源 + 2 个官网页面）；第一轮 `--now 2026-12-29T10:00:00Z`，第二轮 `--now 2026-12-29T10:05:00Z --force`。UTC 当天实测：

| 指标 | 第一轮 | 第二轮 |
| --- | ---: | ---: |
| HTTP 请求数 | 6 | 6 |
| 传输字节 | 205,130 | 205,134 |
| 重试次数 | 0 | 0 |
| 失败/blocked 来源 | 0 | 0 |
| 200 / 304 | 6 / 0 | 6 / 0 |
| changed | 2 | 2 |
| new | 12 | 12（与第一轮窗口不同） |
| conflict | 1 | 1 |
| unchanged | 1 | 1 |
| needs_ai_review | 13 | 13 |
| pending / pending_rotated | 15 / 0 | 27 / 12 |
| 被 `item_cap` 截断的观测数 | 85（4+10+15+56，总数 97） | 85（同窗口预算） |
| incomplete_sources | 0 | 0 |

说明：第二轮因 `--force` 窗口轮转，`new` 报告的是另一批候选（12 条与第一轮不重复），第一轮未批准的 12 条仍保留在 `pending`（`in_current_window: false`）且 `first_seen_at` 不变；本轮未出现 304（公开源本次均返回 200，不虚报缓存命中）。官网日期提取/复核规则更新后未再次全量拉取官网（按现场要求避免重复拉取）；上表请求/字节/新候选指标沿用 2026-12-29 实测，官网歧义日期现按新规则从 `changed` 归入 1 个 `conflict` 审核项（Algonauts 类官网日期/时区回归见离线 fixture 测试）。用脱敏的 55 项输入做本地离线 fixture 回放时，已收录的 AtCoder ABC491 通过备注中的 `https://atcoder.jp/contests/abc491` 命中 `season_index: 6` 为 `unchanged`（原时间 20:00–21:40 保留），没有重复 `new`；CTFtime 事件不再误建独立赛事，而是给 `ctf-calendar` 输出追加 season 建议。该记录只说明实际请求数与分类结果，**不宣称节省了多少模型 token**——工具只承诺不把整页缓存或整页交给模型，实际人工/AI 复核量取决于新候选与变化数。上述样本与缓存为临时验证产物，已清理，不进入仓库；实际运行数会随公开源更新时间变化。时区偏移修订未再次联网采集，使用离线构造样本回归覆盖（`31 March 2027 18:00 · Paris time (UTC+2)` → 上海 `2027-04-01 00:00`，`timezone: "UTC+2"`、`timezone_offset_minutes: 120`，不误标 UTC；混合/歧义时区 `timezone: "multi"`/`unknown` 且不换算，仅列 `official_schedule_review`）。

## 限制、人工核验范围与未集成项

- 仅覆盖无凭据公开源；不登录、不抓取需要授权/验证码/反爬绕过的站点；遇到 403/429 立即停用该来源而不是绕过。
- **不支持的 `http://` 官网**：`--official` 只检查 https 官网页面；http 官网会记入 `skipped`（`unsupported_http_official`）与 `manual_verification.unsupported_http_official_sites`，需改用 https 或人工核验。
- **其他人工核验范围**（报告 `manual_verification.scope` 同样列出）：JS 渲染/反爬/登录/付费/区域限制页面不会绕过；PDF/图片/视频等非 HTML 官网资源、以及受信来源清单之外的网站需人工核验；时间不确定、解析失败、403/429/5xx、空响应守卫和无效原生 ID 会保留上次可信快照并进入 `blocked`；没有原生 ID/可信链接、只得到追加赛季建议的条目需人工确认；被 `item_cap` 轮转或 `source_limit_reached` 未覆盖的条目需后续复核；官网赛程日期仅从明确赛程语境提取，子集/时区不明确/不一致只列 `official_schedule_review` 待核验，不自动覆盖整组 season 日期；官网关键日期提取仍是启发式的，可能漏掉图片/脚本中的日期或语言格式差异，需人工确认。
- HackathonTracker RSS 仅提供截止日期等有限字段（无开赛时间）；AtCoder/CTFtime 的页面/API 结构若改版会触发 `parse_error`/`js_shell` 阻断，保留旧快照，不会误报删除。
- 本工具不应用审批、不写站点数据库、不调用任何模型、不修改官方核对时间；与现有每日巡检、审批流程和线上写入的集成由维护方另行接入（可直接消费本报告的 JSON、`approval_flow` 与退出码，在写入前再次批准并核对旧值）。
- 不提供跨运行分布式锁，只有单机缓存目录文件锁；不要在同一个缓存目录并发跑多个写者。
