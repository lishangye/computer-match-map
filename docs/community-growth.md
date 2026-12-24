# Community growth & good-first-issue ideas / 社区增长与新手任务

This page lists ready-to-use, low-friction tasks for new contributors. It is a
backlog of ideas — **no live issues are created automatically**; maintainers can
copy the suggested titles/bodies into GitHub issues and apply the relevant
labels.

本页列出适合新贡献者的低门槛任务建议。这里是**任务创意清单，不会自动创建线上 Issue**；
维护者可复制建议标题与正文到 GitHub Issues，并加上对应标签。

## Labels / 标签

| Label | Use for |
|-------|---------|
| `good first issue` | Small, well-scoped first contribution; no prior context needed / 适合首次贡献的小任务 |
| `data` | Contest data, dates, sources, or translations / 赛事数据、日期、来源或翻译 |
| `help wanted` | Maintainer welcomes help, possibly slightly larger / 欢迎协助、可能稍大的任务 |
| `documentation` | Docs, guides, and copy fixes / 文档、指南与文案修正 |

## Good-first-issue ideas / 新手任务创意

### 1. Add a missing contest / 推荐缺失的赛事

- **Labels:** `good first issue`, `data`
- **Suggested title:** `[Contest]: Add <contest name>`
- **How:** Fill in the [New contest issue form](../.github/ISSUE_TEMPLATE/new_contest.yml)
  with the official URL, category/audience/format dropdown selections, and
  season dates (`YYYY-MM-DD`, Asia/Shanghai). No coding required.
- **中文：** 使用 [New contest 模板](../.github/ISSUE_TEMPLATE/new_contest.yml) 提交尚未收录的赛事，附官方链接与赛段日期，无需写代码。

### 2. Verify upcoming season dates / 核对新赛季日期

- **Labels:** `good first issue`, `data`
- **Suggested title:** `[Data]: Verify <year> season dates for <contest>`
- **How:** Check an official organizer page for a contest whose upcoming season
  is still tentative or missing, then file a [Data correction](../.github/ISSUE_TEMPLATE/data_correction.md)
  (or confirm the current data is still accurate). Include the official URL and
  note whether dates are tentative.
- **中文：** 对照官方页面核对暂定或缺失的赛段日期，通过 [Data correction 模板](../.github/ISSUE_TEMPLATE/data_correction.md) 提交官方来源，并注明是否为暂定日期。

### 3. Fix a stale official link / 修复失效官方链接

- **Labels:** `good first issue`, `data`
- **Suggested title:** `[Data]: Update official URL for <contest>`
- **How:** Find contests whose official URL redirects, 404s, or points to an old
  domain; propose the current official URL with a source note.
- **中文：** 找出官网链接失效或指向旧域名的赛事，附上最新官方链接提交纠错。

### 4. Add an official source feed / 补充官方信息源

- **Labels:** `help wanted`, `data`
- **Suggested title:** `[Data]: Add source for <organizer or contest>`
- **How:** Suggest an organizer news/announcement page for the sources registry
  described in [data-model.md](./data-model.md) and [sources](../src/lib/sources.ts).
  Maintainers can wire it into the Admin Console or Agent API.
- **中文：** 推荐主办方公告页作为赛事信息来源，供维护者通过管理控制台或 Agent API 录入。

### 5. Improve bilingual contest copy / 完善中英文赛事文案

- **Labels:** `good first issue`, `data`
- **Suggested title:** `[Data]: Improve translation/summary for <contest>`
- **How:** Flag awkward or machine-sounding Chinese/English summaries, rules, or
  awards in an issue or PR, keeping facts aligned with the official source.
- **中文：** 指出生硬或机翻感的赛事简介、规则、奖项文案，并在 Issue 或 PR 中给出更自然且忠于官方说明的版本。

### 6. Docs and onboarding polish / 文档与上手体验打磨

- **Labels:** `good first issue`, `documentation`
- **Suggested title:** `[Docs]: Fix broken link or unclear step in <doc>`
- **How:** Follow the local setup steps in [CONTRIBUTING.md](../CONTRIBUTING.md),
  report dead links or unclear instructions, or send a small fix PR.
- **中文：** 按 [CONTRIBUTING.md](../CONTRIBUTING.md) 走一遍本地流程，修正失效链接或不清晰的说明。

## Maintainer tips / 维护者提示

- Prefer one concrete, verifiable outcome per issue (one contest, one URL, one
  date range) and always ask for an official source URL.
- Apply `good first issue` only when the task needs no code changes and has a
  clear definition of done.
- Point contributors to [CONTRIBUTING.md](../CONTRIBUTING.md#contributing-contest-data--贡献比赛数据)
  so they know issues, corrections, and PRs are all welcome.
