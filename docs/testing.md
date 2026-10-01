# 测试

两层。单元测试不需要任何外部依赖，E2E 需要一个跑起来的 dev server。

```bash
npm test            # 单元 + 数据完整性（271 条，无需 server）
npm run typecheck   # tsc --noEmit
npm run lint
npm run dev         # 另开一个终端
npm run e2e         # 端到端（需要 Playwright + 系统 Chrome）
```

## 单元测试

`node --experimental-strip-types --test`，跑在裸 Node 上。**因此被测模块不能有 `@/` 别名的值导入**——裸 Node 解析不了别名，只有 `import type` 会被擦除。已按相对路径（`./site.ts`）写的模块：`contest.ts`、`export.ts`、`seo.ts`、`slug.ts`、`search.ts`、`app-data/*`。

| 文件 | 覆盖 |
| --- | --- |
| `src/data/contests.test.ts` | 种子赛事库完整性：slug 唯一且可路由、枚举合法、双语字段非空、日期真实且有序、重叠窗口必须有备注解释、`periodic` 与 `season` 互斥、官网 URL 形态 |
| `src/i18n/dictionary.test.ts` | 中英叶子路径全等、嵌套 `seo`/`phase` 覆盖、无空串、插值 token 白名单、SEO 标题都带站名 |
| `src/lib/site.test.ts` | canonical/hreflang 构造、剥 query、**无法被构造路径带离本站**、`SLUG_RE` 拒绝可逃逸路由的输入 |
| `src/lib/seo.ts` → `seo.test.ts` | 每页唯一 title/description、无 `og:*`、三个 hreflang 齐备、JSON-LD 可解析且 `</` 已转义、`@id` 唯一且挂在页面节点下 |
| `src/lib/auth/mailer.test.ts` | token 默认脱敏（仅显式 opt-in 才落日志）、未配置/失败/成功三种投递语义、**永不抛异常** |
| `src/lib/preview-embedder-origin.test.ts` | postMessage 来源白名单：相似域名拒绝、沙箱预览配对规则、畸形 host 拒绝 |
| `src/lib/app-data/errors.test.ts` | 连接器错误分类的**优先级顺序**（pending/login 先于消息规则）、大小写不敏感、无消息时仍有可用文案 |
| `src/lib/agent/webhook-url.test.ts` | SSRF 防护：云元数据地址、私有段、非 https、URL 内嵌凭证、RFC1918 边界（172.15/172.32 不误伤） |
| `src/lib/agent/rate-limit.test.ts` | 固定窗口计数、窗口滚动、remaining 不为负、key 独立、过期清理 |
| `src/lib/search.test.ts` | 多词 AND、加权排序、名称前缀加权、纯标点查询不退化为「匹配全部」 |
| `src/lib/month-grid.test.ts` / `contest.test.ts` / `export.test.ts` | 月历网格、ICS 构造、时区边界、导出导入往返 |
| `src/lib/admin/pagination.test.ts` | 分页裁剪：上限/下限、查询串 `?limit=20` 被采纳、垃圾值退回默认而不是 500、`total` 是全量而非当页、`remaining` 是尾部而非「之前加之后」 |
| `src/lib/admin/csv.test.ts` | 公式注入（`=`/`+`/`@`/TAB/CR）加前缀防护，**负数保持是数字**、RFC 4180 引号与逗号转义、截断必须上报丢了几行、BOM 是真 U+FEFF |
| `src/lib/admin/sql-where.test.ts` | 动态筛选的占位符重编号：多段各自从 `$1` 起、两位数 `$10` 不被撕成 `$1`+残字、跳过的 null 段不影响其余编号 |
| `src/lib/admin/season-editor.test.ts` | 赛段/外链编解码：真实日历日（`2026-02-30` 必须被拒）、`end < start`、错误点名**行号与字段**、外链只收 http/https（`javascript:` = 存储型 XSS） |
| `src/lib/admin/bulk.test.ts` | 批量载荷：空选择被拒、**空改动被拒**、未勾选的复选框是「不修改」而不是 `false`、热度 0–100 边界、坏 slug 让整批失败、两种 slug 边界 |
| `src/lib/admin/popularity.test.ts` | 热度排序与前台 `hot` 一致、并列标记、`previewPosition` 回答「改了会排第几」、**收藏数不影响排序**（两者毫无联动） |

## E2E

`tests/e2e/run.mjs`，对着**跑起来的 server** 打，覆盖 SSR 原文、hydration、API 契约和限流。

可选环境变量，不配就 **skip 而不是 fail**（未配置本身是合法状态）：

| 变量 | 作用 |
| --- | --- |
| `ATLAS_E2E_TOKEN` | 打开 Agent API 认证读写 + 限流套件 |
| `ATLAS_E2E_ADMIN_EMAIL` / `ATLAS_E2E_ADMIN_PASSWORD` | 打开登录态套件（收藏导出、导入往返、搜索）**与管理后台套件**（下面第 9 个套件） |
| `ATLAS_E2E_RESET_LINK` | 打开密码重置全链路（从收到的邮件里复制） |
| `ATLAS_E2E_BASE` | 默认 `http://127.0.0.1:8080` |

### 九条套件

`routes render`（9 路由 × 2 视口）、`seo head`（抓 SSR 原文）、`ics feed`、`mail status`、`agent api`、`rate limiting`、`signed in`、`password reset`、**`admin console`**。

管理后台套件覆盖：页面不出现明文引导密码、收藏卡片指向收藏页、公告**可编辑**（且英文正文可见可校对）、列表总数是真实值、审计日志按 `action` 前缀筛选并导出 CSV（带 BOM）、批量操作拒绝空改动、赛段编辑器拒绝假日期并**点名行号**、热度排序预览、备份 JSON 不含账号与会话数据。

它会**改动数据**（建一条公告再删掉、隐藏两场赛事再取消隐藏）。撤销步骤在同一条用例里，下一次跑从种子状态开始。

### 三条必须知道的约束

1. **不能用内置浏览器跑这个项目。** 它加载不了 Vite 模块图，首个 hydration 入口脚本永远 pending，React 不挂载，页面停在 SSR 骨架屏——**0 个网络请求、0 条 console 错误**，看起来和真 bug 一模一样。E2E 用 Playwright 驱动**系统 Chrome**（`channel: "chrome"`），本机没下载 bundled Chromium。
2. **200 不等于渲染出来了。** 每条路由都查：真实文本长度、h1、未卡住的骨架屏、横向溢出（1440×900 和 390×844 两个视口）、console 无错误。
3. **等状态，不要等时间。** `settle()` 只等骨架屏消失；后台那些分页列表**没有骨架屏**，它们先渲染空壳、等 server fn 回来再填。所以读「共 N 条」之前必须 `waitForTotal()`，否则拿到的是 `共 0 条`，后面每条断言都变成「和 0 比较」，会因为错误的原因通过。

## 加测试时的约定

- 纯函数放 `src/lib`，测试用 `*.test.ts` + 相对路径导入 + `.ts` 后缀
- 断言**行为**不实现细节；`Record<string, string>` 这类容器是 TypeScript 的盲区，键平局要显式测
- 遇到「我的假设错了」和「产品有 bug」要分开：先读数据和领域语义，再决定改代码还是改断言。CCPC 报名窗口跨季重叠、c4 打包多场比赛——这些是**有意的建模**，写成「不许重叠」就会把正确行为标成缺陷
- **「不该发生」的断言，离触发条件差 0 等于没写。** 「编辑后旧文本消失」如果新值是旧值的**超串**（在后面追加「已修订」），这条断言永远为真；否定型用例要让新值与旧值**互不包含**
- **动态 SQL 片段在裸 Node 下测不到。** `src/lib/db.ts` 的 `Sql` 是最小封装，只做字符串拼接 + `$N` 绑定，**不支持** postgres.js 的嵌套片段。所以动态筛选必须走 `src/lib/admin/sql-where.ts` 编成 text+params，占位符重编号才有单测可写
