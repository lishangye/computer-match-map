# 赛图 Contest Atlas

[![CI](https://github.com/lishangye/computer-match-map/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lishangye/computer-match-map/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

计算机竞赛聚合站：把算法、AI / 数据科学、安全与系统赛事的介绍和 2026–2027 赛程摊在一张图上。仓库名：**computer-match-map**。

[English README](./README.md) · [在线站点](https://atlas.ztyrlsy.site) · [文档索引](./docs/README.md)

![赛图中文界面实拍：筛选赛事 → 查看时间线 → 加进日历](./screenshots/readme-hero-zh.png)

[![直接试用（中文）](./docs/assets/readme/button-try-zh.svg)](https://atlas.ztyrlsy.site/?lang=zh) [![补一场比赛](./docs/assets/readme/button-submit.svg)](https://atlas.ztyrlsy.site/submit?lang=zh) [![给项目 Star](./docs/assets/readme/button-star.svg)](https://github.com/lishangye/computer-match-map)

**筛选 → 时间线 → 加进日历**：图为真实中文界面实拍。三个入口分别打开中文站、投稿一场缺失的比赛，以及 GitHub 仓库首页（引到仓库顶部的 Star，不会自动加星）。

## 快速开始

依赖用 npm 管理。在项目根目录：

```bash
npm install
npm run dev
```

开发服务监听 `0.0.0.0:8080`。浏览器打开 `http://localhost:8080`（默认英文，加 `?lang=zh` 切中文）。

```bash
npm run build      # vite build + db:migrate
npm run db:migrate # 仅应用 migrations/
npm run typecheck
npm test
```

**Windows 提示：** 编辑中文内容时优先用 UTF-8。PowerShell 容易弄乱编码；用 Python 以 UTF-8 写文件更稳妥。

## 功能

- 赛事目录与筛选（类型、对象、个人/组队、线上/线下、状态、月份、搜索），支持结构化美元奖金（`prize_usd`）筛选/排序与快捷筛选标签
- 详情页（赛制、考察内容、奖项、时间线、站点、相关比赛、`.ics` 导出）
- 年历视图与中英界面切换（英文为无参数规范 URL，中文为 `?lang=zh`；语言由 URL 决定并与 SSR 首包一致，详见 [docs/seo.md](./docs/seo.md)）
- 收藏与备忘：游客可在 `localStorage` 收藏赛事（登录时自动合并到账号），`/saved` 支持本地 JSON 导入/导出与 `.ics` 导出；登录用户还可保存私人备忘
- 一键订阅年历（Google、Apple、Outlook、`.ics`）与首页即将截止赛事条
- 账号：基于 Better Auth 1.7 的邮箱/密码体系（注册、登录、找回密码、密码策略、持久化渐进登录锁定、账号自助管理：修改邮箱/密码、活跃会话列表与逐设备撤销、数据导出、注销账号）
- 社区：赛事评论（一级回复、有用投票、举报）与 `/teams` 组队/学习搭子大厅，支持申请、私密联系方式解锁与我的组队面板
- 独立 **管理控制台**（`/admin-console`）：用户（含锁定一键解锁）、会话（含登录防护桶）、社区审核、公告、赛事 CRUD、API Token、审计日志
- **Agent API**（`/api/agent/v1`）：Bearer Token 的赛事读写 HTTP 接口
- SEO 集合落地页（`/closing-soon`、`/ai`、`/cash-prizes`、`/online`、`/open-to-all`）与公开 `/sources` 数据源状态页
- **已结束赛事自动隐藏**：按 Asia/Shanghai 日历日，某赛事的全部赛段都已结束（`statusOf(contest, todayISO()) === "ended"`）后，会在请求时自动从公开页面、搜索/年历、sitemap、`.ics` 与详情路由（返回 404）中消失；仍保留在管理控制台和 Agent API 中供维护

## Tabbit 妙招

仓库内置了一份可直接发布到 [Tabbit](https://www.tabbit.com/) 妙招市场的技能包：在 Tabbit 对话框输入 `/` 选择「计算机竞赛日历」，说出方向或时间范围，就会读取赛图公开页面（`/contest` 筛选、专题页、`/contest/<slug>` 详情页），按截止日期列出赛事、奖金与日历订阅方式。

- 任务妙招（Agent Skill）：[skills/contest-atlas-calendar/SKILL.md](skills/contest-atlas-calendar/SKILL.md)
- 提示词妙招（变量 `{{需求}}`）：[skills/contest-atlas-calendar/prompt.md](skills/contest-atlas-calendar/prompt.md)
- 发布说明（标题、简介、封面建议与使用示例）：[skills/README.md](./skills/README.md)

## 技术栈

| 层级 | 选型 |
|------|------|
| UI | React 19、Tailwind CSS 4 |
| 应用 / 路由 | Vite 8、TanStack Router、TanStack Start、TanStack Query |
| 鉴权 | better-auth 1.7（邮箱密码） |
| 数据 | Postgres（`DATABASE_URL`）或本地 PGLite 回退 |
| 部署 | Nitro / Vercel（`vercel.json`），或独立 Node 服务（`NITRO_PRESET=node-server`） |

## 环境变量

### 自托管 Vercel + 鉴权必填

| 变量 | 作用 |
|------|------|
| `DATABASE_URL` | **池化（pooled）** Postgres 连接串（如 Neon pooler）。`npm run build` 中的迁移也使用它。未设置则本地/预览用 PGLite。 |
| `BETTER_AUTH_SECRET` | 会话签名密钥。**生产必填**（缺则 fail-closed）。 |
| `BETTER_AUTH_URL` | Better Auth 使用的公开站点 Origin。Vercel preview 域名不会自动加入 `trustedOrigins`。 |
| `ATLAS_PUBLIC_ORIGIN` | 站点公开 Origin，用于 canonical / feed 链接（生产建议必填）。 |
| `BOOTSTRAP_ADMIN_EMAIL` | 管理控制台引导管理员邮箱。 |
| `BOOTSTRAP_ADMIN_PASSWORD` | 该账号密码；生产环境请使用 **≥ 8 位**。 |
| `VITE_AUTH_ENABLED` | 构建期公开开关；默认 `"true"`（开启真实邮箱密码登录）。 |

### 可选

| 变量 | 作用 |
|------|------|
| `BETTER_AUTH_TRUSTED_PROXY_HEADERS` | 默认启用（Better Auth 1.7 `advanced.trustedProxyHeaders: true`），确保 nginx / Cloudflare / Vercel 反代下的 `x-forwarded-host` / `x-forwarded-proto` 生效。仅在无受信任反代直连部署时设为 `"false"`。 |
| `ATLAS_AGENT_TOKEN` 或 `ADMIN_API_TOKEN` | Agent API 可选环境 Bearer（除个人资源外的全部 scope；个人端点仍需绑定用户的令牌）。 |
| `ATLAS_AGENT_WEBHOOK_URL` / `ATLAS_WEBHOOK_SECRET` | 可选：环境令牌的回调地址，以及 webhook 投递的 HMAC-SHA256 签名密钥（`X-Atlas-Signature`）。 |
| `ATLAS_AGENT_CORS_ORIGINS` | 可选：允许浏览器调用 Agent API 的精确 Origin（逗号分隔）；未设置时关闭 CORS。 |
| `ATLAS_MAIL_WEBHOOK` / `ATLAS_MAIL_LOG_TOKEN` | 可选：邮件转发地址（重置密码 / 摘要投递），以及在日志中打印重置链接的开发期显式开关（`1`）。 |

`VITE_*` 是构建期公开值，会被打进客户端包——不要放密钥，修改后需重新部署。设置 `DATABASE_URL` 时，`migrations/` 下的迁移会在 `npm run build` 期间执行。

自托管 Vercel 或 VPS/node-server 配置、Origin 注意事项与生产 fail-closed 说明见 [docs/deployment.md](./docs/deployment.md)。

## 管理控制台

路径：**`/admin-console`**（旧 `/admin` 会跳转）。需要 `profiles.role = 'admin'`。

临时引导管理员（应用代码播种 — **任何共享/生产环境务必立即改密或轮换**）：

- 邮箱：`admin@example.com`
- 密码：`admin`
- 显示名：`admin`

普通注册只会得到 `user` 角色。详见 [docs/admin-console.md](./docs/admin-console.md)。

## Agent API

稳定基路径：`/api/agent/v1`。在管理控制台 → API Tokens 签发（形如 `atlas_…`），或设置 `ATLAS_AGENT_TOKEN` / `ADMIN_API_TOKEN`。

完整说明：[docs/agent-api.md](./docs/agent-api.md)。

## 目录结构

```
src/
  routes/           # 页面与 API（TanStack 文件路由）
  data/             # Contest 类型与静态种子目录
  lib/              # 鉴权、赛事存储、Agent 鉴权、管理端函数、数据库
  components/       # UI 组件
  i18n/             # 界面文案词典
migrations/         # 0001_auth … 0013_reminder_delivery_retries
docs/               # 项目文档
scripts/            # migrate、migration-plan、sign-out-plan、auth-config 测试
```

## 新增 / 维护赛事

运行时以数据库表 `contests` 为准。表为空时会从 [src/data/contests.ts](./src/data/contests.ts) 幂等播种。日常增删改请用：

- 管理控制台 → 赛事（`/admin-console/contests`），或
- Agent API（见 [docs/agent-api.md](./docs/agent-api.md)）

字段约定（与 `src/data/types.ts` 一致）：

- `id`、`slug`：英文短横线，全表唯一
- `name_*`、`short_*`、`summary_*`、`rules_*`、`focus_*`、`awards_*`、`weight_*`、`organizer_*`：中英都写
- `category`：`oi` | `algorithm` | `ctf` | `systems` | `dev` | `online`
- `audience`：`middle` | `college` | `open`
- `format.team`：`individual` | `team` | `both`
- `format.venue`：`online` | `onsite` | `hybrid`
- `season`：ISO 日期 `YYYY-MM-DD`；只能精确到月份时用当月 1 日到月末，并在 `note_*` 写明「以官网为准」
- 每周都有、没有决赛日：设 `periodic: true`，`season` 留空
- 状态不必手填：`src/lib/contest.ts` 的 `statusOf` 按 Asia/Shanghai「今天」与 `season` 计算

固定界面文案改 [src/i18n/dictionary.ts](./src/i18n/dictionary.ts)（中英键必须对齐）。赛正文写在数据里，不要塞进词典。

## 参与贡献

- [贡献指南](./CONTRIBUTING.md) — 本地环境、必跑检查、提交与 PR 流程、发布说明规则、赛事数据纠错路径
- [行为准则](./CODE_OF_CONDUCT.md) — Contributor Covenant v2.1
- [安全策略](./SECURITY.md) — 私下报告漏洞与密钥处理
- [GitHub Issues](https://github.com/lishangye/computer-match-map/issues) — Bug、功能建议与赛事数据纠错（请使用对应模板）
- [GitHub Discussions](https://github.com/lishangye/computer-match-map/discussions) — 提问、想法与社区交流

欢迎纠正赛事赛程等数据——请附上官方来源链接，便于维护者核实。

## 许可证

基于 [MIT 许可证](./LICENSE) 发布。Copyright (c) 2026 lishangye。

`package.json` 保留 `"private": true` 以避免误发布到 npm，不影响 MIT 许可证下的使用。

## 说明

赛程会变。站点展示的是近年公开档期，报名和开赛以官网通知为准。
