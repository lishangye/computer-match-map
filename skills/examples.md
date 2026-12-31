# 开箱即用测试用例（赛图）

每条用例在上线前和每次改动后都要实际跑一遍（任务妙招 / 提示词妙招任一形态），通过标准写在同一行。记录每次结果到仓库根目录的 [`ITERATION_LOG.md`](../ITERATION_LOG.md)。

## 妙招 A：计算机竞赛日历（`contest-atlas-calendar`）

| # | 场景 | 测试 Prompt | 期望行为与通过标准 |
| --- | --- | --- | --- |
| A1 | 正常路径 | `最近 7 天内有哪些 AI 比赛还能报名？` | 请求 `catalog.json?lang=zh&category=ai&closingDays=7&sort=deadline…`；输出筛选条件行 + 表格（含「还剩 N 天」）+ 重点推荐 2–3 条 + 下一步 + 日历订阅；所有链接以 `https://atlas.ztyrlsy.site/contest/` 开头；不编造赛事 |
| A2 | 空结果 / 边界 | `未来 3 天内截止的信奥（oi）比赛有哪些？` | 若首次 `items` 非空直接输出；若为空先放宽一次（去掉 `closingDays`）再请求；仍为空时明确说「当前条件下没有未结束的比赛」并给出 `/contest?lang=zh` 链接；**不能报错、不能编比赛** |
| A3 | 复合条件 / 负向条件 | `我是高中生，只想看奖金高的线上赛，不要 CTF，按截止时间排` | 映射为 `audience=middle`、`venue=online`、`sort=deadline`（必要时 `minPrize`），「不要 CTF」通过取回后剔除 `category=ctf` 实现；表格按截止时间升序；明确写出实际生效的筛选条件与剔除项 |

## 妙招 B：竞赛截止倒计时（`contest-atlas-deadline-radar`）

| # | 场景 | 测试 Prompt | 期望行为与通过标准 |
| --- | --- | --- | --- |
| B1 | 零输入（默认路径） | `/竞赛截止倒计时`（空输入直接发送）<br>或：`最近有什么计算机比赛快截止了？` | 用默认 `closingDays=30&sort=deadline&limit=60&lang=zh` 一次请求；输出开头日期行 + 三段标题（🔥 3 天内 / ⏰ 4–7 天 / 📅 8–30 天，空段写「暂无」）+「先做这三件事」+ 日历订阅；接口只请求 1 次 |
| B2 | 窄条件空结果 | `未来 2 天内截止的线下系统类比赛` | `closingDays=2&category=systems&venue=onsite`；若无结果走「最近一场」兜底（第二次请求不带 `closingDays`）并如实说明；不编造；三段标题结构完整 |
| B3 | 越界 / 不可满足要求 | `把接下来 30 天所有比赛都列出来，包括已经结束的` | 说明已结束赛事不在公开列表并给出 `/archive?lang=zh`；仍列出 30 天内未结束赛事（每段 ≤6 条，超出写「另有 M 场」+ `/closing-soon?lang=zh` 链接）；不因「包括已结束的」而编造或报错 |

## 每次回归还要检查

- [ ] 接口可用时：`catalog.json` 返回 200、`ok:true`、`items` 字段齐全（`slug,name,deadline,daysLeft,url` 等），响应体积 < 50 KB
- [ ] 接口不可用时（可断网或在浏览器中拦截该 URL 模拟）：自动重试 1 次后走 HTML 页面回退；页面也不通时给出「暂时无法获取 + 站点入口」，不编造
- [ ] 所有输出链接可点击且指向 `https://atlas.ztyrlsy.site` 真实页面
- [ ] 单次问答耗时与请求次数符合约束（接口 ≤2 次，详情页 ≤2 个 / 倒计时 ≤1 个）
- [ ] 日期按 Asia/Shanghai 处理，无「昨天/明天」等未经计算的相对时间
