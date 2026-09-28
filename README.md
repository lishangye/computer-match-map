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

登录页在 `/login`：邮箱注册、邮箱登录，以及 Google / X。收藏和私人备忘按账号存在数据库里，别人看不到。

第一个打开站点的账号会成为管理员，后台在 `/admin`：看用户、升降权限、发首页公告、看收藏次数。赛程正文仍改 `src/data/contests.ts`，不在后台改。

至少保留一个管理员。

## 说明

赛程会变。站点展示的是近年公开档期，报名和开赛以官网通知为准。
