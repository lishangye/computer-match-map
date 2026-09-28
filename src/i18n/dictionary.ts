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
  passwordHint: "密码至少 5 位（引导账号 admin@example.com / admin；临时例外；正式环境请用更长密码）。",
  savedTitle: string;
  savedEmpty: string;
  savedEmptyBody: string;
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
    passwordHint: "Password at least 5 chars (bootstrap: admin@example.com / admin; use longer passwords in production).",
    savedTitle: "我的收藏",
    savedEmpty: "还没有收藏",
    savedEmptyBody: "在比赛卡片上点收藏，之后从这里回来。",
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
    firstAdmin: "管理员使用引导账号 admin / admin（临时）。普通注册不会自动升管理员。",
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
    passwordHint: "Password at least 5 chars (bootstrap: admin@example.com / admin; use longer passwords in production).",
    savedTitle: "Saved contests",
    savedEmpty: "Nothing saved yet",
    savedEmptyBody: "Save a contest from its card, then come back here.",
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
    firstAdmin: "Bootstrap admin is admin / admin (temporary). New sign-ups are regular users.",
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
  },
};
