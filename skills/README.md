# Tabbit 妙招发布说明（赛图 Contest Atlas）

本目录是赛图 Contest Atlas 在 [Tabbit](https://www.tabbit.com/) 妙招市场（Skills Market）发布技能所需的源文件。共 **2 个选题、每个选题 2 种形态**（任务妙招 + 提示词妙招），内容等价，任选其一或都发布。每个选题里的两个文件只需发成 1 个妙招（任务妙招优先，提示词妙招作为备用/低门槛版本）。

| 妙招 | 任务妙招（Agent Skill，推荐） | 提示词妙招 | 一句话定位 |
| --- | --- | --- | --- |
| 计算机竞赛日历 | [contest-atlas-calendar/SKILL.md](./contest-atlas-calendar/SKILL.md) | [contest-atlas-calendar/prompt.md](./contest-atlas-calendar/prompt.md) | 说出方向 / 时间范围 / 预算，按截止时间列出能报名的比赛并给备赛清单 |
| 竞赛截止倒计时 | [contest-atlas-deadline-radar/SKILL.md](./contest-atlas-deadline-radar/SKILL.md) | [contest-atlas-deadline-radar/prompt.md](./contest-atlas-deadline-radar/prompt.md) | 不知道查什么也能用：空输入直接按 3 天 / 7 天 / 本月三段播报临近截止赛事 |

配套文件：

- [examples.md](./examples.md)：每个妙招 3 条开箱即用的测试 Prompt（正常 / 空结果 / 边界）+ 回归检查清单
- [`../ITERATION_LOG.md`](../ITERATION_LOG.md)：每次「构建 → 实测 → 修复 → 优化」的记录

## 数据来源（零配置）

- 首选：`GET https://atlas.ztyrlsy.site/api/public/catalog.json?lang=zh&…` —— 匿名、开放跨域（`Access-Control-Allow-Origin: *`）、一次请求 10–20 KB 的精简只读 JSON，只含未结束的公开赛事；空结果是 200 + `items: []`；不可用时返回 503 + `ok:false`。
- 回退：`/contest`、`/closing-soon`、`/contest/<slug>` 等线上页面（中文加 `?lang=zh`）。
- 订阅：`https://atlas.ztyrlsy.site/api/ics?lang=zh`。
- 不需要任何 API Key、登录或本地依赖。

## 发布时填写的内容

### 妙招 A：计算机竞赛日历

- **名称**：计算机竞赛日历
- **简介**（≥15 字）：

  > 想知道最近有哪些计算机竞赛可以报名、什么时候截止、奖金多少？说出方向、时间或身份，自动筛选赛图上的算法、信奥、AI、CTF、系统等赛事，按截止日期排好，附报名链接和日历订阅方式。

- **类型**：任务妙招（推荐）或提示词妙招
- **指令内容**：粘贴对应文件全文（`SKILL.md` 含 frontmatter；提示词妙招粘贴 `prompt.md`）
- **封面**：日历 + 奖杯主题（可用 `tabbit-参赛包/02-赛图-计算机竞赛日历/cover.png`）
- **公开范围**：公开（广场可见），不要选「仅链接可见」

### 妙招 B：竞赛截止倒计时

- **名称**：竞赛截止倒计时
- **简介**（≥15 字）：

  > 不知道最近有什么比赛可以打？不用输入任何条件，一键查看赛图上的计算机竞赛还有多久截止：3 天内很急、7 天内本周截止、本月节点一目了然，附报名链接，支持按类型和对象筛选。

- **类型**：任务妙招（推荐）或提示词妙招
- **指令内容**：粘贴对应文件全文
- **封面**：倒计时 / 日历主题（可沿用日历封面或单独制作）
- **公开范围**：公开（广场可见）

## 使用示例

- `/计算机竞赛日历` → `最近 7 天内有哪些 AI 比赛还能报名？`
- `/计算机竞赛日历` → `我是高中生，只想看奖金高的线上赛，不要 CTF，按截止时间排`
- `/竞赛截止倒计时` → 直接发送（空输入）
- `/竞赛截止倒计时` → `未来 2 天内截止的线下系统类比赛`

## 说明

- 两个妙招的数据全部来自线上站点 `https://atlas.ztyrlsy.site` 的公开只读接口与页面，无需登录或令牌。
- 站点所有日期按 Asia/Shanghai 日历处理，已结束赛事自动从公开列表隐藏（归档页 `/archive`）。
- 更新 `SKILL.md` 或 `prompt.md` 后需要同步更新妙招内容（版本更新不会重置已有使用量）。
