# 迭代日志（赛图 Contest Atlas · Tabbit 妙招）

> 适用仓库：`lishangye/computer-match-map`　｜　参赛截止：2027-01-15 23:59:59（UTC+8）
> 记录规则：**每次改动妙招或公开接口，都必须留下一条记录**。没有记录 = 没有改动。

## 1. 闭环规范：构建 → 实测 → 修复 → 优化

每次变更（改 SKILL.md / prompt.md / `public-catalog` / 数据）按以下顺序做，不允许跳步：

1. **构建**：本地 `npm run typecheck`、`npm test`、`npm run build`（或 CI 绿）。
2. **实测**：按 [`skills/examples.md`](skills/examples.md) 的 6 条测试 Prompt 实际跑一遍（任务妙招 + 提示词妙招），同时验证接口直连：`curl -s -D - "https://atlas.ztyrlsy.site/api/public/catalog.json?lang=zh&limit=3"`。
3. **修复**：任何一条用例失败 → 先修，再重跑**全部** 6 条（不只跑失败那条）。
4. **优化**：记录本次的请求次数、输出 Token（约）、耗时（秒），对比上一条记录；有退化就回退或写明原因。
5. **记账**：在下方「迭代记录」追加一行，并写明版本号与是否已同步到 Tabbit 妙招内容。

### 每次必须检查的指标

| 指标 | 目标 | 怎么测 |
| --- | --- | --- |
| 测试用例通过 | 6/6（A1–A3、B1–B3） | 按 `skills/examples.md` 逐条实跑 |
| 接口响应体积 | < 50 KB（`limit=50` 时） | `curl -s -o /dev/null -w "%{size_download}"` |
| 接口响应时间 | < 1.5 s | `curl -s -o /dev/null -w "%{time_total}"` |
| 单次问答请求数 | 接口 ≤ 2 次；详情页 ≤ 2 个（倒计时 ≤ 1 个） | 观察 Agent 调用记录 |
| 单次问答耗时 | < 30 s（P95） | 实跑计时 |
| 输出稳定性 | 同样输入两次，表格列数、字段口径一致 | 连续跑 2 次对比 |
| 链接有效性 | 表格中每个链接 HTTP 200 | 抽检 2–3 条 |

## 2. 三个持续优化方向（直到 2027-01-15）

### a) 数据鲜度
- **现状**：`catalog.json` 实时读取数据库中的公开赛事，`today`/`generatedAt` 随每次请求生成；已结束赛事由 `statusOf`/`isEnded` 自动排除（不依赖任何手工清理）；每条赛事带 `updatedAt`。
- **巡检（每天 1 次，约 3 分钟）**：
  1. `curl` 请求 `catalog.json?limit=3`，确认 `today` 是当天、`generatedAt` 是刚刚、`total > 0`。
  2. 抽查 2 条赛事详情页日期与接口 `deadline` 是否一致。
  3. 若有新赛事入库，核对 `category` / `audience` / `venue` / `prize_usd` 是否齐全（缺失会导致筛选漏掉它）。
- **触发条件**：站点数据导入新一批赛事后 → 跑 6 条用例；发现过期项仍出现在结果中 → 当天修（优先修 `public-catalog.ts`）。

### b) 容错与成功率
- **已内置的降级链**：`catalog.json` 200 → 放宽一次（空结果）→ 重试 1 次（非 200/超时/解析失败）→ HTML 页面回退（`/contest`、`/closing-soon`）→ 固定话术「暂时无法获取 + 站点入口」，全程不报错、不编造。
- **代码层兜底**：`parsePublicCatalogQuery` 永不抛错（未知枚举忽略、非法数字忽略、limit 钳制 1–200）；`buildPublicCatalog` 再过滤一次已结束赛事；DB 读失败返回 `503 {ok:false, items:[]}`（有 CORS 头）。
- **要持续做的**：
  - 每次页面改版（改了 `/contest` DOM 结构或 URL）→ 同步更新两个 SKILL.md 的「回退页面」小节。
  - 新增筛选参数时保持**可选、带默认值**，不破坏旧链接。
  - 测试时主动模拟失败：断网 / 在浏览器开发者工具中拦截 `catalog.json`，确认 Agent 走回退而不是卡住或瞎编。

### c) 体验与转化
- 看「用户最常见的 3 种输入」（Tabbit 后台 / 试跑记录），把它们做成默认示例和首句提示。
- 每次只改一个变量（表格列、条数、话术），用 A/B 两天数据对比有效运行人数与二次使用。
- 输出规范：先结论后表格、表格 ≤ 7 列、链接直达详情页；不输出寒暄和免责声明长文。
- 标题/简介/封面每 3 天复盘一次（哪条带来更多运行），保留数据最好的版本，改动前截图留档。

## 3. 回归检查清单（每次发布前 5 分钟）

- [ ] `npm run typecheck` 通过（本机 TS 5.9 若报 `baseUrl` 弃用 TS5101，属仓库既有配置问题，用 `tsc --noEmit --ignoreDeprecations 5.0` 确认无新增类型错误并记录）
- [ ] `npm test` 中与本次相关的测试通过（`src/lib/public-catalog.test.ts` 必须全绿；`scripts/auth-config.test.mjs` 等依赖完整 `node_modules` 的套件本地失败需注明是否环境问题）
- [ ] `npm run build` 通过，且 `src/routeTree.gen.ts` 已包含 `/api/public/catalog.json`
- [ ] 本地 `npx vite preview` + `curl`：`catalog.json` 200、`ok:true`、字段齐全、`Access-Control-Allow-Origin: *`、`Cache-Control: public…`
- [ ] 空结果：`category=ctf&closingDays=0` 之类返回 200 + `items: []`，不 5xx
- [ ] 6 条测试 Prompt 全部重跑通过，耗时与请求数无退化
- [ ] `skills/examples.md`、`skills/README.md` 与 SKILL/prompt 内容一致（名称、简介、默认参数）
- [ ] 修改已同步到 Tabbit 妙招内容页（保存后截图），确认仍为「公开」

## 4. 版本节奏

| 版本 | 时间 | 内容 | 状态 |
| --- | --- | --- | --- |
| **V1.0** | 2026-12-31 上午 | 妙招「计算机竞赛日历」上线（HTML 版），可被搜索并成功运行 | 已完成（上一轮） |
| **V1.1** | 2026-12-31 ~ 2027-01-03 | `public-catalog` 精简 JSON 端点 + 日历妙招升级 JSON 优先 + 新增「竞赛截止倒计时」+ 6 条用例 + 本日志 | **本次已完成代码与文档，待部署 / 待上线** |
| （冻结期） | 2027-01-04 ~ 01-06 | 只修致命问题（接口 5xx、链接失效），不改结构、不改默认参数 | — |
| **V1.2** | 2027-01-07 ~ 01-12 | 传播与体验打磨：标题/简介 A/B、首句示例、表格列微调、常见输入补进 SKILL.md | — |
| **V1.3** | 2027-01-13 ~ 01-14 | 冻结回归：6 条全过 + 新设备实测 + 后台确认公开与已参赛 | — |
| **封板** | 2027-01-15 12:00 前 | 确认两个妙招均「公开 + 已提交参赛」，不再改任何内容 | — |

## 5. 迭代记录

| 日期 | 版本 | 变更内容 | 测试结果 | 体积 / 耗时 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-31 | V1.0 | 首版妙招「计算机竞赛日历」`skills/contest-atlas-calendar/{SKILL.md,prompt.md}` + README 入口 | 人工试跑通过 | 只读 HTML 页面（200–300 KB/页） | 仅读页面，较慢 |
| 2026-12-31 | V1.1 | 新增 `src/lib/public-catalog.ts`（纯函数）、`src/routes/api/public/catalog[.]json.ts`（`/api/public/catalog.json`，匿名 + CORS `*` + 503 兜底）、`src/lib/public-catalog.test.ts`（13 条断言）、`src/routeTree.gen.ts`（自动生成新增路由）；升级日历 SKILL/prompt 为 JSON 优先 + 回退链；新增「竞赛截止倒计时」`skills/contest-atlas-deadline-radar/{SKILL.md,prompt.md}`；新增 `skills/examples.md`；重写 `skills/README.md`；新增本日志 | 单测 13/13 通过；`npm test` 共 629 项 620 通过、9 项因本地 `better-auth` 包缺文件被取消（既有环境问题，非本次改动）；`tsc --noEmit --ignoreDeprecations 5.0` 0 错误；`eslint` 0 错误；`npm run build` 通过；本地 `vite preview`：无数据时 503 `{ok:false}`（兜底生效）、有数据时 200 `{ok:true}`、`total=10`、CORS 头正确、`limit=50` 时响应 3.9 KB | 接口 3.9 KB（10 条种子数据）/ <1 s；6 条 Prompt 待部署后线上复测 | 向后兼容：只新增文件，不改动既有路由、页面与数据结构；`/api/agent/v1/*` 未触碰 |

> 后续每次记录一行；线上部署后请把「本地 `vite preview`」结果更新为线上 `https://atlas.ztyrlsy.site/api/public/catalog.json` 的实测结果。
