import type { Lang } from "@/data/types";

export type Dict = {
  brand: string;
  tagline: string;
  navHome: string;
  navContests: string;
  navCalendar: string;
  navAbout: string;
  searchPlaceholder: string;
  search: string;
  thisMonthCount: string;
  thisMonthHint: string;
  periodicHint: string;
  statusOpen: string;
  statusUpcoming: string;
  statusOngoing: string;
  statusEnded: string;
  statusPeriodic: string;
  viewAll: string;
  emptyBucket: string;
  featured: string;
  allMonths: string;
  filters: string;
  category: string;
  audience: string;
  team: string;
  venue: string;
  status: string;
  sort: string;
  month: string;
  year: string;
  all: string;
  catOi: string;
  catAlgorithm: string;
  catCtf: string;
  catSystems: string;
  catDev: string;
  catOnline: string;
  audMiddle: string;
  audCollege: string;
  audOpen: string;
  teamIndividual: string;
  teamTeam: string;
  venueOnline: string;
  venueOnsite: string;
  sortStart: string;
  sortDeadline: string;
  sortHot: string;
  sortRelevance: string;
  official: string;
  details: string;
  emptyTitle: string;
  emptyBody: string;
  reset: string;
  back: string;
  organizer: string;
  who: string;
  how: string;
  focus: string;
  awards: string;
  weight: string;
  timeline: string;
  sites: string;
  related: string;
  addCalendar: string;
  addAll: string;
  noIcs: string;
  disclaimer: string;
  aboutTitle: string;
  aboutLead: string;
  sourcesTitle: string;
  statusTitle: string;
  statusBody: string;
  notFound: string;
  notFoundBody: string;
  results: string;
  menu: string;
  close: string;
  standing: string;
  standingBody: string;
  noPhases: string;
  monthNodes: string;
  weekdays: string[];
  pickDay: string;
  dayAgenda: string;
  noDayEvents: string;
  phaseStart: string;
  phaseRun: string;
  phaseEnd: string;
  legendLive: string;
  legendSignup: string;
  busyDays: string;
  lastUpdated: string;
  updatedUnknown: string;
  subscribeTitle: string;
  subscribeBody: string;
  subscribeAll: string;
  subscribeMonth: string;
  downloadIcs: string;
  confirm: string;
  also: string;
  signIn: string;
  signUp: string;
  signOut: string;
  navSaved: string;
  navAccount: string;
  navAdmin: string;
  save: string;
  saved: string;
  saveLocked: string;
  loginTitle: string;
  loginLead: string;
  registerTitle: string;
  email: string;
  password: string;
  displayName: string;
  continueWith: string;
  authError: string;
  alreadyIn: string;
  goAccount: string;
  forgotTitle: string;
  forgotLead: string;
  forgotSubmit: string;
  forgotSent: string;
  forgotNoMail: string;
  forgotSpam: string;
  backToLogin: string;
  resetTitle: string;
  resetLead: string;
  resetSubmit: string;
  resetBadLink: string;
  resetMismatch: string;
  resetDone: string;
  resetDoneBody: string;
  newPassword: string;
  confirmPassword: string;
  passwordHint: string;
  savedTitle: string;
  savedEmpty: string;
  savedEmptyBody: string;
  exportTitle: string;
  exportBody: string;
  exportIcs: string;
  exportJson: string;
  importJson: string;
  importedCount: string;
  importUnknown: string;
  importInvalid: string;
  importNothing: string;
  onlySaved: string;
  accountLead: string;
  roleAdmin: string;
  roleUser: string;
  noteTitle: string;
  notePlaceholder: string;
  noteSave: string;
  noteSaved: string;
  noteLocked: string;
  adminLead: string;
  adminForbidden: string;
  users: string;
  makeAdmin: string;
  makeUser: string;
  notices: string;
  siteNotices: string;
  noticeTitleZh: string;
  noticeTitleEn: string;
  noticeBodyZh: string;
  noticeBodyEn: string;
  publish: string;
  remove: string;
  noNotices: string;
  favoriteRank: string;
  noFavoritesYet: string;
  firstAdmin: string;
  lastAdmin: string;
  missingFields: string;
  working: string;
  months: string[];
  phase: Record<string, string>;
  seo: Record<string, { title: string; desc: string }>;
  siteName: string;
};

export const dictionary: Record<Lang, Dict> = {
  zh: {
    brand: "赛图",
    tagline: "把计算机竞赛的介绍和时间表摊在一张图上。不是对阵树，也不是考点地图。",
    navHome: "首页",
    navContests: "赛事",
    navCalendar: "年历",
    navAbout: "关于",
    searchPlaceholder: "搜名称、简称或标签",
    search: "搜索",
    thisMonthCount: "本月有节点",
    thisMonthHint: "含报名、初赛、分站、决赛。常设周赛另计。",
    periodicHint: "另有常设在线赛，没有单一开赛日。",
    statusOpen: "正在报名",
    statusUpcoming: "即将开始",
    statusOngoing: "进行中",
    statusEnded: "本季已结束",
    statusPeriodic: "周期性",
    viewAll: "查看全部",
    emptyBucket: "这个档期现在是空的。",
    featured: "这个月的赛事",
    allMonths: "看全部精选",
    filters: "筛选",
    category: "类型",
    audience: "对象",
    team: "人数",
    venue: "形式",
    status: "状态",
    sort: "排序",
    month: "月份",
    year: "年份",
    all: "不限",
    catOi: "信奥",
    catAlgorithm: "算法",
    catCtf: "安全攻防",
    catSystems: "系统",
    catDev: "设计开发",
    catOnline: "在线常设",
    audMiddle: "中学",
    audCollege: "大学",
    audOpen: "不限对象",
    teamIndividual: "个人",
    teamTeam: "组队",
    venueOnline: "线上",
    venueOnsite: "线下",
    sortStart: "开赛时间",
    sortDeadline: "报名截止",
    sortHot: "热门",
    sortRelevance: "相关度",
    official: "官网",
    details: "详情",
    emptyTitle: "没有对上的比赛",
    emptyBody: "换个类型、月份，或者把搜索词缩短。",
    reset: "清空筛选",
    back: "返回赛事",
    organizer: "主办",
    who: "谁能打",
    how: "赛制",
    focus: "考察什么",
    awards: "奖项",
    weight: "含金量，说人话",
    timeline: "时间线",
    sites: "站点",
    related: "同类比赛",
    addCalendar: "加入日历",
    addAll: "导出全部节点",
    noIcs: "常设赛没有固定日期，打开官网看下一场。",
    disclaimer: "赛程按近年公开信息整理，会变。报名和开赛以官网通知为准。",
    aboutTitle: "这是一张竞赛地图，不是比赛本身",
    aboutLead:
      "赛图把国内常见计算机比赛的介绍和大致时间放在一处：信奥、ICPC / CCPC、蓝桥、设计开发、系统、安全和在线周赛。日期能精确的写精确，只能精确到月份的就标明是惯例。",
    sourcesTitle: "数据从哪来",
    statusTitle: "状态怎么算",
    statusBody:
      "正在报名：今天落在报名区间。进行中：今天落在初赛、分站、决赛或赛季窗口。即将开始：后面还有节点，但今天不在窗口里。本季已结束：列出的节点都过去了。周期性：每周或每月都有，不占一个决赛日。",
    notFound: "没有这场比赛",
    notFoundBody: "链接可能写错了。回列表再挑一场。",
    results: "场",
    menu: "菜单",
    close: "关闭",
    standing: "常设",
    standingBody: "这些比赛没有固定决赛日，日历上每个月都算在打。",
    noPhases: "这个月没有集中赛程。常设赛还在下面。",
    monthNodes: "本月节点",
    weekdays: ["一", "二", "三", "四", "五", "六", "日"],
    pickDay: "点一天看当天安排",
    dayAgenda: "当天安排",
    noDayEvents: "这天没有安排。",
    phaseStart: "开始",
    phaseRun: "进行中",
    phaseEnd: "结束",
    legendLive: "比赛周",
    legendSignup: "报名中",
    busyDays: "天有安排",
    lastUpdated: "数据最后更新",
    updatedUnknown: "更新时间未知",
    subscribeTitle: "订阅赛程",
    subscribeBody: "订阅后赛期有变动会自动同步到你的日历，不用反复下载。",
    subscribeAll: "订阅全部赛程",
    subscribeMonth: "只订本月",
    downloadIcs: "下载 .ics",
    confirm: "以官网为准",
    also: "还有",
    signIn: "登录",
    signUp: "注册",
    signOut: "退出",
    navSaved: "收藏",
    navAccount: "账号",
    navAdmin: "后台",
    save: "收藏",
    saved: "已收藏",
    saveLocked: "登录后收藏",
    loginTitle: "登录",
    loginLead: "收藏和私人备忘跟着账号走。也可以用 Google 或 X。",
    registerTitle: "注册",
    email: "邮箱",
    password: "密码",
    displayName: "怎么称呼你",
    continueWith: "继续使用",
    authError: "没成功。检查邮箱和密码，或稍后再试。",
    alreadyIn: "你已经登录了",
    goAccount: "去账号页",
    forgotTitle: "找回密码",
    forgotLead: "填你注册用的邮箱，我们会发一条重置链接过去。",
    forgotSubmit: "发送重置链接",
    forgotSent: "如果这个邮箱有账号，重置链接已经在路上了。",
    forgotNoMail:
      "没收到？这个站目前没配置发信服务，所以邮件其实并没有发出去。开发时给进程设上 ATLAS_MAIL_LOG_TOKEN=1，重置链接会打到服务器日志里。",
    forgotSpam: "几分钟内没收到的话，先看看垃圾邮件，或者换个邮箱再试一次。",
    backToLogin: "返回登录",
    resetTitle: "设置新密码",
    resetLead: "这条链接只能用一次，用过就作废。",
    resetSubmit: "保存新密码",
    resetBadLink: "这条链接已经用过了或已过期。重新申请一次就行。",
    resetMismatch: "两次输入的密码不一样。",
    resetDone: "密码已更新",
    resetDoneBody: "用新密码登录吧。",
    newPassword: "新密码",
    confirmPassword: "再输一次",
    // No credential in this string. It renders on the public /login and
    // /forgot-password pages, so printing "admin@example.com / admin" there
    // handed the admin login to every anonymous visitor.
    passwordHint: "密码至少 5 位（为引导账号临时放宽的下限，正式环境请改用更长密码）。",
    savedTitle: "我的收藏",
    savedEmpty: "还没有收藏",
    savedEmptyBody: "在比赛卡片上点收藏，之后从这里回来。",
    exportTitle: "导出与导入",
    exportBody: "把收藏导成日历或数据文件；换设备时再导回来，收藏会合并而不是覆盖。",
    exportIcs: "导出日历（ICS）",
    exportJson: "导出数据（JSON）",
    importJson: "导入 JSON",
    importedCount: "已导入 {n} 项。",
    importUnknown: "{n} 项在当前赛事库中已不存在，已跳过。",
    importInvalid: "{n} 项格式无效，已跳过。",
    importNothing: "这个文件里没有可导入的收藏。",
    onlySaved: "只看收藏",
    accountLead: "名字、邮箱，以及你是不是管理员。",
    roleAdmin: "管理员",
    roleUser: "普通用户",
    noteTitle: "私人备忘",
    notePlaceholder: "报名截止日期、队友、要准备的题。只有你看得到。",
    noteSave: "保存备忘",
    noteSaved: "已保存",
    noteLocked: "之后可以给这场比赛写私人备忘。",
    adminLead: "管理人、发一条首页公告、看哪些比赛被收藏得多。赛程正文仍在代码里的数据文件，不在这里改。",
    adminForbidden: "这个页面只给管理员。",
    users: "用户",
    makeAdmin: "设为管理员",
    makeUser: "取消管理员",
    notices: "公告",
    siteNotices: "公告",
    noticeTitleZh: "中文标题",
    noticeTitleEn: "英文标题",
    noticeBodyZh: "中文正文",
    noticeBodyEn: "英文正文",
    publish: "发布",
    remove: "删除",
    noNotices: "还没有公告。",
    favoriteRank: "收藏次数",
    noFavoritesYet: "还没有人收藏。",
    firstAdmin: "管理员是系统内置的引导账号，不是普通注册升上来的；普通注册只会得到普通用户。",
    lastAdmin: "至少留一个管理员。",
    missingFields: "中英文标题和正文都要填。",
    working: "处理中",
    months: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
    phase: {
      registration: "报名",
      prelim: "初赛",
      regional: "分站",
      final: "决赛",
      contest: "比赛",
      workshop: "赛季",
    },
    siteName: "赛图 Contest Atlas",
    seo: {
      home: {
        title: "赛图 Contest Atlas · 计算机竞赛介绍与赛程",
        desc: "18 场计算机竞赛的中英双语介绍与 2026 全年赛程：信奥、算法、安全攻防、系统、设计开发、在线常设，可筛选、可订阅日历。",
      },
      contest: {
        title: "赛事列表 · 赛图 Contest Atlas",
        desc: "按分类、参赛对象、组队与形式、状态、月份筛选计算机竞赛，查看报名与开赛时间。",
      },
      calendar: {
        title: "赛程年历 · 赛图 Contest Atlas",
        desc: "按月查看计算机竞赛赛程分布，点开任意一天看当天有哪些报名、预选、分站与决赛，并可订阅。",
      },
      about: {
        title: "关于 · 赛图 Contest Atlas",
        desc: "赛图是一张竞赛地图，不是比赛本身。赛程按近年公开信息整理，报名和开赛以官网通知为准。",
      },
      saved: {
        title: "我的收藏 · 赛图 Contest Atlas",
        desc: "你收藏的计算机竞赛。",
      },
      login: {
        title: "登录 · 赛图 Contest Atlas",
        desc: "登录后可以收藏比赛、给每场比赛写私人备忘。",
      },
      forgotPassword: {
      title: "找回密码 · 赛图 Contest Atlas",
      desc: "重置赛图账号密码。",
    },
    resetPassword: {
      title: "设置新密码 · 赛图 Contest Atlas",
      desc: "为赛图账号设置一个新密码。",
    },
      notFound: {
        title: "页面不存在 · 赛图 Contest Atlas",
        desc: "链接可能写错了，回首页或赛事列表。",
      },
    },
  },
  en: {
    brand: "Contest Atlas",
    tagline: "Introductions and schedules for computer contests, laid out in one place. Not a bracket, not a venue map.",
    navHome: "Home",
    navContests: "Contests",
    navCalendar: "Calendar",
    navAbout: "About",
    searchPlaceholder: "Search name, short name, or tag",
    search: "Search",
    thisMonthCount: "On the calendar this month",
    thisMonthHint: "Registration, qualifiers, regionals, finals. Weekly series are counted apart.",
    periodicHint: "Plus standing online series with no single start date.",
    statusOpen: "Registration open",
    statusUpcoming: "Coming up",
    statusOngoing: "In progress",
    statusEnded: "Season over",
    statusPeriodic: "Recurring",
    viewAll: "See all",
    emptyBucket: "Nothing in this bucket right now.",
    featured: "Contests this month",
    allMonths: "Featured, any month",
    filters: "Filters",
    category: "Type",
    audience: "Who",
    team: "Entry",
    venue: "Where",
    status: "Status",
    sort: "Sort",
    month: "Month",
    year: "Year",
    all: "Any",
    catOi: "Olympiad",
    catAlgorithm: "Algorithms",
    catCtf: "Security",
    catSystems: "Systems",
    catDev: "Build & design",
    catOnline: "Online series",
    audMiddle: "Secondary school",
    audCollege: "University",
    audOpen: "Open",
    teamIndividual: "Individual",
    teamTeam: "Team",
    venueOnline: "Online",
    venueOnsite: "On-site",
    sortStart: "Start date",
    sortDeadline: "Deadline",
    sortHot: "Popular",
    sortRelevance: "Relevance",
    official: "Official site",
    details: "Details",
    emptyTitle: "No contests match",
    emptyBody: "Try another type, another month, or a shorter query.",
    reset: "Clear filters",
    back: "Back to contests",
    organizer: "Organizer",
    who: "Who can enter",
    how: "Format",
    focus: "What it tests",
    awards: "Awards",
    weight: "What it is actually worth",
    timeline: "Timeline",
    sites: "Sites",
    related: "Related",
    addCalendar: "Add to calendar",
    addAll: "Export all dates",
    noIcs: "Recurring series have no fixed date. Check the site for the next round.",
    disclaimer: "Dates are compiled from recent public schedules and they move. Registration and start times follow the official notice.",
    aboutTitle: "A map of contests, not the contest",
    aboutLead:
      "Contest Atlas keeps introductions and rough calendars for the computer contests students in China actually meet: olympiad, ICPC / CCPC, Lanqiao, design and software, systems, security, and the weekly online series. Precise dates stay precise. Month-only habits are labeled as habits.",
    sourcesTitle: "Where the dates come from",
    statusTitle: "How status is decided",
    statusBody:
      "Registration open: today sits inside a registration window. In progress: today sits inside a qualifier, regional, final, or season window. Coming up: a later node exists, and today is outside it. Season over: every listed node is in the past. Recurring: weekly or monthly, with no single final day.",
    notFound: "No such contest",
    notFoundBody: "The link may be wrong. Go back to the list.",
    results: "contests",
    menu: "Menu",
    close: "Close",
    standing: "Always on",
    standingBody: "These have no fixed final. They count in every month.",
    noPhases: "No concentrated fixture this month. The standing series are below.",
    monthNodes: "Nodes this month",
    weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    pickDay: "Pick a day",
    dayAgenda: "On this day",
    noDayEvents: "Nothing on this day.",
    phaseStart: "Starts",
    phaseRun: "Running",
    phaseEnd: "Ends",
    legendLive: "Contest week",
    legendSignup: "Sign-up",
    busyDays: "days with events",
    lastUpdated: "Record last updated",
    updatedUnknown: "Update time unknown",
    subscribeTitle: "Subscribe",
    subscribeBody: "Once subscribed, date changes sync to your calendar on their own — no re-downloading.",
    subscribeAll: "Subscribe to all dates",
    subscribeMonth: "This month only",
    downloadIcs: "Download .ics",
    confirm: "Confirm on the official site",
    also: "Also",
    signIn: "Sign in",
    signUp: "Create account",
    signOut: "Sign out",
    navSaved: "Saved",
    navAccount: "Account",
    navAdmin: "Admin",
    save: "Save",
    saved: "Saved",
    saveLocked: "Sign in to save",
    loginTitle: "Sign in",
    loginLead: "Saves and private notes follow the account. Google and X work too.",
    registerTitle: "Create account",
    email: "Email",
    password: "Password",
    displayName: "Name",
    continueWith: "Continue with",
    authError: "That didn't work. Check the email and password, or try again.",
    alreadyIn: "You're already signed in",
    goAccount: "Go to account",
    forgotTitle: "Forgot password",
    forgotLead: "Enter the email you signed up with and we will send a reset link.",
    forgotSubmit: "Send reset link",
    forgotSent: "If that address has an account, a reset link is on its way.",
    forgotNoMail:
      "Nothing yet? This site has no mail service wired up, so no email actually went out. During development, set ATLAS_MAIL_LOG_TOKEN=1 on the server process and the reset link will be printed to its log.",
    forgotSpam: "Not here in a few minutes? Check spam, or try a different address.",
    backToLogin: "Back to sign in",
    resetTitle: "Set a new password",
    resetLead: "This link works once, then it is dead.",
    resetSubmit: "Save new password",
    resetBadLink: "That link was already used or has expired. Request a new one.",
    resetMismatch: "The two passwords do not match.",
    resetDone: "Password updated",
    resetDoneBody: "Sign in with your new password.",
    newPassword: "New password",
    confirmPassword: "Confirm password",
    passwordHint: "Password at least 5 chars — temporarily relaxed for the seeded account; use a longer one in production.",
    savedTitle: "Saved contests",
    savedEmpty: "Nothing saved yet",
    savedEmptyBody: "Save a contest from its card, then come back here.",
    exportTitle: "Export & import",
    exportBody:
      "Take your saved list into a calendar or a data file. Importing on a new device merges — it never overwrites.",
    exportIcs: "Export calendar (ICS)",
    exportJson: "Export data (JSON)",
    importJson: "Import JSON",
    importedCount: "Imported {n}.",
    importUnknown: "{n} are no longer in the catalog and were skipped.",
    importInvalid: "{n} were malformed and were skipped.",
    importNothing: "That file had no importable saved contests.",
    onlySaved: "Saved only",
    accountLead: "Your name, email, and whether you can open the admin desk.",
    roleAdmin: "Admin",
    roleUser: "Member",
    noteTitle: "Private note",
    notePlaceholder: "A deadline, a teammate, what to practice. Only you can read this.",
    noteSave: "Save note",
    noteSaved: "Saved",
    noteLocked: " to keep a private note on this contest.",
    adminLead: "Manage people, post a notice on the home page, and see which contests get saved. Contest copy still lives in the data file, not here.",
    adminForbidden: "This desk is for admins.",
    users: "People",
    makeAdmin: "Make admin",
    makeUser: "Remove admin",
    notices: "Notices",
    siteNotices: "Notices",
    noticeTitleZh: "Chinese title",
    noticeTitleEn: "English title",
    noticeBodyZh: "Chinese body",
    noticeBodyEn: "English body",
    publish: "Publish",
    remove: "Delete",
    noNotices: "No notices yet.",
    favoriteRank: "Times saved",
    noFavoritesYet: "Nobody has saved a contest yet.",
    firstAdmin: "The admin account is seeded by the system, not created by ordinary sign-up.",
    lastAdmin: "Keep at least one admin.",
    missingFields: "Titles and bodies in both languages are required.",
    working: "Working",
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    phase: {
      registration: "Registration",
      prelim: "Qualifier",
      regional: "Regional",
      final: "Final",
      contest: "Contest",
      workshop: "Season",
    },
    siteName: "Contest Atlas",
    seo: {
      home: {
        title: "Contest Atlas · Computer contest introductions and schedules",
        desc: "Bilingual notes and 2026 schedules for 18 computer contests: olympiad, algorithms, security, systems, build & design, and online series. Filterable and subscribable.",
      },
      contest: {
        title: "Contest list · Contest Atlas",
        desc: "Filter computer contests by category, audience, team size, format, status and month, with registration and start dates.",
      },
      calendar: {
        title: "Schedule year · Contest Atlas",
        desc: "See how contests spread across each month, open any single day for its registration, qualifiers, regionals and finals, and subscribe to the feed.",
      },
      about: {
        title: "About · Contest Atlas",
        desc: "Contest Atlas is a map of contests, not the contest. Dates are compiled from recent public schedules; registration and start times follow the official notice.",
      },
      saved: {
        title: "Saved contests · Contest Atlas",
        desc: "The computer contests you have saved.",
      },
      login: {
        title: "Sign in · Contest Atlas",
        desc: "Sign in to save contests and keep a private note on each one.",
      },
      forgotPassword: {
        title: "Forgot password · Contest Atlas",
        desc: "Reset the password on your Contest Atlas account.",
      },
      resetPassword: {
        title: "Set a new password · Contest Atlas",
        desc: "Choose a new password for your Contest Atlas account.",
      },
      notFound: {
        title: "Page not found · Contest Atlas",
        desc: "That link may be wrong. Head back to the home page or the contest list.",
      },
    },
  },
};
