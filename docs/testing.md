# 测试

两层。单元测试不需要任何外部依赖，E2E 需要一个跑起来的 dev server。

```bash
npm test            # 单元 + 数据完整性 + i18n（无需 server）
npm run typecheck   # tsc --noEmit
npm run lint
npm run dev         # 另开一个终端
npm run e2e         # 端到端（需要 Playwright + 系统 Chrome）
```

## 单元测试

分别以 `node --test`（`scripts/**/*.test.mjs`）和
`node --experimental-strip-types --test`（`src/**/*.test.ts`）在裸 Node 上运行。
裸 Node 解析不了 `@/` 别名，只有 `import type` 会被擦除（可用别名）；因此未配置解析钩子、直接在裸 Node 中加载的项目内部 TypeScript 值导入必须使用带 `.ts` 后缀的相对路径（例如 `./site.ts`、`./contest.ts`、`./seo.ts`，仅示例，不是完整清单；内置模块和 npm 依赖按各自包名/Node 规范导入，配置了 `registerHooks` 的测试不受此限）。需要在测试里加载依赖 `@/` 别名或 server 包装器的模块时，测试文件会用 `registerHooks` 注册本地解析钩子或替身，例如 `src/lib/contests-store.public.test.ts`、`src/lib/account-export.test.ts`、`src/lib/community.functions.admin.test.ts`、`src/lib/admin/source-store.test.ts`。

`npm test` 通过 `scripts/run-tests.mjs` 自动递归发现这两类测试文件，新增测试不需要再手动往 `package.json` 的文件清单里加名字。

下表是部分关键测试的示例，不是完整清单；实际测试文件由 `npm test` 自动发现：

| 文件 | 覆盖 |
| --- | --- |
| `src/data/contests.test.ts` | 种子赛事库完整性：slug 唯一且可路由、枚举合法、双语字段非空、日期真实且有序、重叠窗口必须有备注解释、`periodic` 与 `season` 互斥、官网 URL 形态 |
| `src/i18n/dictionary.test.ts` | 中英叶子路径全等、嵌套 `seo`/`phase` 覆盖、无空串、插值 token 白名单、SEO 标题都带站名 |
| `src/lib/site.test.ts` | canonical/hreflang 构造、剥 query、**无法被构造路径带离本站**、`SLUG_RE` 拒绝可逃逸路由的输入 |
| `src/lib/seo.ts` → `seo.test.ts` | 每页唯一 title/description/robots、OG/Twitter 与有效预览图、按语言自指 canonical + zh-CN/en/x-default、查询参数规范化、JSON-LD 安全转义、WebSite/CollectionPage/ItemList/BreadcrumbList；双语 Event 语义：仅唯一未结束且时间有效的真实比赛阶段输出单个 Event（同 URL 不重复），多轮/多站点/报名/工作坊/周期/过期/非法日期/同日倒序时间不输出 Event，不出现 EventCompleted、位置、价格或优惠字段 |
| `src/lib/catalog-load.ts` → `catalog-load.test.ts` | 公开数据读取异常包装为安全 503 语义错误（不泄漏底层错误）、真实空数组保留、错误响应头 no-store/retry-after、禁用缓存与内部信息；中英文错误文案完整且互异 |
| `src/lib/topics.ts` → `topics.test.ts` | 分类/年度专题只由公开未结束数据生成、排除隐藏/结束/周期/无日期赛事、不生成重复 AI 分类、年份只来自真实数据、空专题返回 null |
| `src/lib/auth/mailer.test.ts` | token 默认脱敏（仅显式 opt-in 才落日志）、未配置/失败/成功三种投递语义、**永不抛异常** |
| `scripts/auth-config.test.mjs` | 生产 fail-closed 鉴权配置、`BETTER_AUTH_URL` / `trustedOrigins` 规范化，以及 Better Auth 1.7 `trustedProxyHeaders` 反代头解析 |
| `src/lib/agent/webhook-url.test.ts` | SSRF 防护：云元数据地址、私有段、非 https、URL 内嵌凭证、RFC1918 边界（172.15/172.32 不误伤） |
| `src/lib/agent/rate-limit.test.ts` | 固定窗口计数、窗口滚动、remaining 不为负、key 独立、过期清理 |
| `src/lib/search.test.ts` | 多词 AND、加权排序、名称前缀加权、纯标点查询不退化为「匹配全部」 |
| `src/lib/month-grid.test.ts` / `contest.test.ts` / `export.test.ts` | 月历网格、ICS 构造、时区边界、导出导入往返 |
| `src/lib/contests-store.public.test.ts` | 公开目录边界：`listPublic` / `getPublicBySlug` 过滤已结束与隐藏赛事，保留 periodic、upcoming、ongoing 与最后一天；搜索/分类过滤同样不泄漏已结束赛事 |
| `src/lib/admin/pagination.test.ts` | 分页裁剪：上限/下限、查询串 `?limit=20` 被采纳、垃圾值退回默认而不是 500、`total` 是全量而非当页、`remaining` 是尾部而非「之前加之后」 |
| `src/lib/admin/csv.test.ts` | 公式注入（`=`/`+`/`@`/TAB/CR）加前缀防护，**负数保持是数字**、RFC 4180 引号与逗号转义、截断必须上报丢了几行、BOM 是真 U+FEFF |
| `src/lib/admin/sql-where.test.ts` | 动态筛选的占位符重编号：多段各自从 `$1` 起、两位数 `$10` 不被撕成 `$1`+残字、跳过的 null 段不影响其余编号 |
| `src/lib/admin/season-editor.test.ts` | 赛段/外链编解码：真实日历日（`2026-02-30` 必须被拒）、`end < start`、错误点名**行号与字段**、外链只收 http/https（`javascript:` = 存储型 XSS） |
| `src/lib/admin/bulk.test.ts` | 批量载荷：空选择被拒、**空改动被拒**、未勾选的复选框是「不修改」而不是 `false`、热度 0–100 边界、坏 slug 让整批失败、两种 slug 边界 |
| `src/lib/admin/popularity.test.ts` | 热度排序与前台 `hot` 一致、并列标记、`previewPosition` 回答「改了会排第几」、**收藏数不影响排序**（两者毫无联动） |
| `src/lib/admin/contest-diff.test.ts` | 审计 diff：赛段**只调顺序不算改动**（顺序变了但又挪了日期仍要报）、标签顺序算改动、嵌套 `format.venue`、清空字段与缺失字段的区别、**`updatedAt` 不算内容改动**（否则每次保存都非空，diff 就没人看了） |
| `src/lib/trust.test.ts` | 信任判定：pg / PGLite 两种时间戳形状读出同一天、UTC 午夜前后的上海日历日、阈值当天是 `fresh` 不是 `stale`、**核对优先于年龄**（半年前核对过的记录不算过期）、`fresh` 不出警告（到处发警告等于没警告） |
| `src/lib/reminders.test.ts` | 报名截止取 `end`、其他赛段取 `start`（已开始的不再提醒）、窗口两端都含、**periodic 一条都不产**（周更赛事会把摘要钉死）、`favoritesOnly` **在 limit 之前**过滤 |
| `src/lib/feed.test.ts` | RSS/Atom 结构闭合、RSS 用 RFC 822 而 Atom 用 ISO 8601、**CDATA 里的 `]]>` 要拆开**、XML 1.0 根本没有的控制字符要删（不是转义）、tab/LF 必须保留 |
| `src/lib/feedback.test.ts` | 未知 kind 降级而不是丢弃（反馈稀缺，丢一条比归错类更糟）、slug 走 `SLUG_RE`（它会进后台列表和链接）、联系方式不按邮箱校验、**终态不可回退**（`resolved` 不能改成 `rejected`，那是改写历史） |
| `src/lib/notify.test.ts` | 没东西可说就**不发信**（空摘要会教会读者屏蔽发件人）、赛段日期移动报成「移动」而不是「新增+移除」、长文本截断（变更通知会被转发，整条记录不该进收件箱） |
| `src/lib/account-input.test.ts` | 邮箱拒绝换行（**邮件头注入**）、改邮箱拒绝无变化、密码长度边界、**注销确认短语要一字不差**（`删除我的帐号` 这种形近词必须被拒） |
| `src/lib/auth/security.test.ts` | 密码策略（长度、弱口令黑名单、邮箱回显）、受信反代下的客户端 IP 解析（未信任时忽略伪造头）、渐进锁定档位、认证错误码不泄露账号是否存在 |
| `src/lib/auth/safe-redirect.test.ts` / `sign-in-gate.test.ts` / `reset-redirect.test.ts` | 仅允许同源相对跳转（拒绝开放重定向）、会话检查中的 pending 态、找回密码跳转保留 `lang=zh` |
| `src/lib/community.test.ts` | 评论/组队输入校验、联系方式可见性矩阵（仅作者或已通过申请者可见）、回复最多一层、名额递减与满员转换、社区限流桶命名 |
| `src/i18n/save-key-usage.test.ts` | 账号页与管理端表单不得复用赛事收藏文案键（`t.save` / `t.saved` / `t.saveLocked`） |
| `src/lib/admin/notice-lifecycle.test.ts` | 公告过期日期按 Asia/Shanghai 当日结束解析、空值/坏值不生成非法时间 |
| `src/lib/admin/source-store.test.ts` | PGLite 集成路径验证数据源按 id 更新（修改 URL 不重复插行） |
| `scripts/sync-contests.test.mjs` | `data/contests/<slug>.json` 导出/导入往返、幂等、dry-run、保留 `hidden`/`verified_*`/收藏/笔记、拒绝非法 JSON/slug/schema |
| `src/lib/submission.test.ts` | 站内投稿校验（分类含 `ai`、日期范围、URL、必填项）与一键转正（唯一 slug、来源链接、赛段生成） |
| `src/lib/archive.test.ts` / `src/lib/sitemap.test.ts` | `/archive` 只收已结束非周期且未隐藏赛事、年份/分类筛选；`sitemap.xml` 双语言逐条自引/互指/x-default、XML 可解析与转义、排除私有/空专题/结束赛事、可靠 lastmod |
| `scripts/backup-postgres.test.mjs` | `deploy/backup-postgres.sh` 的 `bash -n` 语法检查、`--dry-run` 不落盘、无硬编码密码 |

## E2E

`tests/e2e/run.mjs`，对着**跑起来的 server** 打，覆盖 SSR 原文、hydration、API 契约和限流。

可选环境变量，不配就 **skip 而不是 fail**（未配置本身是合法状态）：

| 变量 | 作用 |
| --- | --- |
| `ATLAS_E2E_TOKEN` | 打开 Agent API 认证读写 + 限流套件 |
| `ATLAS_E2E_ADMIN_EMAIL` / `ATLAS_E2E_ADMIN_PASSWORD` | 打开登录态套件（收藏导出、导入往返、搜索）**与管理后台套件** |
| `ATLAS_E2E_MAIL_DIR` | 指向 `tests/e2e/receiver.mjs` 的邮件落盘目录（服务端需配置 `ATLAS_MAIL_WEBHOOK`），打开密码重置全链路 |
| `ATLAS_E2E_NEW_PASSWORD` | 可选：重置链路中设置的新密码（默认生成一个唯一值） |
| `ATLAS_E2E_BASE` | 默认 `http://127.0.0.1:8080` |
| `ATLAS_E2E_EXECUTABLE_PATH` | 可选：指定 Playwright 使用的浏览器可执行文件（未设置时优先系统 Chrome，缺失则回退到 Playwright Chromium） |

### 套件列表

`tests/e2e/run.mjs` 中 `ROUTES` 为 12 条路由；`month calendar` 使用独立本地 Vite 夹具，其余套件（包括 `mobile search label`）直接访问 `ATLAS_E2E_BASE` 下的应用。下面按顶层调用顺序列举主要套件（非穷举，不写绝对总数）：

`routes render`（12 路由 × 2 视口）、`language default and toggle`、`seo head and Chinese/English SSR`（抓 SSR 原文，覆盖全部 sitemap loc 的 200/canonical/hreflang/JSON-LD/内链、专题可发现性、空专题与隐藏/过期详情、多轮/单场/已结束/时钟倒序 Event 语义、真实浏览器语言切换/客户端导航 head 去重/桌面与 390px 移动端）、`seo failure semantics`（在空闲端口启动使用不可达 DATABASE_URL 的隔离 node-server 子进程，验证分类/年度/集合/目录/年历/归档/来源/组队/详情返回 5xx + no-store + Retry-After + 本地化安全错误页且不泄漏内部信息，sitemap 返回 503，无效参数仍 404）、`ics feed`、`ended contests hidden publicly`、`mail status`、`agent api`、`rate limiting`、`community comments & teams`、`signed in`（含 `search`）、`contest search typing`（公开目录多词搜索停顿保留分隔空格）、`password reset`、`admin console`、`auth security`、`ui copy audit`、`contest submissions`、`announcement feeds`、`trust signals + corrections`、`information sources`、`reminders`、`package A`、`star invite`、`package B`、`package C`、`month calendar`（本地 Vite 夹具渲染真实月历组件，覆盖桌面/移动视口、中英文 aria 标签与点击展开当日议程）、`mobile search label`（移动端菜单搜索输入的可访问名称与键盘焦点回归）、`agent personal api` 等。

管理后台套件覆盖：页面不出现明文引导密码、收藏卡片指向收藏页、公告**可编辑**（且英文正文可见可校对）、列表总数是真实值、审计日志按 `action` 前缀筛选并导出 CSV（带 BOM）、批量操作拒绝空改动、赛段编辑器拒绝假日期并**点名行号**、热度排序预览、备份 JSON 不含账号与会话数据。

`auth security` 套件覆盖登录/注册页文案、弱密码与确认密码内联校验、失败登录锁定提示、账号页会话列表与逐设备撤销、管理端锁定账号徽标与一键解锁。`community comments & teams` 套件覆盖 `/teams` 与详情页评论区 SSR、评论与一级回复、组队发帖/申请/联系方式解锁、举报及管理端审核（处理举报、隐藏/置顶评论、隐藏组队帖）。

它会**改动数据**（建一条公告再删掉、隐藏两场赛事再取消隐藏、创建并清理测试评论/组队帖等）。撤销步骤在同一条用例里，下一次跑从种子状态开始。

以下套件对应的是「读者自主权」与**静默失效**型缺陷——功能看起来在、实际什么都不发生：

- `announcement feeds`：`/feed.xml` 与 `/atom.xml` 结构闭合、RSS 用 RFC 822 而 Atom 用 ISO 8601、条目链接是绝对地址、首页有 `<link rel="alternate">` 指向它（**没有任何页面链接的 feed 等于不存在**）
- `trust signals + corrections`：详情页必须给出四种判定之一；**`fresh` 必须同时显示「未人工核对」**（刚写入不等于核对过，这是整个功能的意义）；匿名可提交纠错
- `ended contests hidden publicly`：已结束赛事不得出现在首页、列表、年历、sitemap 与 `.ics` 中，详情路由返回 404/410 且不泄漏赛事内容；管理后台与 Agent API 仍可读，供维护
- `information sources`：**逐场扫公开赛事目录中的每一场**，每场都必须有已登记的源头；未核对的源头**不得显示任何日期**（这条最容易被「顺手用更新时间补上」破坏）；标记已核对后再存一次表单，日期必须原样保留——**保存标签不是核对过**
- `reminders`：面板允许为空（没到期就不显示），但**不允许出现负数倒计时或乱序**
- `agent personal api`：未绑定用户的令牌访问收藏/备忘必须 **403 且错误码是 `token_not_user_scoped`**，不能悄悄落到某个默认身份；`?scope=all` 的公开提醒不需要绑定用户

### 四条必须知道的约束

1. **不能用内置浏览器跑这个项目。** 它加载不了 Vite 模块图，首个 hydration 入口脚本永远 pending，React 不挂载，页面停在 SSR 骨架屏——**0 个网络请求、0 条 console 错误**，看起来和真 bug 一模一样。E2E 用 Playwright 优先驱动**系统 Chrome**（`channel: "chrome"`），未安装时回退到 Playwright Chromium；也可用 `ATLAS_E2E_EXECUTABLE_PATH` 指定浏览器二进制。
2. **200 不等于渲染出来了。** 每条路由都查：真实文本长度、h1、未卡住的骨架屏、横向溢出（1440×900 和 390×844 两个视口）、console 无错误。
3. **等状态，不要等时间。** `settle()` 只等骨架屏消失；后台那些分页列表**没有骨架屏**，它们先渲染空壳、等 server fn 回来再填。所以读「共 N 条」之前必须 `waitForTotal()`，否则拿到的是 `共 0 条`，后面每条断言都变成「和 0 比较」，会因为错误的原因通过。
4. **跑 E2E 期间不要改任何源文件。** 改一下 Vite 就推一次 `page reload`，被测页面从 SSR 重新开始，所有「骨架屏消失了吗」这类断言读到的都是**水合前**的树——于是一个完全正常的页面报成「20 个骨架屏卡住 20 秒」。本项目已经被这个骗过一次：那次失败指向了应用的水合、auth、catalog，全都不是。runner 现在会统计 `goto` 之后到达的主文档导航，文档被换掉就重测一次并在日志里明写；**没有 reload 却始终不 settle 的，仍然判失败**。

## 加测试时的约定

- 纯函数放 `src/lib`，测试用 `*.test.ts` + 相对路径导入 + `.ts` 后缀
- 断言**行为**不实现细节；`Record<string, string>` 这类容器是 TypeScript 的盲区，键平局要显式测
- 遇到「我的假设错了」和「产品有 bug」要分开：先读数据和领域语义，再决定改代码还是改断言。CCPC 报名窗口跨季重叠、c4 打包多场比赛——这些是**有意的建模**，写成「不许重叠」就会把正确行为标成缺陷
- **「不该发生」的断言，离触发条件差 0 等于没写。** 「编辑后旧文本消失」如果新值是旧值的**超串**（在后面追加「已修订」），这条断言永远为真；否定型用例要让新值与旧值**互不包含**
- **动态 SQL 片段在裸 Node 下测不到。** `src/lib/db.ts` 的 `Sql` 是最小封装，只做字符串拼接 + `$N` 绑定，**不支持** postgres.js 的嵌套片段。所以动态筛选必须走 `src/lib/admin/sql-where.ts` 编成 text+params，占位符重编号才有单测可写
- **`*.server` 模块不能在 `*.functions.ts` 里静态导入。** 这些函数被客户端组件调用，顶层 `import ... from "@/x.server"` 会把它拖进浏览器依赖图，构建期的 import-protection 直接失败。所有 server-only 依赖都写在 handler 里的 `await import(...)`
- **同理，被客户端组件引用的模块，其运行时导出必须全是 server fn。** 从 `console.functions.ts` 导出一个普通 helper `assertAdmin` 就会让构建失败——因为该模块顶层 import 了 `bootstrap-admin.server`。需要复用就复制那五行，不要为了「不重复」去开导出
- **根组件必须有 `QueryClientProvider`。** 它以前不存在，因为没人用 react-query；提醒面板和账号页是首批使用者，缺了它首页和详情页会直接进错误边界（`No QueryClient set`）。这正是 E2E 抓到的第一个回归
- **公共 helper 的连接词是它自己的责任。** `whereClause` 过去用空格拼 part，约定调用方自己写 `and`——而三处调用方都没写，于是 `where a = $1 b = $2`。它能活下来是因为**所有夹具都只传一个 part**，而且四条断言把错误输出逐字钉死了。**把缺陷写进期望值的测试比没有测试更糟：它读起来像保证。** 加多 part 的用例时，要问的是「新旧实现在哪一类输入上分岔」，不是「再补一条断言」
- **`// eslint-disable-next-line` 必须在目标的正上方一行。** 上面压着注释就是盖住了注释，于是被禁的规则照常报错——本项目里 `no-control-regex` 正好在「专门用来发现控制字符」的那条正则上炸了
- **注意混合行尾。** 同一个文件里混着 CRLF 和 LF 时，锚定 CRLF 的补丁会反复 MISS，而 `git diff` 只会警告一句 LF will be replaced by CRLF，肉眼完全看不出来。改完关键文件扫一遍：`crlf>0 && lf>0` 就是污染
- **「已知地址 vs 未知地址」这种对照断言，没配凭据时是恒真的。** `password reset` 那条枚举检查在没有 `ATLAS_E2E_ADMIN_EMAIL` 时，两个提交用的都是不存在的地址，于是两边当然一样——它从来没比较过一个真账号。配了凭据后它才第一次真的跑，然后立刻因为 Better Auth 的限流失败（第一个提交成功、第二个还在飞行中）。**已经存在的测试也可能一直是空转的**；判断标准不是「它绿不绿」，而是「它现在测的还是它声称在测的东西吗」
- **迁移里回填依赖的数据，可能还不存在。** 迁移在 `getSql()` 里执行，而目录是在那之后才播种的，所以 0008 在全新库上看到的是空 `contests`：插了 0 行、被记进 `_migrations`、永不重跑，**没有任何报错**。回填因此也做成运行时的幂等步骤（`ensureContestSources`，挂在赛事写入路径上）。凡是「从已有数据推导新表」的迁移，先确认那份数据在迁移时点已经在了
- **同一个阈值在 SQL 和 JS 里各写一遍，就一定会有一遍写反。** 过期天数在 `sourceState` 里是 `today - checked`，在 SQL 里第一次写成了 `checked - today`——负数永远小于 180，于是**没有任何一条源头会被判为过期，过滤器恒返回空，而 JS 那边照常判过期**。两边都绿，页面上只是少了一行提示。现在这个表达式收敛到 `sourceAgeDaysSql()`，并有一条断言专门钉住操作数的顺序。**同义重复的判据要收敛成一份，并且用测试钉住它俩的方向一致**
