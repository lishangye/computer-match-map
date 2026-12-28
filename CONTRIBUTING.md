# Contributing to Contest Atlas / 参与贡献赛图

Thanks for helping improve Contest Atlas! / 感谢你参与改进赛图！

By participating, you agree to follow our [Code of Conduct](./CODE_OF_CONDUCT.md).
参与贡献即表示你同意遵守[行为准则](./CODE_OF_CONDUCT.md)。

## Prerequisites / 环境要求

- **Node.js 22.x** (matches `engines` in `package.json`) / Node.js 22.x（与 `package.json` 的 `engines` 一致）
- **npm** (bundled with Node.js 22; the repo tracks `package-lock.json`) / npm（Node.js 22 自带；仓库提交了 `package-lock.json`）
- **Git**

## Local setup / 本地开发

```bash
npm ci
npm run dev
```

The dev server binds `0.0.0.0:8080` and uses
the local PGLite fallback when `DATABASE_URL` is unset. Open
`http://localhost:8080`.

开发服务监听 `0.0.0.0:8080`；未设置
`DATABASE_URL` 时使用本地 PGLite 回退。浏览器打开 `http://localhost:8080`。

Use `npm ci` for a clean, lockfile-exact install (use `npm install` only when
intentionally updating dependencies). / 请用 `npm ci` 按锁文件安装（只有刻意更新依赖时才用 `npm install`）。

## Required checks before opening a PR / 提交 PR 前的必跑检查

Run these from the repo root and make sure they pass: / 在仓库根目录运行并确保全部通过：

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

- `npm run build` runs `vite build` followed by `db:migrate`. With no
  `DATABASE_URL`, the migration step skips cleanly and the build still
  succeeds. / `npm run build` 会执行 `vite build` 和 `db:migrate`；未设置
  `DATABASE_URL` 时迁移会正常跳过，构建仍可成功。
- `npm run e2e` is **optional** for typical PRs and **requires a running dev
  server** (start `npm run dev` in another terminal) plus Playwright/system
  Chrome. See [docs/testing.md](./docs/testing.md). / `npm run e2e` 对一般 PR 是
  **可选项**，且**需要先启动 dev server**（另开终端运行 `npm run dev`）以及
  Playwright/系统 Chrome。详见 [docs/testing.md](./docs/testing.md)。

## Secrets and environment variables / 密钥与环境变量

- **Never commit `.env`, `.env.*`, credentials, real tokens, or private server
  paths.** `.env` and `.env.*` are gitignored. / **不要提交 `.env`、`.env.*`、
  凭据、真实 Token 或内部服务器路径。** `.env` 与 `.env.*` 已在 `.gitignore` 中忽略。
- `VITE_*` variables are **build-time public** values inlined into the client
  bundle. Never put secrets there. / `VITE_*` 是**构建期公开**变量，会打进客户端
  包，绝不要放密钥。
- Server-only secrets (`DATABASE_URL`, `BETTER_AUTH_SECRET`,
  `BOOTSTRAP_ADMIN_PASSWORD`, `ATLAS_AGENT_TOKEN`, `ATLAS_WEBHOOK_SECRET`) belong in
  server-side environment configuration, never in docs, commits, screenshots, or
  the browser. / 服务端密钥（`DATABASE_URL`、`BETTER_AUTH_SECRET`、
  `BOOTSTRAP_ADMIN_PASSWORD`、`ATLAS_AGENT_TOKEN`、`ATLAS_WEBHOOK_SECRET`）只放在服务端环境
  配置中，不要写进文档、提交、截图或浏览器端。
- Use placeholders such as `atlas_…` and `$TOKEN` in examples. / 示例中请使用
  `atlas_…`、`$TOKEN` 等占位符。
- Report security vulnerabilities privately as described in
  [SECURITY.md](./SECURITY.md), not in public issues. / 安全漏洞请按
  [SECURITY.md](./SECURITY.md) 私下报告，不要公开提 Issue。

## Branch and pull request flow / 分支与 PR 流程

1. Create a topic branch from `main`, e.g. `feat/…`, `fix/…`, `docs/…`, or
   `test/…`. / 从 `main` 拉出主题分支，例如 `feat/…`、`fix/…`、`docs/…`、`test/…`。
2. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit
   messages: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, with an
   optional scope such as `fix(admin): …`. / 提交信息遵循
   [Conventional Commits](https://www.conventionalcommits.org/)：`feat:`、`fix:`、
   `docs:`、`test:`、`refactor:`、`chore:`，可带 `fix(admin): …` 这类 scope。
3. Keep pull requests focused and explain the motivation and behavior changes. /
   PR 保持聚焦，并说明动机与行为变化。
4. Fill in the pull request template, link related issues, and include
   screenshots for UI changes. / 按 PR 模板填写，关联相关 Issue；UI 改动请附截图。
5. Run the required checks above and ensure CI is green. / 跑完上述必跑检查并确保
   CI 通过。
6. A maintainer reviews and merges PRs targeting `main`. / 目标为 `main` 的 PR
   由维护者审阅并合并。

## Release notes / 发布说明

When a maintainer drafts release notes for a version, lead with the user-visible
changes in this release — guest saves, calendar subscription/export, team-up
board, source-status page, and similar reader-facing updates — and list internal
engineering changes after them. If a contest count is included, state the
snapshot date and link to the live catalog
([atlas.ztyrlsy.site/contest](https://atlas.ztyrlsy.site/contest)) instead of
presenting it as a permanent total. Documenting the draft is not a request to
publish a new release. / 维护者起草版本发布说明时，先写本版用户可见的变化——游客收藏、
日历订阅/导出、组队大厅、数据源状态页等读者可感知的更新——再列工程内部变动。若写到赛事数量，
必须注明快照日期并附上实时目录链接
（[atlas.ztyrlsy.site/contest](https://atlas.ztyrlsy.site/contest)），不要把它当成长期固定总数。
整理发布说明不代表要发布新版本。

## Contributing contest data / 贡献比赛数据

**No coding is required.** Contest data contributions are some of the most
valuable (and easiest) ways to help. / **无需写代码。** 贡献赛事数据是最有价值、也最容易上手的参与方式之一。

- **Suggest a missing contest / 推荐缺失赛事:** open an issue with the
  [New contest template](./.github/ISSUE_TEMPLATE/new_contest.yml)
  (`.github/ISSUE_TEMPLATE/new_contest.yml`). Include the contest name in
  Chinese and/or English, an official organizer URL, category, audience, team
  format, venue format, and season dates as `YYYY-MM-DD` in Asia/Shanghai. Its
  structured dropdowns use the same values as `src/data/enums.ts`. / 使用
  [New contest 模板](./.github/ISSUE_TEMPLATE/new_contest.yml) 提交 Issue，填写
  中英文赛事名称、官方来源链接、分类、面向人群、参赛形式、举办形式和
  `YYYY-MM-DD`（Asia/Shanghai）赛段日期；下拉选项与 `src/data/enums.ts` 一致。
- **Correct existing data / 纠正已有数据:** use the
  [Data correction template](./.github/ISSUE_TEMPLATE/data_correction.md) and
  link the official source for the expected value. / 使用
  [Data correction 模板](./.github/ISSUE_TEMPLATE/data_correction.md)，并附上支持
  期望值的官方来源链接。
- **Submit a data PR or update via API / 通过 PR 或 API 更新:** contest data can
  be reviewed as JSON files under `data/contests/<slug>.json`. Run
  `npm run contests:export` to write the current database catalog into that
  directory, edit the relevant `<slug>.json`, then open a PR. Maintainers can
  review the diff and apply it with `npm run contests:import -- --dry-run` and
  `npm run contests:import`; import is idempotent and never overwrites an
  existing row's `hidden` flag, verification stamps, favorites, or private
  notes. You can also submit a new contest through the in-site
  [`/submit`](http://localhost:8080/submit) form, open an issue, or propose the
  exact values and let a maintainer apply them through the Admin Console
  ([docs/admin-console.md](./docs/admin-console.md)) or Agent API
  ([docs/agent-api.md](./docs/agent-api.md)). The legacy seed file
  `src/data/contests.ts` is only used when the `contests` table is empty. /
  赛事数据可以用 `data/contests/<slug>.json` 以 JSON 文件形式提交 PR：运行
  `npm run contests:export` 从数据库导出当前目录，修改对应 `<slug>.json` 后提交；
  维护者用 `npm run contests:import -- --dry-run` 校验、`npm run contests:import`
  幂等入库（不会覆盖已有记录的 `hidden`、核对时间/核对人、用户收藏与私人备忘）。
  也可以在站内 [`/submit`](http://localhost:8080/submit) 表单投稿，或通过 Issue /
  管理控制台 / Agent API 提交；`src/data/contests.ts` 仅作为空库时的种子数据。

Look for issues labelled `good first issue`, `data`, or `help wanted`. Ready-to-use
good-first-issue ideas live in [docs/community-growth.md](./docs/community-growth.md).
/ 欢迎关注带 `good first issue`、`data` 或 `help wanted` 标签的 Issue；可直接使用的
新手任务清单见 [docs/community-growth.md](./docs/community-growth.md)。

## Data corrections and contest updates / 数据纠错与赛事更新

Schedules, rules, and awards change often. If you spot a contest data mistake,
please **open an issue using the Data correction template**
(`.github/ISSUE_TEMPLATE/data_correction.md`). Include the contest name/slug,
the field, the current value, the expected value, an **official source URL**,
and any notes. / 赛程、规则与奖项经常变化。若发现赛事数据有误，请**使用
“Data correction” 模板提交 Issue**（`.github/ISSUE_TEMPLATE/data_correction.md`），
写明赛事名称/slug、字段、当前值、期望值、**官方来源链接**和备注。

Runtime contest data lives in the database and is maintained by the project
maintainers (via the Admin Console or Agent API); the seed data lives in
`src/data/contests.ts`. If you can, include a proposed seed fix in a PR that
references the official source. / 线上赛事数据以数据库为准，由维护者通过管理控制台
或 Agent API 维护；种子数据位于 `src/data/contests.ts`。如方便，可在 PR 中附上
基于官方来源的种子数据修正。

## Bugs, features, and questions / 问题、建议与讨论

- Use the [issue templates](./.github/ISSUE_TEMPLATE/) for bug reports, feature
  requests, new contests, and data corrections. / Bug、功能建议、新赛事推荐、数据纠错请使用
  [Issue 模板](./.github/ISSUE_TEMPLATE/)。
- Use [GitHub Discussions](https://github.com/lishangye/computer-match-map/discussions)
  for questions and general discussion. / 提问与一般讨论请使用
  [GitHub Discussions](https://github.com/lishangye/computer-match-map/discussions)。
- Community expectations are in the [Code of Conduct](./CODE_OF_CONDUCT.md);
  security reporting is in [SECURITY.md](./SECURITY.md). / 社区规范见
  [行为准则](./CODE_OF_CONDUCT.md)；安全报告见 [SECURITY.md](./SECURITY.md)。
