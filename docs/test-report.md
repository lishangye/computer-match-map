# 测试报告

日期：2026-10-01 · 范围：赛图 Contest Atlas 全系统

## 结论

| 层 | 数量 | 结果 |
| --- | --- | --- |
| 单元 / 数据 / i18n | 210 | 全过 |
| E2E（8 个套件，全部启用） | 225 | 全过，0 跳过 || `tsc --noEmit` | — | 干净 |
| `eslint .` | — | 0 error，3 条既有 warning |

测试建设过程中**发现并修复 1 个安全漏洞**，另有 8 处属于「我的假设错了」或「脚手架自己的问题」而非产品缺陷。逐条列在下面，因为「差点被当成 bug 上报」和「真的是 bug」同样值得记录。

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

- **postMessage 来源校验**（`preview-embedder-origin`，14 条）：相似域名（`evilgrok.com`、`grok.com.evil.example`）全部拒绝；`.preview.` 配对规则不能被畸形 host 滥用；`parentIsSelf` 时任何 referrer 都无法伪造父窗口。沙箱 guest 接受任意父域是**有意的例外**，已单独立测试记录，让它是一个能被人看到的决定而不是意外。
- **webhook SSRF 防护**（14 条）：云元数据地址 169.254.169.254、私有段、URL 内嵌凭证全部拒绝；RFC1918 边界没写错（172.15 / 172.32 不误伤）。
- **Agent API 限流**：无 5xx；401 有正常服务；429 不晚于配置上限且之后保持；429 带齐 `Retry-After` / `X-RateLimit-*` / `Vary`，且不泄露 CORS 授权。
- **CORS 收紧**：未列入白名单的 origin 拿不到任何 `Access-Control-Allow-Origin`（普通请求、预检、429 三种场景都验证过），`Vary: Origin` 始终发送。
- **i18n 双语**：全部叶子路径一一对应，无空串，SEO 标题都带站名。
- **种子数据**：18 场全部通过完整性检查，分类/受众/赛段枚举合法，双语字段无空缺，日期真实有序。

---

## 五、E2E 套件覆盖的 8 个套件

| 套件 | 覆盖 |
| --- | --- |
| routes | 9 路由 × 桌面/移动：状态码、真实文本、h1、卡住的骨架屏、横向溢出、console 干净 |
| seo head | 直读 SSR 原文：唯一 title、canonical 在本站且剥 query、三个 hreflang、JSON-LD 可解析且 `</` 已转义、**3 个 URL 注入用例**、sitemap 22 条、robots 屏蔽项 |
| ics feed | content-type、CRLF、`METHOD:PUBLISH`、`REFRESH-INTERVAL`、按 contest 过滤、中英差异、空选择返回合法空日历、**无超 75 字节未折行** |
| mail status | 端点形状、不泄露敏感字段 |
| agent api | CORS 三场景、401/403、非 bearer、认证后读写全流程、重复 slug 409、坏 body 400、坏 slug 400、删除后 404 |
| rate limiting | 5 条，见上 |
| signed in | 登录、收藏开关、ICS/JSON 导出、**清空→导入往返**、搜索 8 条断言 |
| password reset | 已知/未知邮箱响应逐字相同、配置状态与文案一致、注入 token 页面正常、**完整链路：申请→打开邮件链接→改密码→用新密码登录** |

---

## 六、覆盖缺口（已知未测）

诚实列出，避免把「没测」说成「没问题」。

| 缺口 | 原因 |
| --- | --- |
| 管理员控制台（用户/会话/公告/审计日志） | 需要构造多种角色与数据状态，本轮没做 |
| `multiplayer/p2p.ts`（21KB WebRTC 信令） | 依赖 `RTCPeerConnection`，裸 Node 无法测；需要真实浏览器多端环境 |
| 通知栏 `notices` 的增删改 | 同上，属控制台 |
| 生产构建产物的浏览器渲染 | `npm run preview` 在 Windows 上崩溃（既有缺陷：构建产物缺 PGLite 的 wasm 资源，Nitro asset tracing 没跟到）。Vercel 上有 `DATABASE_URL` 走 Neon，不受影响 |
| `webcal://` 的 https 分支 | 本地是 http，无法触发 |
| 邮件真实投递 | 无 SMTP/provider。应用侧逻辑已用本地接收端验证，投递本身未验证 |
| 限流的跨实例一致性 | DB 计数按设计跨实例有效，但只在一台机器上验证过 |
