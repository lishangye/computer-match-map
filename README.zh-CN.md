# 赛图 Contest Atlas

计算机竞赛聚合站。一场比赛一份中英数据，页面只是把它摊开：介绍、赛程、筛选、年历。仓库名：**computer-match-map**。

[English README](./README.md) · [文档索引](./docs/README.md)

## 功能

- 赛事目录与筛选（类型、对象、个人/组队、线上/线下、状态、月份、搜索）
- 详情页（赛制、考察内容、奖项、时间线、站点、相关比赛、`.ics` 导出）
- 年历视图与中英界面切换（`localStorage` 键 `atlas-lang`，或 `?lang=zh` / `?lang=en`）
- 账号：邮箱/密码，以及经 Grok 鉴权中介的 Google / X
- 按账号存储的收藏与私人备忘
- 独立 **管理控制台**（`/admin-console`）：用户、会话、公告、赛事 CRUD、API Token、审计日志
- **Agent API**（`/api/agent/v1`）：Bearer Token 的赛事读写 HTTP 接口

## 技术栈

| 层级 | 选型 |
|------|------|
| UI | React 19、Tailwind CSS 4 |
| 应用 / 路由 | Vite 8、TanStack Router、TanStack Start、TanStack Query |
| 鉴权 | better-auth（邮箱密码 + Grok OAuth 中介） |
| 数据 | Postgres（`DATABASE_URL`）或本地 PGLite 回退 |
| 部署 | Nitro / Vercel（`vercel.json`） |

## 快速开始

依赖用 npm 管理。在项目根目录：

```bash
npm install
npm run dev
```

开发服务通过 `scripts/with-app-env.mjs` 监听 `0.0.0.0:8080`（启动 Vite 前合并 `.grok/app-env.json` 中的 `VITE_*`）。浏览器打开 `http://localhost:8080`。

```bash
npm run build      # vite build + db:migrate
npm run db:migrate # 仅应用 migrations/
npm run typecheck
npm test
```

**Windows 提示：** 编辑中文内容时优先用 UTF-8。PowerShell 容易弄乱编码；用 Python 以 UTF-8 写文件更稳妥。

## 环境变量

仅服务端（切勿把密钥打进客户端包）：

| 变量 | 作用 |
|------|------|
| `DATABASE_URL` | Postgres 连接串。未设置则用 PGLite（本地/预览）。 |
| `BETTER_AUTH_SECRET` | 会话签名密钥。**生产必填**（缺则 fail-closed）。 |
| `BETTER_AUTH_URL` | Better Auth 使用的公开站点 Origin。 |
| `GROK_AUTH_ISSUER` | OAuth 中介 Issuer（可选，有默认值）。 |
| `GROK_AUTH_CLIENT_ID` / `GROK_AUTH_CLIENT_SECRET` | 中介客户端。生产与 secret **同时必填**。 |
| `GROK_PROJECT_ID` | 部署方注入；标记为已部署（非 preview）模式。 |
| `VITE_AUTH_ENABLED` | 构建开关（`"false"` 关闭鉴权 UI）。 |
| `ATLAS_AGENT_TOKEN` 或 `ADMIN_API_TOKEN` | Agent API 可选环境 Bearer（赛事读写全开）。 |

生产 fail-closed 说明见 [docs/deployment.md](./docs/deployment.md)。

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
migrations/         # 0001_auth … 0004_contests_store
docs/               # 项目文档
scripts/            # with-app-env、migrate、preview 等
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

## 许可证

`package.json` 中 `"private": true`。尚未发布公开许可证文件。

## 说明

赛程会变。站点展示的是近年公开档期，报名和开赛以官网通知为准。
