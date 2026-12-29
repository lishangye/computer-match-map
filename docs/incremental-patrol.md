# 无凭据增量巡检（Incremental Patrol）

`scripts/patrol/cli.mjs` 是一个仅依赖 Node.js 22 内置模块的轻量、只读、无凭据增量采集 CLI，用于在人工审批之前发现并复核赛图（Contest Atlas）的赛程变化与新候选。它**不会写数据库、不会应用审批、不会修改已有赛事或官方核对状态**；输出是本地 JSON 报告，供现有审批/人工复核流程消费。

这套工具独立于站点运行时：不修改 `package.json`、`src/`、已有测试/CI 或线上配置。缓存默认写在仓库之外，CLI 也会拒绝把缓存目录放到 git 工作区内。

## 设计目标与边界

- **无凭据、只读**：只发 `GET`，不发送 Cookie、Authorization 或任何账号凭据，不执行 JavaScript，不登录、不提交表单。
- **默认受信来源**：只请求内置受信来源（HackathonTracker RSS、AtCoder 公开赛程、CTFtime 公开 API）；普通官网页面必须显式使用 `--official` 才会上限受控地检查输入里的 `official_url`。
- **SSRF / 重定向防护**：所有链接（包括重定向目标）逐跳校验；只允许 http/https，拒绝凭据、内网/回环/链路本地/云元数据/保留地址、单标签主机名、非 80/443 端口和危险主机后缀；DNS 解析出的所有地址都必须是公网地址，并在真正连接时固定已校验地址。https 到 http 的降级重定向直接被拒绝。
- **公共网络约束**：默认超时 15s、单响应 1 MiB、并发 2、单次最多 8 个来源、每来源最多 10 条观测；临时网络错误最多重试 1 次；遇到 403/429 立即停止该来源（默认 72h 冷却），不绕过拦截。
- **不把失败当删除或无变化**：403/429、超时、解析失败、JS 壳页面、空响应守卫、时间不确定的条目都会进入 `blocked`；缓存保留最后一次可信快照，绝不产生“删除”结论。
- **304 不掩盖未批准变更**：304 只更新检查时间，分类始终拿缓存里最后一次可信快照与当前输入重新做差异比较；因此未批准的 `changed` / `new` / `conflict` 在 304 或来源失败后仍会再次出现在报告里（带 `from_retained_snapshot: true`）。
- **缓存不存全页、不把整页交给模型**：缓存只保存 URL、ETag/Last-Modified、稳定摘要、结构化观测/短证据（官网正文摘要不超过 220 字符）；报告只带短证据和字段差异，不会整页发给模型。
- **原审批与官方复核不变**：所有条目都标记 `approval_required` 与 `approval_status: "not_applied"`；本工具不写 `verified_at`、不写入竞赛库、不改变原有审批流程。

## 来源、原生 ID 与时区

| 来源 ID | URL | 解析与原生 ID | 说明 |
| --- | --- | --- | --- |
| `hackathon-tracker-new` | `https://hackathontracker.com/feeds/new.xml` | RSS `guid` → `hackathontracker:<guid>`（如 `hackathontracker:devpost:30119`） | 标题、链接、报名截止日（日期粒度）、`$N in prizes` 奖金 |
| `hackathon-tracker-best-odds` | `https://hackathontracker.com/feeds/best-odds.xml` | 同上 | 与 `new.xml` 同一 `guid` 按原生 ID 合并，不重复报新候选 |
| `atcoder-upcoming` | `https://atcoder.jp/contests/` | 链接 `/contests/<id>` → `atcoder:<id>`（如 `atcoder:abc491`） | 解析 Upcoming Contests 表格，`+0900` 起止时间转 Asia/Shanghai，含 `start_time`/`end_time` |
| `ctftime-events` | `https://ctftime.org/api/v1/events/?limit=5&start=...&finish=...` | 数字 `id` → `ctftime:<id>`（如 `ctftime:3511`） | 查询窗口按 UTC 日对齐（前 1 天到下 30 天），UTC 起止时间转 Asia/Shanghai |
| `official:<slug>` | 输入里的 `official_url` | 针对该赛事的官网正文/关键日期 | 仅在 `--official` 时启用；多个赛事共用同一官网 URL 时一次运行只抓取一次 |

- 所有时间统一转换为 `Asia/Shanghai`（固定 +08:00，无夏令时）的日历日与可选 `HH:mm`，与站点 `season.start/end/start_time/end_time` 对齐。
- 没有具体时刻的来源（例如 HackathonTracker 的 `Closes Jan 9, 2027`）标记为 `date_confidence: "date_only"`，只提出 `end` 日期，不伪造 `start` 或时刻。
- 观测与输入匹配优先级：季节上的持久 `event_id` 精确匹配 → `official_url` / `extra_links` 规范化 URL 匹配。同一个原生 ID 跨来源合并；同一赛事被多个来源给出不同日期会报 `conflict`，命中多个输入赛事也会报 `conflict`。
- 新候选的 `proposed.event_id` 与 `proposed.season[0].event_id` 都是稳定持久 ID；把候选批准进输入后，后续日期变化会继续按同一 `event_id` 对照，并自动清除已解决的待审批变更。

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
        "note_zh": "可选备注",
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
- `season[].event_id` 可选，建议使用源输出中的持久 ID（`atcoder:abc491`、`ctftime:3511`、`hackathontracker:...`）。
- 可选字段缺失是允许的；源观测缺少字段时**不会**提议删除输入里已有的值。

## CLI 命令

无需安装额外依赖，在仓库根目录运行：

```bash
# 1) 只校验并脱敏输入，不联网、不写缓存
node scripts/patrol/cli.mjs validate --input input.json

# 2) 离线计划：根据缓存/时间/退避/优先级计算 due 与 skipped，不联网、不写缓存
node scripts/patrol/cli.mjs plan --input input.json --cache-dir ~/.cache/atlas-incremental-patrol

# 3) 联网巡检（默认只抓受信来源，写缓存与报告）
node scripts/patrol/cli.mjs run --input input.json \
  --cache-dir ~/.cache/atlas-incremental-patrol \
  --out /tmp/atlas-patrol-report.json

# 4) 同时检查输入赛事的官网公开页面（只读正文 + 关键日期）
node scripts/patrol/cli.mjs run --input input.json \
  --cache-dir ~/.cache/atlas-incremental-patrol \
  --official --out /tmp/atlas-patrol-report.json

# 5) 只跑指定来源 / 限制数量 / 强制复查（不绕过 403/429 停用冷却）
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
| `--force` | 关 | 忽略新鲜度 TTL 与普通失败退避；仍尊重 403/429 停用窗口 |
| `--official` | 关 | 将输入赛事的 `official_url` 作为额外来源 |
| `--sources <ids>` | 全部受信来源 | 逗号分隔的来源 ID；未知 ID 报错退出 2 |
| `--max-sources <n>` | 8 | 单次最多抓取来源数；周期/紧急来源优先，其余记入 `skipped`（`max_sources`） |
| `--ttl-hours <n>` | 24 | 新鲜度 TTL；官网来源为 3 倍（72h） |
| `--max-items <n>` | 10 | 每来源最多保留观测数；超出以 `skipped` 的 `item_cap` 记录 |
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
    "full_pages_sent_to_model": false,
    "evidence_mode": "short_excerpt_and_field_diffs_only"
  },
  "input_digest": "<sha256>",
  "summary": {
    "http_requests": 8, "retries": 0, "bytes_fetched": 4527,
    "changed": 3, "new": 3, "conflict": 0, "blocked": 0,
    "unchanged": 4, "due": 8, "skipped": 0, "needs_ai_review": 5,
    "cache_loaded": false, "cache_written": true
  },
  "due": [{ "source_id": "atcoder-upcoming", "priority": "high", "reason": "first_run" }],
  "skipped": [{ "kind": "source", "source_id": "...", "reason": "fresh|backoff|stopped_http_403|max_sources" }],
  "changed": [{
    "status": "changed", "slug": "example-contest", "event_id": "atcoder:abc491",
    "source_ids": ["atcoder-upcoming"], "source_time": "2027-01-02 21:00:00+0900",
    "evidence": "短证据…",
    "proposed_diffs": [{ "path": "season[0].start", "current": "2027-01-03", "proposed": "2027-01-02" }],
    "approval_required": true, "approval_status": "not_applied",
    "needs_ai_review": false, "first_seen_at": "…", "last_seen_at": "…"
  }],
  "new": [{ "status": "new", "event_id": "ctftime:9999", "proposed": { "slug": "…", "event_id": "ctftime:9999", "season": [{ "event_id": "ctftime:9999", "start": "…", "end": "…" }] }, "missing_fields": [] }],
  "conflict": [{ "status": "conflict", "field": "season.end", "proposed_diffs": [{ "path": "season.end", "values": ["…", "…"] }] }],
  "blocked": [{ "status": "blocked", "kind": "source", "source_id": "…", "reason": "http_403|js_shell|parse_error|uncertain_time|empty_snapshot_guard", "kept_snapshot": true, "no_deletion": true }],
  "unchanged": [{ "status": "unchanged", "slug": "…", "event_id": "…", "source_ids": ["…"], "source_time": "…", "evidence": "…" }],
  "source_status": [{ "source_id": "…", "status": "ok|not_modified|blocked|skipped", "http_status": 200, "requests": 1, "etag": "…" }]
}
```

字段含义：

- `changed`：匹配到现有赛事，且提议字段与当前输入不同（按 `event_id` 或 URL 匹配）；带 `proposed_diffs`。
- `new`：未匹配到现有赛事的新候选，带持久 `event_id`、建议 `slug`、缺失字段和原始观测的短证据。
- `conflict`：同一原生 ID 的跨来源字段冲突、同一赛事的不同来源日期冲突，或一个观测同时命中多个输入赛事。
- `blocked`：来源级失败或条目级不确定时间；`kept_snapshot` 表示保留最后可信快照，`no_deletion: true`。
- `unchanged`：本次成功抓取（200 解析或 304 可信快照）且和当前输入无差异的条目。来源被跳过或失败时不会伪造 `unchanged`。
- `due` / `skipped`：本次调度决定；`skipped` 也会记录来源因 `item_cap` 被截断的观测数。
- `needs_ai_review`：需要 AI/人工进一步判断的条目标记（新候选、冲突、官网正文变化、不确定时间、模糊匹配）；结构化 `event_id` 精确匹配的确定性日期/奖金差异为 `false`，但仍 `approval_required: true`。

## 缓存与失败语义

- 默认缓存目录在仓库外；`--cache-dir` 若落在任意 git 工作区内会直接拒绝（退出码 2）。**缓存不要提交到仓库。**
- `state.json` 原子写入（同目录临时文件 + rename），写入中断时保留旧文件；所有写操作先获取 `state.lock` 独占锁，并发的第二个写者返回 `cache_locked`（退出码 3）且不发起网络请求；超过 10 分钟的陈旧锁可恢复。
- 每个来源缓存：`url`、`etag`、`lastModified`、`fetchedAt`、`checkedAt`、`httpStatus`、`contentType`、`digest`（规范化观测摘要）、`raw_digest`（响应体摘要）、`lastTrustedAt`、最后一次可信的结构化快照（官网只存正文摘要/关键日期/≤220 字符证据，不存整页 HTML）以及失败计数/退避时间。
- 安全缓存失效：缓存 schema 版本变化、JSON 损坏、来源配置版本变化、静态来源 URL 变化时丢弃该来源的校验器与快照并重新完整拉取（不发送条件头）；不会因此删除输入数据。
- 失败退避：普通失败 24h → 48h → 72h 递增；403/429 立即停用 72h 且同一轮不重试；临时网络错误/408/5xx 每轮最多重试 1 次；成功一次即清零。`--force` 可跳过 TTL/普通退避做强制复查，但不跳过 403/429 停用窗口。
- 周期/紧急优先：`periodic` 或 7 天内开赛/进行中的赛事对应来源标为 `high`，在 `--max-sources` 截断时先抓取。
- 官网正文如果只剩 JS 壳、可读正文过短或解析失败 → `blocked`，保留上一份可信快照，不视为删除或未变化。已批准进输入的新日期会清除对应的待复核变更。

## 离线固定样本与测试

固定样本位于 `scripts/patrol/fixtures/offline/`（脱敏、公开 URL、无个人路径），覆盖 4 个受信来源 + 4 个官网样本，可直接用 `--fixture-dir` 重复运行。测试文件 `scripts/patrol.test.mjs` 会被现有 `npm test` 自动发现，覆盖：

- 输入校验/脱敏、非法日期/阶段/URL、私网/元数据/凭据/非 http(s) 链接拒绝；
- 时区换算（JST/UTC → Asia/Shanghai）、原生 ID 去重、跨来源冲突、歧义匹配；
- 首跑、重跑 304、未批准变更不被 304 掩盖、批准进输入后清除；
- 403/429 立即停用、24/48/72h 退避、重试 1 次、失败/JS 壳/空响应/不确定时间保留快照；
- 官网正文与关键日期变化、JS 壳、周期/紧急来源优先级、官网同 URL 去重；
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
| 传输字节 | 189,328 | 183,115 |
| 重试次数 | 0 | 0 |
| 失败/blocked 来源 | 0 | 0 |
| 200 / 304 | 6 / 0 | 5 / 1 |
| changed | 3 | 3 |
| new | 10 | 10 |
| conflict | 0 | 0 |
| unchanged | 1 | 1 |
| needs_ai_review | 11 | 11 |
| 被 `item_cap` 截断的观测数 | 79 | 未重新解析 304 来源；其余 3 个来源共 64 |

说明：第二轮仅 `hackathon-tracker-best-odds` 返回 304（0 字节），其余来源返回 200 重解析；未批准的变化与新候选在第二轮全部保持可复核且 `first_seen_at` 不变。该记录只说明实际请求数与分类结果，**不宣称节省了多少模型 token**——工具只承诺不把整页缓存或整页交给模型，实际人工/AI 复核量取决于新候选与变化数。上述样本与缓存为临时验证产物，已清理，不进入仓库；实际运行数会随公开源更新时间变化。

## 限制与未集成项

- 仅覆盖无凭据公开源；不登录、不抓取需要授权/验证码/反爬绕过的站点；遇到 403/429 立即停用该来源而不是绕过。
- 普通官网只做可读正文摘要与 `YYYY-MM-DD`/`YYYY年M月D日` 等关键日期启发式提取；如果页面把关键信息放在图片/脚本里、区域语言格式不同或只含 JS 壳，会进入 `blocked` 而非猜测删除或未变化。官网正文变化可能需要人工/AI 复核。
- HackathonTracker RSS 仅提供截止日期等有限字段（无开赛时间）；AtCoder/CTFtime 的页面/API 结构若改版会触发 `parse_error`/`js_shell` 阻断，保留旧快照，不会误报删除。
- 本工具不应用审批、不写站点数据库、不调用任何模型、不修改官方核对时间；与现有每日巡检、审批流程和线上写入的集成由维护方另行接入（可直接消费本报告的 JSON 与退出码）。
- 不提供跨运行分布式锁，只有单机缓存目录文件锁；不要在同一个缓存目录并发跑多个写者。
