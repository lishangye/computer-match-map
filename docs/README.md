# Contest Atlas documentation / 文档索引

Bilingual index of project docs. Start from the root READMEs, then dive into topics below.

中英文档索引。先看根目录 README，再按主题深入。

## Root / 根目录

| Doc | Description |
|-----|-------------|
| [README.md](../README.md) | Primary English project overview |
| [README.zh-CN.md](../README.zh-CN.md) | 完整中文说明 |

## Guides / 指南

| Doc | EN | 中文 |
|-----|----|------|
| [architecture.md](./architecture.md) | System architecture | 系统架构 |
| [development.md](./development.md) | Local development (Windows notes, port 8080) | 本地开发 |
| [admin-console.md](./admin-console.md) | Admin UI, bootstrap admin, contests, tokens | 管理控制台 |
| [agent-api.md](./agent-api.md) | Agent HTTP API + Bearer auth | Agent API |
| [deployment.md](./deployment.md) | Env vars, production fail-closed | 部署与环境变量 |
| [seo.md](./seo.md) | Bilingual SEO URLs, topics, sitemap, Search Console submission, verification and rollback | 双语 SEO URL、专题、站点地图、站长工具提交、验证与回滚 |
| [data-model.md](./data-model.md) | Tables, overrides, migrations 0001–0013 | 数据模型 |
| [calendar.md](./calendar.md) | Calendar feeds, stable UIDs, `event_id`, timezone export policy | 日历订阅、稳定 UID、event_id 与时区导出规则 |
| [security.md](./security.md) | Bootstrap rotation, token hashing, no client secrets | 安全要点 |
| [community-growth.md](./community-growth.md) | Good-first-issue ideas and data-contribution onboarding | 新手任务与社区增长 |

## Related in-repo notes / 仓库内相关说明

- `src/lib/agent/README.md` — Agent module extension points
- [`skills/README.md`](../skills/README.md) — Tabbit 妙招（任务 / 提示词）发布说明与使用示例
- `migrations/*.sql` — schema source of truth
- `AGENTS.md` — workspace agent notes (if present)

## Conventions

- Do not put real Bearer tokens or `.env` secrets in docs — use placeholders like `atlas_…` and `$TOKEN`.
- Prefer documenting actual code paths under `src/` and `migrations/`.
