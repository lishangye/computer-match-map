# 赛图 Contest Atlas

计算机竞赛聚合站。一场比赛一份中英数据，页面只是把它摊开：介绍、赛程、筛选、年历。

## 启动

依赖已在环境里。项目根目录：

```bash
npm run dev
```

浏览器打开本地开发地址即可。生产构建：

```bash
npm run build
```

## 页面

- `/` 首页：本月数量、报名 / 即将开始 / 进行中、月份筛选
- `/contest` 列表：类型、对象、个人或组队、线上或线下、状态、月份、排序、搜索
- `/contest/:slug` 详情：赛制、考察内容、奖项、时间线、站点、相关比赛、`.ics`
- `/calendar` 年历
- `/about` 来源和免责声明

右上角切换中文 / English。选择写入 `localStorage`（键 `atlas-lang`），地址栏带 `?lang=zh` 或 `?lang=en`。

## 新增一场比赛

编辑 [src/data/contests.ts](src/data/contests.ts)，复制一条 `Contest`：

- `id`、`slug` 用英文短横线，且全表唯一
- `name_*`、`short_*`、`summary_*`、`rules_*`、`focus_*`、`awards_*`、`weight_*`、`organizer_*` 中英都写，不要只翻一半
- `category`：`oi` | `algorithm` | `ctf` | `systems` | `dev` | `online`
- `audience`：`middle` | `college` | `open`
- `format.team`：`individual` | `team` | `both`
- `format.venue`：`online` | `onsite` | `hybrid`
- `season` 用 ISO 日期 `YYYY-MM-DD`。只能精确到月份时，用当月 1 日到月末，并在 `note_*` 写明「以官网为准」
- 每周都有、没有决赛日的，设 `periodic: true`，`season` 留空
- `official_url` 用主办方地址
- `tags` 放中英别名，搜索会扫到

状态不用手填。`src/lib/contest.ts` 里的 `statusOf` 按今天和 `season` 计算：报名窗口内是正在报名，比赛窗口内是进行中，还有未来节点是即将开始，全过去了是本季已结束，`periodic` 固定为周期性。

## 改界面文案

固定句子在 [src/i18n/dictionary.ts](src/i18n/dictionary.ts)。中英两份的键必须对齐。比赛正文不要写进字典，写在数据里。

## 账号

登录页在 `/login`：邮箱/用户名注册与登录，以及 Google / X。收藏和私人备忘按账号存在数据库里，别人看不到。

### 临时引导管理员（务必改密）

- 用户名/邮箱：`admin`
- 密码：`admin`

这是**种子账号**，不是「第一个注册的人」。普通注册只会得到 `user` 角色。生产环境请立刻改密或轮换。

### 管理后台（与前台分离）

完整管理面在 **`/admin-console`**（旧 `/admin` 会跳转过来），独立布局，不套前台导航：

- 总览：用户 / 会话 / 公告 / 收藏 / 审计计数
- 用户：角色升降、吊销会话（不能降权引导管理员，不能移除最后一位管理员）
- 会话：活跃 Better Auth 会话（IP / UA）与单条结束
- 公告：中英双语发布与删除
- 赛事：前台隐藏、运营备注、收藏热度（正文仍在 `src/data/contests.ts`）
- 日志：`audit_logs` 结构化审计（登录建会话、注册、角色、公告、赛事覆盖）

### 安全相关

- 生产缺少 `BETTER_AUTH_SECRET` / `GROK_AUTH_*` 时 fail-closed（不用 preview 密钥兜底）
- 注册/登录有 rate limit；`callbackURL` / `redirectTo` 只允许同源相对路径
- 赛事「今天」按 Asia/Shanghai 日历日计算

## 说明

赛程会变。站点展示的是近年公开档期，报名和开赛以官网通知为准。
