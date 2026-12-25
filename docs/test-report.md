# 测试报告

日期：2026-10-01（三轮同日） · 范围：赛图 Contest Atlas 全系统

## 结论

| 层 | 数量 | 结果 |
| --- | --- | --- |
| 单元 / 数据 / i18n | **389** | 全过（上一轮 271） |
| E2E（**14** 个套件） | **287** | 全过 0 失败；4 处 skip 全部是「凭据/邮件服务未配置」的设计内跳过 |
| `tsc --noEmit` | — | 干净 |
| `eslint .` | — | **0 error**，3 条既有 warning |
| `npm run build` | — | 通过 |

三轮下来一共**发现并修复 10 个真问题**：第一轮 4 个（高危 canonical 注入、公开页泄露管理员密码、收藏导入不落库、批量操作永远失败），第二轮 3 个（赛段移动被重复报告、缺 `QueryClientProvider` 导致首页与详情页进错误边界、`assertAdmin` 导出破坏构建），第三轮 3 个——其中**一个是潜伏在公共 helper 里、只差一个筛选组合就会 500 的 SQL 拼接缺陷**，且有四条单测把错误输出原样钉死。

另有若干属于「我的假设错了」或「测试基建自己的问题」而非产品缺陷。逐条列在下面，因为「差点被当成 bug 上报」和「真的是 bug」同样值得记录。

---

## 一之三、第三轮：账号自主权、信任信号、通知与订阅

这一轮先做了一次**功能层面**的欠缺盘点，逐条实现并测掉。

| 编号 | 欠缺 | 处置 |
| --- | --- | --- |
| P0-1 | 忘记密码是死路 | 走 Better Auth 自带端点；`minPasswordLength` 提到 8，密码改为 `BOOTSTRAP_ADMIN_PASSWORD` 可覆盖 |
| P0-2 | 账号零自主权 | `/account` 重写为自助设置页：改邮箱、改密码、导出全部数据、注销（需输入固定短语确认） |
| P1-1 | 通知机制完全缺失 | 提醒偏好 + 站内提醒面板 + 邮件摘要（`buildReminderDigestMail`）。摘要**按需触发**而非定时：部署目标是 serverless 且无 cron 配置，一个安静不运行的定时任务比让用户手动触发更糟 |
| P1-3 | 错日期无处可说，也没有「人工核对」信号 | 详情页纠错表单 + 后台队列；`contests.verified_at` 独立于 `updated_at`，详情页据此显示信任信号 |
| P2-1 | 赛事审计不记 diff | 每次写入记录字段级 before/after（`contest-diff.ts`），`season` / `extra_links` 按 key 无序比较 |
| P2-2 | 公告无生命周期，也没有订阅源 | `active` / `pinned` / `severity` / `expires_at` + `/feed.xml`（RSS）与 `/atom.xml`（Atom），`<head>` 里带 autodiscovery |
| P2-3 | Agent API 覆盖面窄 | 收藏、备忘、公告、提醒、反馈五个端点；个人资源要求**令牌绑定用户**，未绑定返回 403 且绝不回落到默认身份 |

### 三个真问题（都是这一轮 E2E 逮到的）

**1. `whereClause` 少一个 `and`，三处筛选离 500 只差一个组合。**

`whereClause` 用**空格**拼接各 part，约定是调用方自己写连接词——但三处调用方都没写。
后果是 `where active (expires_at is null or expires_at > now())`，Postgres 直接报
`No function matches the given name and argument types`。这个组合由新增的 `listNotices` 触发，
表现为 `/feed.xml` 与 `/atom.xml` 双双 500。

危险的地方不在这一处，而在**它一直是这样，却一直是绿的**：所有单测夹具都只传一个 part，
而四条断言把错误输出**逐字钉死**了（`" a = $1 b = $2 c = $3"`）。钉死缺陷的测试比没有测试更糟，
因为它读起来像保证。审计日志筛选（action + actor + target 同时给）和反馈队列筛选有同样的雷——
三处都是「再点一个筛选框就 500」。

修在 helper 一处，三处同时生效；四条断言改成正确形状，并新增一条**唯一主题就是连接词**的测试。

**2. `active` 少了 `= true`。** 裸列名后面跟括号，Postgres 读成调用一个叫 `active` 的函数。
和上一条同一个 `listNotices` 调用点，同一轮抓到。

**3. 我把引导管理员的默认密码又印回屏幕上了。**

这一轮给后台加了页脚，文案里写了「引导账号默认可用 admin / admin」。上一轮刚因为同一个泄露加过
断言 `[admin] no plaintext bootstrap password on screen`，这一轮它立刻又红了。页脚改成只说
「部署前请设置 `BOOTSTRAP_ADMIN_PASSWORD`（≥8 位）」——**说要求，不给凭据**。

### 一条假阳性，和它暴露的测试基建问题

`/contest` 桌面端报「20 个骨架屏卡住 20 秒」。20 = 18 张卡片的收藏按钮 + 外壳的 2 个，
也就是客户端**根本没 hydrate**，页面停在 SSR 骨架上。

真因不是应用：**我在 E2E 跑着的时候改了 `__root.tsx` 和 `src/lib/seo.ts`**，Vite 连推 4 次
`page reload`（dev-server.log 里 22:11:28 / 33 / 46 / 51），被测页面被重启，20 秒预算被 reload 吃光。
不改任何文件重跑一次：0 骨架。

但这条失败**指向了错误的对象**。「20 stuck skeletons」会让下一个人去查应用的水合、查 auth、
查 catalog——而应用完全正常。所以改了 runner：`measureRoute` 统计 `goto` 之后到达的主文档导航，
文档被换掉就重测一次并在日志里**明写**「dev server reloaded the page during the first
measurement」；没有 reload 却始终不 settle 的，仍然判失败。

### 同一轮里测试基建自己的两个问题

- `// eslint-disable-next-line no-control-regex` 上面还压着两行注释，于是它盖住了注释而不是正则，
  `no-control-regex` 在那条**专门用来发现控制字符**的正则上报错。directive 必须在目标的正上方一行。
- `run.mjs` 里有 4 行是 LF、其余是 CRLF。混合行尾让所有锚定 CRLF 的补丁反复 MISS——
  这正是前几轮反复 MISS 的原因，肉眼完全看不出来。已统一为 CRLF，并留了扫描脚本的教训。

---

## 一之二、第二轮：后台管理审计与补齐

第一轮把前台与安全补完后，这一轮先**审计后台**（哪些数据管不了、哪些内容缺失），再把审计出的每一项都实现掉并测掉。

### 审计结论 → 实现

| 审计发现 | 处置 |
| --- | --- |
| `agent_webhook_deliveries` 有表、有写入、有查询函数，**没有任何页面**（本项目自己上一轮造的缺口），而表单标签还写着「预留」 | 加「Webhook 投递记录」面板（分页、按 token 过滤、成功/失败/HTTP 状态/耗时/错误），并把文案改成它实际的行为 |
| `favorites` 只有每场赛事的聚合计数，**没有收藏记录**，仪表盘卡片却跳去赛事页 | 新建 `/admin-console/favorites`，按用户聚合（姓名、邮箱、场次、slug、最近时间），修正卡片跳转 |
| `contest_notes` 无后台视图 | **有意不暴露**：那是用户写给自己的私人内容。在收藏页明写这一条，避免下一个人当成漏做 |
| 公告只有增删，**无编辑**；英文正文查出来了但从不显示 | 加 `consoleUpdateNotice`（保留原作者与 `created_at`，新增 `notices.updated_at`，审计记 before/after），中英正文并排显示 |
| 审计日志只读、只有 action 精确匹配、`user_agent` 存了不显示、上限 200 且无分页无总数 | 改为真分页 + 真实总数 + 五个筛选（action **前缀**、actor、target_type、target_id、日期区间）；渲染 UA；导出覆盖**整个筛选集**（页大小是阅读辅助，不是回溯上限） |
| 四处列表上限口径不一（200/200/100/**用户表完全无上限**）且都无截断提示 | 统一走 `clampPage` + `Paged<T>{rows,total,limit,offset}`，页面固定渲染「第 21–40 条 / 共 137 条」和「还有 N 条未显示」 |
| `season` / `extra_links` 是裸 JSON textarea | 换成逐行结构化编辑器，错误点名**行号与字段**；外链只收 http/https（`javascript:` = 存储型 XSS） |
| `popularity` 手工填，却决定全站默认排序，且和旁边真实的收藏数并排显示得像有联动 | 加「热度排序预览」，与前台 `hot` 排序同规则，并明写「不是由收藏数算出来的」 |
| 赛事无批量操作、无备份 | 加多选批量（hidden / featured / popularity，空改动被拒，坏 slug 整批失败）+ `/admin-console/backup` 一键导出 |
| 死代码 `consoleListContests`；`contest_overrides` 是事实上的死表 | 删除前者；迁移 `0006` 删后者，`ensureSeeded` 不再读它 |
| 后台页脚与总览**常驻打印明文密码 `admin / admin`** | 移除 |

### 又发现两个真问题（不在原审计清单里）

**2. 公开页面在打印管理员密码**（与第 1 条同源，但更严重）

修掉后台页脚之后顺手全仓搜 `admin / admin`，发现 `i18n/dictionary.ts` 里的 `passwordHint` 与 `firstAdmin` 也带着明文凭据，而它们渲染在 **`/login` 和 `/forgot-password`——公开页面**，以及 `login.tsx` 的「邮箱格式不对」错误提示里。任何访问站点的人都能读到管理员登录凭据。已改为只说规则、不说凭据，并加 E2E 断言（含匿名 context 访问这两个页面）。

**3. 导入的收藏从不落库**（数据丢失，E2E 断言方式直接漏掉）

`addSaved` 通过在 `setSlugs` 的 updater 里置一个 flag 来决定「要不要写服务器」：

```ts
let changed = false;
setSlugs((current) => { if (current.includes(slug)) return current; changed = true; … });
if (!changed) return;          // 永远为 true —— updater 还没跑
void toggleFavorite({ data: slug })
```

**React 不保证 updater 在 `setState` 调用中同步执行**（它在随后的 render 阶段被调用）。所以 `changed` 读到 `false`，服务器写入从不发生：导入一份收藏文件，界面立刻显示「已导入」并列出全部赛事，**数据库一行没写**，刷新即空。

E2E 之前为什么没抓到：`import restores the list` 断言的是**成功提示文案**（`已导入`），不是结果。界面靠本地 state 更新，toast 照发，两条都成立。

修复：新增幂等的 `addFavorite`（`on conflict do nothing`）——`toggleFavorite` 本来就是错的原语，批量导入用它会把已收藏的**翻回未收藏**，而且「库里有、本地 state 没有」的 slug 会被删而不是加。`addSaved` 现在无条件发写，由服务器决定。同时把 E2E 断言改成「**重新加载之后**数量仍等于文件里的数量」，只有服务器状态能满足它。

### 4. 批量操作永远失败（形状被校验了两次）

后台页面先用 `planBulk()` 校验请求，然后把**校验结果**当 payload 发给 server fn；而那个 server fn 的 validator 又是 `planBulk()`。输出把改动嵌在 `change` 里，于是第二次调用在顶层看不到 `hidden` / `featured` / `popularity`，每一次批量都返回「没有勾选任何要修改的属性」——**而操作者明明已经选了「全部隐藏」**。

定位花了点功夫，因为第一直觉（onChange 没触发）也是错的：探针打出了 React state 是 `{"hidden":true,…}`，DOM 也是 `true`，只有错误是「没勾选」。也就是说**用户操作是对的，是接口形状错了**。

修法：客户端发**原始请求**，由 server 端 `planBulk` 作为唯一权威校验；客户端那次只为即时提示。并补了一条单测钉住这个不对称——`planBulk(planBulk(x))` 必须抛错，这样「把结果再喂回去」这种错误会立刻炸出来，而不是悄悄改坏。

> 教训：**同一段校验逻辑挂在客户端和 server 两边时，两边必须传同一种形状。** 一边传请求、一边传校验结果，是那种「两边单测都过、功能就是不通」的组合。

---

> 这条是本项目第 8 次「全绿但没测到」，前 7 次是判据形状在现场不存在；这一次是**断言了「做了什么」而不是「产生了什么」**。同源教训追加一条：跨组件的乐观更新，E2E 必须在**重新加载后**断言，否则本地 state 会替服务器作证。

---

## 一、真问题（已修）

### 1. canonical 注入 / SEO 跨站背书 —— 高危，可远程触发

**现象**：`/contest/..%2F..%2F%2Fevil.example` 返回的 HTML 里，

```html
<link rel="canonical" href="http://127.0.0.1:8080//evil.example"/>
<link rel="alternate" hrefLang="zh-CN"     href="http://127.0.0.1:8080//evil.example"/>
<link rel="alternate" hrefLang="en"        href="http://127.0.0.1:8080//evil.example?lang=en"/>
<link rel="alternate" hrefLang="x-default" href="http://127.0.0.1:8080//evil.example"/>
```

`//evil.example` 是协议相对 URL，爬虫会解析成 `http://evil.example`。任何人访问一个构造出来的 URL，就能让本站向搜索引擎声明「这个页面的正式地址在 evil.example」，且 hreflang 三件套一起被带走。

**根因**：`site.ts` 的 `withOrigin` 用了 `new URL(path, base)`。`URL` 的第一个参数按 **URL** 解析而不是按路径解析，三种输入会逃出 origin：

1. 开头的 `//host` → 协议相对
2. 完整的 `https://host` → 直接胜出
3. **路径中段的 `//` 在 `..` 归一化后被挪到开头**，又变成 authority ——这条最隐蔽

第 3 条正是实际触发路径：详情页的 `path` 是 `` `/contest/${params.slug}` ``，而 `params.slug` 来自路由参数。

**修复**：先把输入规约成纯路径（剥 scheme、合并连续斜杠），再**从 `base.origin` 重新拼字符串**而不是信任解析结果。重新拼接才是真正锁死主机的那一步。

**回归**：`src/lib/site.test.ts` 6 种构造输入 + E2E 3 个 URL 注入用例。

**为什么之前没发现**：SEO 那轮只验证了「正常 URL 的 canonical 是否正确」，没有任何一条断言说「canonical 必须在本站 origin 上」。测试写的是**确认做了什么**，不是**守住不能做什么**。

---

## 二、我的假设错了（改了测试，没改代码）

记录下来是因为它们各自都差点被当成产品缺陷上报。

### 2. CCPC 报名窗口与分站赛程重叠

初版断言「同一赛事的赛段不许重叠」。实际 CCPC 的报名窗口是 `2026-08-20 ~ 2026-10-31`，分站是 `2026-10-17 ~ 2026-12-20`，确实重叠——而且**这是有意的**，条目自己的备注写着「网络赛与分站报名窗口按站公布，这里是赛季跨度，不是单一截止日」。

### 3. c4 把四场比赛打包成一个条目

`c4` 里有天梯赛、大数据挑战赛、网络技术挑战赛、人工智能创意赛，窗口互相交叉，备注也写明是「赛季跨度」「惯例在春季」。同样是建模选择。

**修正后的断言**：重叠不是缺陷，但**重叠时必须有备注解释**（月历里同一天出现两个格子时，用户至少知道为什么）；跨度超过 60 天的窗口同样必须有备注。另外加了一条反向断言确认这个场景仍然存在，避免断言空转。

### 4. 三所赛事官网只提供 http

`cccc`（jsjds.blcu.edu.cn）、`c4`（c4best.cn）、`ciscn`（ciscn.cn）从没有过 TLS。强制 https 等于要么删掉三场真实比赛，要么编一个域名。改为「绝对 URL + http/https」，并把这三个 slug 固定成已知集合——以后新增 http 站点会显式失败，逼人做决定。

### 5. `/login` 移动端「0 字符 + 3 骨架屏」—— 脚手架假阳性

E2E 首轮报 `/login` 在 390×844 下完全没渲染。定点复测：**桌面和移动、两次尝试、500ms 内都正常渲染**（127 字符、0 骨架、0 真实错误）。

根因是**我自己的测试**：E2E 启动前刚改过 `types.ts` 和新增 `enums.ts`，Vite 的模块图是冷的，首批页面加载和冷启动转换赛跑，固定 `waitForTimeout(2000)` 不够。骨架屏还没撤掉就被判成「卡死」。

改成 `waitForFunction(() => animate-pulse 数量 === 0)`——**等状态，不等时间**。这和之前「内置浏览器加载不了 Vite 模块图」是同一类陷阱：时间假设产生的假阳性。

### 6. `北京 大学生` 搜不出结果不是 bug

「北京」在整个赛事库里出现 **0 次**，所以 AND 查询返回 0 完全正确；而「大学生」单独查有 7 条。换成真实共现的词对 `全国 大学生`（2 条命中）做正向断言，并把「北京 大学生 → 0」单独作为 AND 语义的证据保留。

### 7. 限流在第 45 个请求就触发，不是 61

限流是**按 IP 的固定窗口**，而同一轮 E2E 里 agent 套件先发了 **16 个**未认证请求（无 token / 错 token / Basic scheme 各 1，加上认证后的 13 个读写），计数是共享的。45 + 16 = 61。

限流器行为完全正确，是我的测试假设了「窗口是干净的」。改成断言**响应的形状**而不是精确下标：401 有出现、429 不晚于配置上限、429 之后保持 429、429 带 `Retry-After`。

顺带说明：这个「按 IP 共享固定窗口」是设计选择——任何未认证探测都会计入同一配额，这是有意的，否则暴力破解可以靠换 IP 绕过。

### 8. 「收藏能清空」失败——保存循环点遍了全部 18 张卡

```js
for (let i = 0; i < total; i += 1) {
  if (await saves.nth(i).getAttribute("aria-pressed") === "true") break;  // 只在「本来就已收藏」时触发
  await saves.nth(i).click();
}
```

`break` 只在遇到**本来就已收藏**的卡片时触发，而开头没有，所以循环点遍了全部 18 张。清空循环上限 12 次 → 剩 6 个没清掉 → 自己的断言失败。

**测试在自己制造它要断言的那个状态**。改成：保存上限 3 张；清空循环按「实际有几张已收藏」收敛，不设猜测上限。

### 9. 「服务端没记录邮件」——是文件锁，不是回调没跑

dev server 用 `Start-Process -RedirectStandardOutput` 启动时独占日志文件，Node 的 `fs.readFile` 读不到，于是「服务端没记录」这条断言永远失败。改用**本地接收端**验证完整链路：把 `ATLAS_MAIL_WEBHOOK` 指向 `127.0.0.1:9911`，从收到的邮件里读出真实链接，把重置流程跑完（申请 → 打开链接 → 改密码 → 用新密码登录）。

同时发现并修掉：把新密码设成旧密码会让「用新密码登录」这条断言变成空验证。测试必须用一个**真实不同的**密码，否则它证明不了任何东西。

### 10. 「429 没带 Retry-After」—— 产品是对的，我的断言依赖瞬时状态

那条断言**额外发一次请求**去检查响应头，依赖「洪水结束的瞬间窗口仍关闭」；一旦不成立就失败，而且我给它的 detail 是空字符串，失败时什么信息都没有。

定点手测确认 429 实际带齐了：

```
Retry-After: 31   X-RateLimit-Limit: 60   X-RateLimit-Remaining: 0
Vary: Origin      Access-Control-Allow-Origin: null
{"ok":false,"error":{"code":"rate_limited","message":"Too many requests. Retry in 31s."}}
```

改成**在洪水过程中就把第一个 429 的响应头抓下来**，去掉时序依赖，并且断言从 1 条扩到 5 条（Retry-After 有效、limit 正确、错误信封正确、Vary 存在、无 CORS 泄露）。

附带一条通用教训：**失败时 detail 为空的断言，等于没有断言**——它只能告诉你「挂了」，不能告诉你「为什么」。

---

## 三、顺带修掉的（建测试时暴露的）

- **`npm run build` 之前是坏的**（上轮 SEO 改造引入）。`site.ts` 静态 import 了 server-only 模块，dev 正常但生产构建被 TanStack 的 import-protection 拒掉。改成 origin 经 `createServerFn` 传进 loader。
- **枚举类型无法在运行时断言**。`Category` 等是纯联合类型，擦除后不存在，测试只能自己抄一份——抄的那份会漂移且漂移无声。新增 `src/data/enums.ts` 作为运行时单一真相源，`types.ts` 的联合类型从它派生。
- **文案与实现不一致**：「开发环境下链接会打印在服务器日志里」，但代码刻意 redact 了 token。改为显式 opt-in（`ATLAS_MAIL_LOG_TOKEN=1`），文案同步说实话。
- **页面无条件宣称「没配置发信服务」**——在真的配了 provider 的部署上会变成假话。新增 `/api/mail-status`，页面按真实状态选文案。

---

## 四、没有发现问题的部分

写下来是为了说明覆盖到过，不是「应该没问题」。

- **postMessage 来源校验**（`preview-embedder-origin`，14 条，模块已在 2026-12-25 P0 模板清理中随 Grok App Builder 预览脚手架一并删除）：相似域名（`evilgrok.com`、`grok.com.evil.example`）全部拒绝；`.preview.` 配对规则不能被畸形 host 滥用；`parentIsSelf` 时任何 referrer 都无法伪造父窗口。沙箱 guest 接受任意父域是**有意的例外**，已单独立测试记录，让它是一个能被人看到的决定而不是意外。
- **webhook SSRF 防护**（14 条）：云元数据地址 169.254.169.254、私有段、URL 内嵌凭证全部拒绝；RFC1918 边界没写错（172.15 / 172.32 不误伤）。
- **Agent API 限流**：无 5xx；401 有正常服务；429 不晚于配置上限且之后保持；429 带齐 `Retry-After` / `X-RateLimit-*` / `Vary`，且不泄露 CORS 授权。
- **CORS 收紧**：未列入白名单的 origin 拿不到任何 `Access-Control-Allow-Origin`（普通请求、预检、429 三种场景都验证过），`Vary: Origin` 始终发送。
- **i18n 双语**：全部叶子路径一一对应，无空串，SEO 标题都带站名。
- **种子数据**：18 场全部通过完整性检查，分类/受众/赛段枚举合法，双语字段无空缺，日期真实有序。

---

## 五、E2E 套件覆盖的 14 个套件

| 套件 | 覆盖 |
| --- | --- |
| admin console | 9 个后台页面：明文口令不出现（含**匿名访问** /login 与 /forgot-password）、收藏/备份页可达、公告可编辑且英文正文可见、列表总数为真值、审计按前缀筛选并导出 CSV（带 BOM、表头正确）、批量拒绝空改动并可撤销、赛段编辑器拒绝假日期且**点名行号**、热度排序预览、备份 JSON 不含账号与会话 |
| routes | 9 路由 × 桌面/移动：状态码、真实文本、h1、卡住的骨架屏、横向溢出、console 干净 |
| seo head | 直读 SSR 原文：唯一 title、canonical 在本站且剥 query、三个 hreflang、JSON-LD 可解析且 `</` 已转义、**3 个 URL 注入用例**、sitemap 22 条、robots 屏蔽项 |
| ics feed | content-type、CRLF、`METHOD:PUBLISH`、`REFRESH-INTERVAL`、按 contest 过滤、中英差异、空选择返回合法空日历、**无超 75 字节未折行** |
| mail status | 端点形状、不泄露敏感字段 |
| agent api | CORS 三场景、401/403、非 bearer、认证后读写全流程、重复 slug 409、坏 body 400、坏 slug 400、删除后 404 |
| rate limiting | 5 条，见上 |
| signed in | 登录、收藏开关、ICS/JSON 导出、**清空→导入往返**、搜索 8 条断言 |
| password reset | 已知/未知邮箱响应逐字相同、配置状态与文案一致、注入 token 页面正常、**完整链路：申请→打开邮件链接→改密码→用新密码登录** |
| announcement feeds | RSS/Atom 的 content-type、标签配平、命名空间、`rel=self`、RSS 用 RFC 822 而 Atom 用 ISO 8601、条目链接为绝对地址、**首页在 `<head>` 里用 `type` + `href` 广告两个订阅源** |
| trust signals + corrections | 未核对 / 已核对 / 陈旧的判定与展示、纠错表单可提交并落库、后台队列能看到并处理 |
| reminders | 提醒偏好读写往返、lead_days 被夹在合法区间、偏好只影响站内展示 |
| agent personal api | 收藏 / 备忘 / 公告 / 提醒 / 反馈端点的读写（未配 `ATLAS_E2E_TOKEN` 时按设计 skip） |

---

## 六、覆盖缺口（已知未测）

诚实列出，避免把「没测」说成「没问题」。

| 缺口 | 原因 |
| --- | --- |
| `multiplayer/p2p.ts`（21KB WebRTC 信令，已在 2026-12-25 P0 模板清理中删除） | 属于 Grok App Builder 游戏模板遗留，与 Contest Atlas 无关；删除前因依赖 `RTCPeerConnection` 无法用裸 Node 测试 |
| 通知栏 `notices` 的增删改 | 同上，属控制台 |
| `webcal://` 的 https 分支 | 本地是 http，无法触发 |
| 邮件真实投递 | 无 SMTP/provider。应用侧逻辑已用本地接收端验证，投递本身未验证 |
| **生产构建产物的浏览器渲染** | 见下方「生产构建为什么在本机起不来」（本轮实测，已修正此前不准确的归因） |
| 限流的跨实例一致性 | DB 计数按设计跨实例有效，但只在一台机器上验证过 |

### 生产构建为什么在本机起不来（本轮实测，修正此前的归因）

此前记的是「`npm run preview` 在 Windows 上崩溃，Nitro asset tracing 没跟到 wasm 资源」。前半句对、
归因错，而且中间还有一层被漏掉的。实测过程与结论：

1. **`npm run preview:restart` 在本机根本跑不起来**，但不是 Vite 的问题：`scripts/preview.mjs` 第 338 行
   硬性检查 `/proc/self`，用来枚举端口占用进程。这是 Linux 沙箱专用脚本。**要验产物必须直接 `npm run preview`**，
   绕开这个包装脚本。
2. **直接起 `vite preview` 是能服务的**：Nitro vercel preset 从 `.vercel/output` 提供服务，`GET /` 返回
   **200 / text/html / 23.6KB**，内容是真实的 SSR 首页（含 `<h1>` 与 feed 的 `rel=alternate`）。**产物本身没有坏。**
3. **第一个碰数据库的请求会打死进程。** 本机没有 `DATABASE_URL`，于是走 PGLite 回退；PGLite 的 WASM 资源
   没有进 Nitro 产物——`.vercel/output/functions/__server.func/_libs/` 里**只有 `electric-sql__pglite.mjs`，
   没有任何 `.wasm`**，而该 bundle 的 `loadFile` 在 Node 下直接 `fs.readFile`，第一次读 `pglite.data` 就是 ENOENT。
4. **失败形态比「报错页面」更糟**：`db.ts` 底部的 eager bootstrap 捕获后**再抛出**，
   而那个 promise 没有任何 `.catch`，于是变成 unhandled rejection，**Node 直接结束进程**——
   不是 fail-closed 提示，是一个死掉的服务。

**净结论：缺的是数据库，不是构建。** 部署目标上 `DATABASE_URL` 一定存在（走 Neon），PGLite 根本不会被加载，
所以这条推断对生产是有依据的——**但仍然是推断，本机无法端到端验证**。要把这一项真正关掉，
需要一个能连的 Postgres（设置 `DATABASE_URL` 后重启产物），本机没有。

第 4 点是独立于上面任何前提的行为问题：它把「配置错了」变成「服务没了」。
后续 `src/lib/db.ts` 已改为吞掉 bootstrap rejection、清除初始化槽位：进程保持存活，下一次
`getSql()` 在请求内重试并抛出可记录的 500，不再因 unhandled rejection 退出。
