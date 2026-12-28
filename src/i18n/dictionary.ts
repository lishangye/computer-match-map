import type { Lang } from "@/data/types";

export type Dict = {
  brand: string;
  tagline: string;
  navHome: string;
  navContests: string;
  navCalendar: string;
  navArchive: string;
  navSubmit: string;
  navAbout: string;
  navGithub: string;
  navContribute: string;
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
  catAi: string;
  audMiddle: string;
  audCollege: string;
  audOpen: string;
  teamIndividual: string;
  teamTeam: string;
  venueOnline: string;
  venueOnsite: string;
  sortStart: string;
  sortDeadline: string;
  sortPrize: string;
  sortHot: string;
  sortRelevance: string;
  prizeFilter: string;
  prizeAnyCash: string;
  prize1k: string;
  prize10k: string;
  prize50k: string;
  cashPrize: string;
  prizePool: string;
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
  aboutCommunityTitle: string;
  aboutCommunityBody: string;
  aboutArchiveLink: string;
  aboutSubmitLink: string;
  aboutGithubStar: string;
  sourcesTitle: string;
  statusTitle: string;
  statusBody: string;
  archiveTitle: string;
  archiveLead: string;
  archiveEmpty: string;
  archiveYear: string;
  archiveAllYears: string;
  archivePastHint: string;
  submitTitle: string;
  submitLead: string;
  submitNameZh: string;
  submitNameEn: string;
  submitOfficialUrl: string;
  submitCategory: string;
  submitAudience: string;
  submitRegStart: string;
  submitRegEnd: string;
  submitContestStart: string;
  submitContestEnd: string;
  submitSummaryZh: string;
  submitSummaryEn: string;
  submitSourceUrl: string;
  submitContact: string;
  submitContactHint: string;
  submitButton: string;
  submitWorking: string;
  submitSent: string;
  submitSentBody: string;
  submitFailed: string;
  submitRequiredHint: string;
  submitSourceHint: string;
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
  calendarPrevYear: string;
  calendarNextYear: string;
  calendarDayEventsOne: string;
  calendarDayEventsMany: string;
  lastUpdated: string;
  updatedUnknown: string;
  subscribeTitle: string;
  subscribeBody: string;
  subscribeAll: string;
  subscribeMonth: string;
  downloadIcs: string;
  subscribeBarTitle: string;
  subscribeBarBody: string;
  subscribeViewCalendar: string;
  calendarGoogle: string;
  calendarApple: string;
  calendarOutlook: string;
  calendarCopyLink: string;
  calendarCopied: string;
  calendarCopyFailed: string;
  icsDownloadFailed: string;
  icsDownloadRetry: string;
  starInvite: string;
  starInviteLink: string;
  starInviteDismiss: string;
  addGoogleCalendar: string;
  appleOutlookIcs: string;
  kpiActive: string;
  kpiOpen: string;
  kpiClosing7: string;
  kpiPrize: string;
  qfOnline: string;
  qfPrize10k: string;
  qfCash: string;
  qfClosing7: string;
  qfOpen: string;
  qfAi: string;
  qfSaved: string;
  closingThisWeek: string;
  closingInTwoWeeks: string;
  closingUpcoming: string;
  closingNone: string;
  daysLeftToday: string;
  dayLeftOne: string;
  daysLeftMany: string;
  closingVenueOnline: string;
  closingVenueOnsite: string;
  closingVenueHybrid: string;
  confirm: string;
  also: string;
  signIn: string;
  signUp: string;
  signOut: string;
  signingOut: string;
  navSaved: string;
  navAccount: string;
  navAdmin: string;
  save: string;
  saved: string;
  saveLocked: string;
  guestBannerTitle: string;
  guestBannerBody: string;
  loginTitle: string;
  loginLead: string;
  registerTitle: string;
  email: string;
  password: string;
  displayName: string;
  continueWith: string;
  authError: string;
  loginInvalidEmail: string;
  alreadyIn: string;
  goAccount: string;
  forgotTitle: string;
  forgotLead: string;
  forgotSubmit: string;
  forgotSent: string;
  forgotNoMail: string;
  forgotNoMailNotice: string;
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
  // ── Auth UX (polish, strength checklist, rewrite errors) ──
  authBrandTitle: string;
  authBrandLead: string;
  loginValueSync: string;
  loginValueTeams: string;
  loginValuePrivacy: string;
  loginFootnote: string;
  showPassword: string;
  hidePassword: string;
  passwordStrengthLabel: string;
  strengthTooWeak: string;
  strengthWeak: string;
  strengthFair: string;
  strengthGood: string;
  strengthStrong: string;
  checkMinLength: string;
  checkLetter: string;
  checkNumber: string;
  checkMixedOrSymbol: string;
  checkNotCommon: string;
  confirmMismatch: string;
  passwordTooShort: string;
  passwordTooLong: string;
  passwordTooCommon: string;
  passwordContainsEmail: string;
  authInvalidCredentials: string;
  authTooManyAttempts: string;
  authSignUpFailed: string;
  actionFailed: string;
  formSaveFailed: string;
  saveEmail: string;
  savePassword: string;
  saveChanges: string;
  cancelEdit: string;
  edit: string;
  saveEmailFailed: string;
  savePasswordFailed: string;
  accountExportFailed: string;
  accountDeleteFailed: string;
  viewAllWithCount: string;
  saving: string;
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
  lastAdmin: string;
  missingFields: string;
  working: string;
  months: string[];
  phase: Record<string, string>;
  seo: Record<string, { title: string; desc: string }>;
  siteName: string;

  // ── Trust signals (how much to believe a date) ────────────────────────────
  trustVerified: string;
  trustVerifiedOn: string;
  trustUnverified: string;
  trustStale: string;
  trustStaleBody: string;
  trustUnknown: string;
  trustUnknownBody: string;

  // ── Reminders ─────────────────────────────────────────────────────────────
  remindersTitle: string;
  remindersBody: string;
  remindersEmpty: string;
  remindersOff: string;
  reminderSettings: string;
  reminderEnabled: string;
  reminderLeadDays: string;
  reminderFavoritesOnly: string;
  reminderEmailDigest: string;
  reminderSendNow: string;
  reminderSent: string;
  reminderNoMail: string;
  reminderNothingToSay: string;
  reminderRegistration: string;
  reminderStart: string;
  reminderFeed: string;
  webhookTitle: string;
  webhookBody: string;
  webhookChannel: string;
  webhookUrl: string;
  webhookUrlHint: string;
  webhookTelegramChatId: string;
  webhookSave: string;
  webhookSaved: string;
  webhookTest: string;
  webhookTestOk: string;
  webhookTestNoConfig: string;
  webhookTestFailed: string;
  webhookChannelGeneric: string;
  webhookChannelBark: string;
  webhookChannelFeishu: string;
  webhookChannelTelegram: string;
  icsTokenTitle: string;
  icsTokenBody: string;
  icsTokenGenerate: string;
  icsTokenRotate: string;
  icsTokenRevoke: string;
  icsTokenCurrentPrefix: string;
  icsTokenCreated: string;
  icsTokenUrlLabel: string;
  icsTokenCopy: string;
  icsTokenCopied: string;
  icsTokenRotateWarn: string;
  icsTokenError: string;

  // ── Account self-service ──────────────────────────────────────────────────
  accountEmail: string;
  accountChangeEmail: string;
  accountEmailUpdated: string;
  accountPassword: string;
  accountChangePassword: string;
  accountSetPassword: string;
  accountSetPasswordBody: string;
  accountPasswordUpdated: string;
  accountCurrentPassword: string;
  accountNewPassword: string;
  accountJoined: string;
  accountDataCount: string;
  accountExportTitle: string;
  accountExportBody: string;
  accountExportData: string;
  accountExported: string;
  accountDangerTitle: string;
  accountDangerBody: string;
  accountDeleteConfirm: string;
  accountDelete: string;
  accountDeleted: string;
  accountNoMailNotice: string;
  // ── Security overview + sessions ──
  accountSecurityTitle: string;
  accountEmailVerified: string;
  accountEmailUnverified: string;
  accountPasswordSet: string;
  accountPasswordNotSet: string;
  accountActiveSessions: string;
  accountLastSignIn: string;
  accountNeverSignedIn: string;
  accountSessionsTitle: string;
  accountSessionsBody: string;
  accountThisDevice: string;
  accountSessionSignedIn: string;
  accountSessionExpires: string;
  accountSessionUnknownDevice: string;
  accountSessionRevoke: string;
  accountSessionsRevokeOthers: string;
  accountSessionRevoked: string;
  accountSessionsRevoked: string;

  // ── Correction channel ────────────────────────────────────────────────────
  feedbackTitle: string;
  feedbackBody: string;
  feedbackBodyPlaceholder: string;
  feedbackKind: string;
  feedbackContact: string;
  feedbackContactHint: string;
  feedbackSubmit: string;
  feedbackSent: string;
  feedbackSendFailed: string;
  feedbackWrongDate: string;
  feedbackOnContest: string;

  // ── Notice lifecycle (admin console is Chinese-only, so zh only is fine) ──
  noticePinned: string;
  noticeActive: string;
  noticeExpires: string;
  noticeSeverity: string;
  noticeSeverityInfo: string;
  noticeSeverityWarning: string;
  noticeSeverityCritical: string;
  noticeExpiredBadge: string;

  // ── Information sources (contest_sources) ──
  sourceOfficial: string;
  sourceRegistration: string;
  sourceSchedule: string;
  sourceRules: string;
  sourceResults: string;
  sourceArchive: string;
  sourceAggregator: string;
  sourceOther: string;
  sourceChecked: string;
  sourceUnchecked: string;
  sourceStale: string;
  sourceBroken: string;
  sourceFirstParty: string;
  sourceThirdParty: string;
  sourceCheckedOn: string;
  sourceKindHint: string;

  // ── Source management (admin console) ──
  sourcesAdminTitle: string;
  sourcesAdminBody: string;
  sourceAdd: string;
  sourceKind: string;
  sourceUrl: string;
  sourceLabelZh: string;
  sourceLabelEn: string;
  sourceNoteZh: string;
  sourceNoteEn: string;
  sourceSortOrder: string;
  sourceMarkBroken: string;
  sourceMarkChecked: string;
  sourceRemove: string;
  sourceRemoveHint: string;
  sourceSync: string;
  sourceSyncResult: string;
  sourceHealthTitle: string;
  sourceHealthBody: string;
  sourceNeedsFirstParty: string;
  sourceNoSources: string;
  sourceFilterState: string;
  sourceFilterKind: string;
  sourceFilterContest: string;
  sourceAllWithCount: string;
  sourceCoverageForContest: string;
  sourceHealthEmpty: string;
  sourceSelectContest: string;
  sourceMarkCheckedAction: string;
  sourceMarkBrokenAction: string;
  sourceClearBrokenAction: string;
  sourceRemoveConfirm: string;
  sourceErrorForbidden: string;
  sourceErrorHttpOnly: string;
  sourceErrorBadUrl: string;
  sourceErrorContestNotFound: string;
  sourceErrorBadSlug: string;
  sourceSearchPlaceholder: string;
  sourceTotal: string;
  sourceEmpty: string;

  // ── SEO collections & public sources page ──
  collectionClosingSoon: string;
  collectionAi: string;
  collectionCashPrizes: string;
  collectionOnline: string;
  collectionOpenToAll: string;
  collectionClosingSoonTitle: string;
  collectionClosingSoonIntro: string;
  collectionAiTitle: string;
  collectionAiIntro: string;
  collectionCashPrizesTitle: string;
  collectionCashPrizesIntro: string;
  collectionOnlineTitle: string;
  collectionOnlineIntro: string;
  collectionOpenToAllTitle: string;
  collectionOpenToAllIntro: string;
  collectionOpenDirectory: string;
  collectionStatContests: string;
  collectionStatPrizePool: string;
  collectionMore: string;
  collectionEmptyTitle: string;
  collectionEmptyIntro: string;
  collectionEmptyBody: string;
  collectionWindow14: string;
  collectionWindowSoonest: string;
  collectionWindowFallbackNote: string;
  navSources: string;
  collectionsFooter: string;
  publicSourcesTitle: string;
  publicSourcesIntro: string;
  publicSourcesScopeNote: string;
  publicSourcesKpiContests: string;
  publicSourcesKpiVerified: string;
  publicSourcesKpiSources: string;
  publicSourcesKpiFirstParty: string;
  publicSourcesKpiAggregator: string;
  publicSourcesKpiLatestVerified: string;
  publicSourcesKpiLatestUpdated: string;
  publicSourcesKindBreakdown: string;
  publicSourcesListTitle: string;
  publicSourcesFilterKind: string;
  publicSourcesFilterState: string;
  publicSourcesAllKinds: string;
  publicSourcesAllStates: string;
  publicSourcesEmpty: string;
  publicSourcesMethodologyTitle: string;
  publicSourcesMethodologyBody: string;
  publicSourcesSubmitLink: string;
  publicSourcesAboutLink: string;
  publicSourcesNotRecorded: string;
  publicSourcesContestLink: string;

  // ── Community: contest comments & team-up board ──
  navTeams: string;
  teamTitle: string;
  teamStudyTitle: string;
  teamLead: string;
  teamStudyLead: string;
  teamBrowseAll: string;
  teamSpotsLeft: string;
  teamRoles: string;
  teamGoal: string;
  teamTimezone: string;
  teamCommitment: string;
  teamIntro: string;
  teamContact: string;
  teamContactChannel: string;
  teamContactValue: string;
  teamContactPrivate: string;
  teamContactUnlocked: string;
  teamContactOwner: string;
  teamContactApplicant: string;
  teamPostCreate: string;
  teamPostCreateTitle: string;
  teamPostTitle: string;
  teamPostRoles: string;
  teamPostSpots: string;
  teamPostGoal: string;
  teamPostTimezone: string;
  teamPostCommitment: string;
  teamPostIntro: string;
  teamPostSubmit: string;
  teamPostCreated: string;
  teamPostEmpty: string;
  teamPostedBy: string;
  teamOwnPost: string;
  teamSignInToPost: string;
  teamSignInToApply: string;
  teamEndedNotice: string;
  teamApply: string;
  teamApplyTitle: string;
  teamApplyRole: string;
  teamApplyIntro: string;
  teamApplyIntroPlaceholder: string;
  teamApplyContactNote: string;
  teamApplySubmit: string;
  teamAppliedStatus: string;
  teamApplyPending: string;
  teamApplyAccepted: string;
  teamApplyDeclined: string;
  teamApplyWithdrawn: string;
  teamStatusOpen: string;
  teamStatusFull: string;
  teamStatusClosed: string;
  teamModeTeam: string;
  teamModeStudy: string;
  teamModeAll: string;
  teamGoalLearn: string;
  teamGoalPortfolio: string;
  teamGoalAward: string;
  teamRoleAiMl: string;
  teamRoleAlgorithm: string;
  teamRoleBackend: string;
  teamRoleFrontend: string;
  teamRoleSecurity: string;
  teamRoleSystems: string;
  teamRoleDesign: string;
  teamRoleHardware: string;
  teamRoleOther: string;
  teamReport: string;
  teamReportReason: string;
  teamReportDetail: string;
  teamReportDetailPlaceholder: string;
  teamReportSubmit: string;
  teamReportSent: string;
  teamReportSignIn: string;
  reportReasonSpam: string;
  reportReasonHarassment: string;
  reportReasonScam: string;
  reportReasonOffTopic: string;
  reportReasonOther: string;
  contactWechat: string;
  contactDiscord: string;
  contactTelegram: string;
  contactEmail: string;
  contactGithub: string;
  contactOther: string;
  commentTitle: string;
  commentLead: string;
  commentEmpty: string;
  commentSignIn: string;
  commentPlaceholder: string;
  commentTagLabel: string;
  commentTagAll: string;
  commentTagQuestion: string;
  commentTagRules: string;
  commentTagExperience: string;
  commentTagResource: string;
  commentPost: string;
  commentReply: string;
  commentReplyPlaceholder: string;
  commentCancel: string;
  commentHelpful: string;
  commentReport: string;
  commentDelete: string;
  commentPinned: string;
  commentEndedNotice: string;
  commentReplyDepthHint: string;
  teamsTitle: string;
  teamsLead: string;
  teamsTabBrowse: string;
  teamsTabMine: string;
  teamsFilterContest: string;
  teamsFilterRole: string;
  teamsFilterGoal: string;
  teamsFilterTimezone: string;
  teamsFilterMode: string;
  teamsFilterStatus: string;
  teamsAll: string;
  teamsFilterReset: string;
  teamsEmpty: string;
  teamsMineTitle: string;
  teamsMyPosts: string;
  teamsMyApplications: string;
  teamsNoPosts: string;
  teamsNoApplications: string;
  teamsApplicants: string;
  teamsNoApplicants: string;
  teamsAccept: string;
  teamsDecline: string;
  teamsWithdraw: string;
  teamsMarkOpen: string;
  teamsMarkFull: string;
  teamsMarkClosed: string;
  teamsDelete: string;
  teamsSignInTitle: string;
  teamsSignInBody: string;
  teamsOwnerContact: string;
  teamsApplicantContact: string;
  teamsContactHidden: string;
  teamsApplicantContactHidden: string;
  teamsMyPostStatus: string;
  teamsHiddenNotice: string;
  teamsPostedAt: string;
  teamsViewContest: string;
  teamsMatchCount: string;

  // ── SEO topic pages & navigation ───────────────────────────────────────
  breadcrumb: string;
  timezoneNote: string;
  catalogUnavailableTitle: string;
  catalogUnavailableBody: string;
  catalogUnavailableRetry: string;
  catalogUnavailableHome: string;
  topicGuideTitle: string;
  topicGuideAudience: string;
  topicGuideDates: string;
  topicGuideRules: string;
  topicGuideAdvice: string;
  topicDateRangeLabel: string;
  topicNoFixedDate: string;
  topicCategoriesTitle: string;
  topicYearsTitle: string;
  topicPrev: string;
  topicNext: string;
  topicOpenCalendar: string;
  topicOpenDirectory: string;
  topicYearTitle: string;
  topicYearIntro: string;
  topicYearWho: string;
  topicYearDates: string;
  topicYearRules: string;
  topicYearAdvice: string;
  categoryTopics: Record<
    "oi" | "algorithm" | "ctf" | "systems" | "dev" | "online" | "ai",
    { label: string; title: string; intro: string; who: string; dates: string; rules: string; advice: string }
  >;
  collectionGuide: Record<
    "closingSoon" | "cashPrizes" | "online" | "openToAll",
    { who: string; dates: string; rules: string; advice: string }
  >;
};

export const dictionary: Record<Lang, Dict> = {
  zh: {
    brand: "赛图",
    tagline:
      "把计算机竞赛的介绍和 2026–2027 赛程摊在一张图上：覆盖算法、AI / 数据科学、安全与系统赛事。不是对阵树，也不是考点地图。",
    navHome: "首页",
    navContests: "赛事",
    navCalendar: "年历",
    navArchive: "历史归档",
    navSubmit: "投稿比赛",
    navAbout: "关于",
    navGithub: "GitHub 开源仓库",
    navContribute: "贡献比赛数据",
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
    catAi: "AI / 数据科学",
    audMiddle: "中学",
    audCollege: "大学",
    audOpen: "不限对象",
    teamIndividual: "个人",
    teamTeam: "组队",
    venueOnline: "线上",
    venueOnsite: "线下",
    sortStart: "开赛时间",
    sortDeadline: "最近截止 DDL",
    sortPrize: "按奖池最高",
    sortHot: "热门",
    sortRelevance: "相关度",
    prizeFilter: "奖金",
    prizeAnyCash: "任意现金奖",
    prize1k: "$1,000+",
    prize10k: "$1 万+",
    prize50k: "$5 万+",
    cashPrize: "现金奖",
    prizePool: "现金奖池",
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
      "赛图把常见计算机比赛的介绍和大致时间放在一处：算法、AI / 数据科学、安全、系统，以及信奥、设计开发和在线周赛。日期能精确的写精确，只能精确到月份的就标明是惯例。",
    aboutCommunityTitle: "开源与社区",
    aboutCommunityBody:
      "赛图是开源项目，比赛数据以可审阅的 JSON 文件维护在仓库里。发现遗漏或错误，可以直接投稿、提 Issue，或者在 GitHub 上贡献数据。",
    aboutArchiveLink: "浏览历史归档",
    aboutSubmitLink: "投稿新比赛",
    aboutGithubStar: "GitHub 开源仓库 · Star / 贡献比赛数据",
    sourcesTitle: "数据从哪来",
    statusTitle: "状态怎么算",
    statusBody:
      "正在报名：今天落在报名区间。进行中：今天落在初赛、分站、决赛或赛季窗口。即将开始：后面还有节点，但今天不在窗口里。本季已结束：列出的节点都过去了。周期性：每周或每月都有，不占一个决赛日。",
    archiveTitle: "历史归档",
    archiveLead: "已经结束的非周期赛事。往届时间留作参考，也方便搜索往年的报名与比赛节点。",
    archiveEmpty: "这个筛选下没有已结束的赛事。",
    archiveYear: "年份",
    archiveAllYears: "全部年份",
    archivePastHint: "往届时间仅供参考，报名和开赛仍以官网通知为准。",
    submitTitle: "投稿新比赛",
    submitLead:
      "发现赛图还没收录的比赛？无需 GitHub 账号，填好下面几项就会进入后台审核队列，运营者核对官网后一键转正。",
    submitNameZh: "比赛名称（中文）",
    submitNameEn: "比赛名称（English）",
    submitOfficialUrl: "官网 URL",
    submitCategory: "分类",
    submitAudience: "面向人群",
    submitRegStart: "报名开始日期",
    submitRegEnd: "报名截止日期",
    submitContestStart: "比赛开始日期",
    submitContestEnd: "比赛结束日期",
    submitSummaryZh: "简介（中文）",
    submitSummaryEn: "Summary (English)",
    submitSourceUrl: "来源链接",
    submitContact: "联系方式（选填）",
    submitContactHint: "留了联系方式才能回复你；不留也能提交。",
    submitButton: "提交投稿",
    submitWorking: "提交中",
    submitSent: "已收到投稿，谢谢。",
    submitSentBody: "运营者会核对官网信息；通过后会在赛事列表里出现。",
    submitFailed: "提交失败，请检查必填项后重试。",
    submitRequiredHint: "带 * 的为必填项；日期格式为 YYYY-MM-DD。",
    submitSourceHint: "官网或主办方发布赛程的页面。",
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
    calendarPrevYear: "上一年",
    calendarNextYear: "下一年",
    calendarDayEventsOne: "1 场赛事",
    calendarDayEventsMany: "{n} 场赛事",
    lastUpdated: "数据最后更新",
    updatedUnknown: "更新时间未知",
    subscribeTitle: "订阅赛程",
    subscribeBody: "订阅后赛期有变动会自动同步到你的日历，不用反复下载。",
    subscribeAll: "订阅全部赛程",
    subscribeMonth: "只订本月",
    downloadIcs: "下载 .ics",
    subscribeBarTitle: "一键订阅全部赛程",
    subscribeBarBody: "点一下把实时赛程加进日历，日期有更正会自动同步。",
    subscribeViewCalendar: "查看年历",
    calendarGoogle: "Google 日历",
    calendarApple: "Apple / iPhone 日历",
    calendarOutlook: "Outlook 日历",
    calendarCopyLink: "复制链接",
    calendarCopied: "已复制",
    calendarCopyFailed: "复制失败，请重试。",
    icsDownloadFailed: "日历下载失败，请重试。",
    icsDownloadRetry: "重试",
    starInvite: "赛程已就绪。喜欢赛图的话，欢迎在 GitHub 给项目点个 Star。",
    starInviteLink: "去 GitHub 点 Star",
    starInviteDismiss: "关闭 Star 邀请",
    addGoogleCalendar: "加入 Google 日历",
    appleOutlookIcs: "Apple / Outlook（.ics）",
    kpiActive: "在办赛事",
    kpiOpen: "正在报名",
    kpiClosing7: "7 天内截止",
    kpiPrize: "总现金奖池",
    qfOnline: "线上",
    qfPrize10k: "奖池 $1 万+",
    qfCash: "有现金奖",
    qfClosing7: "7 天内截止",
    qfOpen: "不限学生证",
    qfAi: "AI / 数据科学",
    qfSaved: "已收藏",
    closingThisWeek: "7 天内即将截止",
    closingInTwoWeeks: "14 天内即将截止",
    closingUpcoming: "近期截止赛程",
    closingNone: "近期没有带明确日期的截止节点。",
    daysLeftToday: "今天截止",
    dayLeftOne: "剩 1 天",
    daysLeftMany: "剩 {n} 天",
    closingVenueOnline: "线上",
    closingVenueOnsite: "线下",
    closingVenueHybrid: "混合",
    confirm: "以官网为准",
    also: "还有",
    signIn: "登录",
    signUp: "注册",
    signOut: "退出",
    signingOut: "正在退出…",
    navSaved: "收藏",
    navAccount: "账号",
    navAdmin: "后台",
    save: "收藏",
    saved: "已收藏",
    saveLocked: "登录后收藏",
    guestBannerTitle: "登录可跨设备同步收藏",
    guestBannerBody: "不登录也能在本机收藏赛事。登录后可跨设备同步，并解锁个人实时 ICS 订阅地址和自动截止提醒。",
    loginTitle: "登录",
    loginLead: "收藏和私人备忘跟着账号走，用邮箱和密码登录即可。",
    registerTitle: "注册",
    email: "邮箱",
    password: "密码",
    displayName: "怎么称呼你",
    continueWith: "继续使用",
    authError: "没成功。检查邮箱和密码，或稍后再试。",
    loginInvalidEmail: "请填写完整的邮箱地址。",
    alreadyIn: "你已经登录了",
    goAccount: "去账号页",
    forgotTitle: "找回密码",
    forgotLead: "填你注册用的邮箱，我们会发一条重置链接过去。",
    forgotSubmit: "发送重置链接",
    forgotSent: "如果这个邮箱有账号，重置链接已经在路上了。",
    forgotNoMail:
      "没收到？这个站目前没配置发信服务，所以邮件其实并没有发出去。开发时给进程设上 ATLAS_MAIL_LOG_TOKEN=1，重置链接会打到服务器日志里。",
    forgotNoMailNotice:
      "当前站点未配置找回密码邮件服务，暂时无法发送重置链接。请联系站点维护者（页脚或 GitHub 仓库中可找到联系方式）协助重置密码。",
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
    passwordHint: "密码至少 8 位。",
    authBrandTitle: "一个账号，跟着所有赛程走",
    authBrandLead: "把收藏、私人备忘、组队和提醒都收在一个账号里。",
    loginValueSync: "跨设备同步收藏，并生成专属的实时 ICS 日程订阅",
    loginValueTeams: "在组队大厅找队友，或给单场比赛配一个学习搭子",
    loginValuePrivacy: "联系方式默认隐藏，提醒只发到你指定的渠道",
    loginFootnote: "密码会加密保存，任何人都看不到明文；登录后可在账号页修改密码或退出其他设备。",
    showPassword: "显示密码",
    hidePassword: "隐藏密码",
    passwordStrengthLabel: "密码强度",
    strengthTooWeak: "太弱",
    strengthWeak: "弱",
    strengthFair: "一般",
    strengthGood: "良好",
    strengthStrong: "强",
    checkMinLength: "至少 8 个字符",
    checkLetter: "包含字母",
    checkNumber: "包含数字",
    checkMixedOrSymbol: "大小写混合或包含符号",
    checkNotCommon: "不是常见弱密码，也不与邮箱相同",
    confirmMismatch: "两次输入的密码不一致。",
    passwordTooShort: "密码至少 8 位。",
    passwordTooLong: "密码太长了。",
    passwordTooCommon: "这个密码太常见了，换一个更难猜的。",
    passwordContainsEmail: "密码不能和邮箱地址或邮箱名相同。",
    authInvalidCredentials: "邮箱或密码不正确。",
    authTooManyAttempts: "尝试次数过多，请在 {n} 秒后重试。",
    authSignUpFailed: "注册没成功。如果这个邮箱已经注册过，请直接登录。",
    actionFailed: "操作失败，请稍后重试。",
    formSaveFailed: "保存失败，请稍后重试。",
    saveEmail: "更新邮箱",
    savePassword: "保存新密码",
    saveChanges: "保存修改",
    cancelEdit: "取消编辑",
    edit: "编辑",
    saveEmailFailed: "更新邮箱失败，请稍后重试。",
    savePasswordFailed: "修改密码失败，请稍后重试。",
    accountExportFailed: "导出失败，请稍后重试。",
    accountDeleteFailed: "注销失败，请稍后重试。",
    viewAllWithCount: "查看全部（{n}）",
    saving: "保存中…",
    savedTitle: "我的收藏",
    savedEmpty: "还没有收藏",
    savedEmptyBody: "在比赛卡片上点收藏，之后从这里回来。",
    exportTitle: "导出与导入",
    exportBody: "把收藏导成日历或数据文件；换设备时再导回来，收藏会合并而不是覆盖。",
    exportIcs: "下载 .ics",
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

    trustVerified: "已核对",
    trustVerifiedOn: "已于 {n} 对照官网核对",
    trustUnverified: "未人工核对",
    trustStale: "可能已过期",
    trustStaleBody: "这条赛程已经 {n} 天没有更新，日期可能已变，请以官网为准。",
    trustUnknown: "更新时间未知",
    trustUnknownBody: "这条赛程没有核对记录，报名前请以官网为准。",

    remindersTitle: "即将截止",
    remindersBody: "按你设置的提前天数，从赛程里筛出还没到报名截止或开赛的节点。",
    remindersEmpty: "这个时间窗内没有需要处理的节点。",
    remindersOff: "提醒已关闭",
    reminderSettings: "提醒设置",
    reminderEnabled: "在站内显示即将截止的赛程",
    reminderLeadDays: "提前天数",
    reminderFavoritesOnly: "只看我的收藏",
    reminderEmailDigest: "同时发一份邮件摘要",
    reminderSendNow: "把摘要发到我的邮箱",
    reminderSent: "摘要已发送",
    reminderNoMail: "本站未配置发信服务，邮件摘要发不出去。站内提醒不受影响。",
    reminderNothingToSay: "这个时间窗内没有需要提醒的内容，没有发送邮件。",
    reminderRegistration: "报名截止",
    reminderStart: "开赛",
    reminderFeed: "订阅公告（RSS）",
    webhookTitle: "DDL 推送渠道",
    webhookBody: "除了站内提醒，也可以把即将截止的赛程推送到自己的 Webhook、Bark、飞书或 Telegram。",
    webhookChannel: "推送渠道",
    webhookUrl: "Webhook / Bot 地址",
    webhookUrlHint: "只接受公开 https 地址；内网、回环和非 http(s) 地址会被拒绝。",
    webhookTelegramChatId: "Telegram chat id",
    webhookSave: "保存推送设置",
    webhookSaved: "推送设置已保存",
    webhookTest: "发送测试推送",
    webhookTestOk: "测试推送已发送",
    webhookTestNoConfig: "请先填写并保存 Webhook 地址。",
    webhookTestFailed: "测试推送失败，请检查地址与渠道。",
    webhookChannelGeneric: "通用 JSON",
    webhookChannelBark: "Bark",
    webhookChannelFeishu: "飞书机器人",
    webhookChannelTelegram: "Telegram Bot",
    icsTokenTitle: "个人收藏日历订阅",
    icsTokenBody: "生成一条只包含你收藏赛事的日历订阅地址，可随时轮换或吊销。",
    icsTokenGenerate: "生成订阅链接",
    icsTokenRotate: "轮换订阅链接",
    icsTokenRevoke: "吊销订阅链接",
    icsTokenCurrentPrefix: "当前令牌：{n}",
    icsTokenCreated: "生成于 {n}",
    icsTokenUrlLabel: "订阅地址（只显示这一次，请立即复制）",
    icsTokenCopy: "复制链接",
    icsTokenCopied: "已复制",
    icsTokenRotateWarn: "轮换后旧地址立即失效。",
    icsTokenError: "操作失败，请稍后重试。",

    accountEmail: "邮箱",
    accountChangeEmail: "修改邮箱",
    accountEmailUpdated: "邮箱已更新",
    accountPassword: "密码",
    accountChangePassword: "修改密码",
    accountSetPassword: "设置密码",
    accountSetPasswordBody: "这个账号是通过第三方登录创建的，还没有密码。设置一个之后，忘记密码可以自己找回。",
    accountPasswordUpdated: "密码已更新，其他设备的登录已退出",
    accountCurrentPassword: "当前密码",
    accountNewPassword: "新密码",
    accountJoined: "注册于",
    accountDataCount: "共 {n} 条数据（收藏赛事、私人备忘、提交的纠错）",
    accountExportTitle: "导出我的数据",
    accountExportBody: "下载这个账号在本站的全部数据：收藏的赛事（含完整赛程）、私人备忘、提醒偏好和你提交的纠错。密码哈希、登录记录、IP 和 Agent 令牌不在其中——那些是凭据或运维数据。",
    accountExportData: "下载我的数据",
    accountExported: "数据已下载",
    accountDangerTitle: "注销账号",
    accountDangerBody: "注销会立即删除账号，以及全部收藏、私人备忘和提醒偏好，没有撤销。",
    accountDeleteConfirm: "输入本账号的邮箱以确认",
    accountDelete: "永久注销我的账号",
    accountDeleted: "账号已注销",
    accountNoMailNotice: "本站没有配置发信服务，「忘记密码」的邮件发不出去。如果你已经登录，可以直接在上方设置或修改密码。",
    accountSecurityTitle: "安全概览",
    accountEmailVerified: "邮箱已验证",
    accountEmailUnverified: "邮箱未验证",
    accountPasswordSet: "已设置密码",
    accountPasswordNotSet: "未设置密码",
    accountActiveSessions: "活跃会话",
    accountLastSignIn: "最近登录",
    accountNeverSignedIn: "暂无",
    accountSessionsTitle: "活跃设备与会话",
    accountSessionsBody: "当前登录此账号的设备。吊销后该设备会立刻退出登录。",
    accountThisDevice: "当前设备",
    accountSessionSignedIn: "登录时间",
    accountSessionExpires: "过期时间",
    accountSessionUnknownDevice: "未知设备",
    accountSessionRevoke: "吊销",
    accountSessionsRevokeOthers: "退出其他所有设备",
    accountSessionRevoked: "会话已吊销。",
    accountSessionsRevoked: "其他设备已退出。",

    feedbackTitle: "纠错与反馈",
    feedbackBody: "发现日期或介绍写错了？写在这里，运营者会看到。",
    feedbackBodyPlaceholder: "哪个字段错了？正确的值是什么？你在哪个页面看到的？",
    feedbackKind: "类型",
    feedbackContact: "联系方式（选填）",
    feedbackContactHint: "留了联系方式才能回复你；不留也能提交。",
    feedbackSubmit: "提交",
    feedbackSent: "已收到，谢谢。",
    feedbackSendFailed: "提交失败，请稍后重试。",
    feedbackWrongDate: "日期有误？",
    feedbackOnContest: "针对这场比赛",

    noticePinned: "置顶",
    noticeActive: "显示中",
    noticeExpires: "到期时间",
    noticeSeverity: "级别",
    noticeSeverityInfo: "普通",
    noticeSeverityWarning: "注意",
    noticeSeverityCritical: "重要",
    noticeExpiredBadge: "已过期",

    sourceOfficial: "官网",
    sourceRegistration: "报名",
    sourceSchedule: "赛程",
    sourceRules: "规则",
    sourceResults: "成绩",
    sourceArchive: "归档",
    sourceAggregator: "第三方聚合",
    sourceOther: "未分类",
    sourceChecked: "已核对",
    sourceUnchecked: "未核对",
    sourceStale: "久未核对",
    sourceBroken: "已失效",
    sourceFirstParty: "主办方",
    sourceThirdParty: "第三方",
    sourceCheckedOn: "核对于",
    sourceKindHint: "第三方来源不是权威信息。日期以主办方自己的页面为准，聚合站只是方便看。",

    sourcesAdminTitle: "信息源头",
    sourcesAdminBody:
      "每条赛程都该能指回一个具体页面。这里登记每个链接是谁发布的、上次有人打开核对是什么时候、现在还能不能用。",
    sourceAdd: "添加源头",
    sourceKind: "类型",
    sourceUrl: "链接",
    sourceLabelZh: "中文名称",
    sourceLabelEn: "英文名称",
    sourceNoteZh: "中文备注",
    sourceNoteEn: "英文备注",
    sourceSortOrder: "排序",
    sourceMarkBroken: "标记为失效（站点搬家、404）",
    sourceMarkChecked: "我刚打开过这个链接，内容和这里记录的一致",
    sourceRemove: "从清单移除",
    sourceRemoveHint:
      "推荐用「标记失效」，可逆，读者还能看到这条链接发生了什么。如果赛事资料里仍留着这个链接，下次保存该赛事时它会被重新登记。",
    sourceSync: "补登赛事资料里的源头",
    sourceSyncResult: "查了 {n} 场比赛，把资料里有、清单里没有的链接补上了。",
    sourceHealthTitle: "源头待处理",
    sourceHealthBody:
      "这些比赛的源头需要有人看一眼：有的链接从来没人核对过，有的连主办方自己的页面都没登记。",
    sourceNeedsFirstParty: "没有主办方源头",
    sourceNoSources: "一条都没登记",
    sourceFilterState: "状态",
    sourceFilterKind: "类型",
    sourceFilterContest: "赛事",
    sourceAllWithCount: "全部（{n}）",
    sourceCoverageForContest: "本场覆盖",
    sourceHealthEmpty: "没有待处理的赛事。",
    sourceSelectContest: "选择赛事…",
    sourceMarkCheckedAction: "记为已核对",
    sourceMarkBrokenAction: "标记失效",
    sourceClearBrokenAction: "取消失效",
    sourceRemoveConfirm: "确认从清单移除「{n}」？",
    sourceErrorForbidden: "需要管理员权限",
    sourceErrorHttpOnly: "只接受 http / https 链接",
    sourceErrorBadUrl: "链接格式不正确",
    sourceErrorContestNotFound: "赛事不存在",
    sourceErrorBadSlug: "赛事标识无效",
    sourceSearchPlaceholder: "搜赛事名、链接或名称",
    sourceTotal: "共 {n} 条",
    sourceEmpty: "没有符合条件的源头。",

    collectionClosingSoon: "即将截止",
    collectionAi: "AI / 数据科学",
    collectionCashPrizes: "现金奖金",
    collectionOnline: "线上赛事",
    collectionOpenToAll: "不限对象",
    collectionClosingSoonTitle: "即将截止的计算机竞赛",
    collectionClosingSoonIntro:
      "按 Asia/Shanghai 日历日计算，先看未来 14 天内还有明确截止节点的公开赛事；如果不足 3 场，就改为列出最近有截止节点的赛事，并如实标明当前窗口。",
    collectionAiTitle: "AI / 数据科学竞赛",
    collectionAiIntro:
      "聚焦 AI 与数据科学方向的公开计算机竞赛，按最近截止节点排序，方便安排报名、组队和备赛节奏。",
    collectionCashPrizesTitle: "有现金奖金的计算机竞赛",
    collectionCashPrizesIntro:
      "这里只列官网或奖项说明中写明结构化美元现金奖的公开赛事，按奖池从高到低排序，并汇总当前现金奖池。",
    collectionOnlineTitle: "线上计算机竞赛",
    collectionOnlineIntro:
      "无需到线下赛点、可以在线参加的公开计算机竞赛，按最近截止节点排序，适合跨校和跨地区参赛。",
    collectionOpenToAllTitle: "不限对象可参加的计算机竞赛",
    collectionOpenToAllIntro:
      "不要求特定学生证或学校身份的公开计算机竞赛，按最近截止节点排序，任何人符合官网规则即可关注报名。",
    collectionOpenDirectory: "在完整目录中筛选",
    collectionStatContests: "本专题赛事",
    collectionStatPrizePool: "现金奖池合计",
    collectionMore: "继续看其他专题",
    collectionEmptyTitle: "这个专题暂时没有赛事",
    collectionEmptyIntro: "公开目录里目前没有符合条件的赛事。",
    collectionEmptyBody: "可以先看完整赛事列表，或稍后再来。",
    collectionWindow14: "未来 14 天截止",
    collectionWindowSoonest: "最近有截止节点",
    collectionWindowFallbackNote:
      "未来 14 天内截止的赛事不足 3 场，因此这里改为列出最近有截止节点的赛事。",
    navSources: "数据来源",
    collectionsFooter: "专题",
    publicSourcesTitle: "数据来源与核对状态",
    publicSourcesIntro:
      "赛图的公开数据口径：每场公开赛事登记了哪些信息来源、链接类型是什么、上次人工核对是哪天，以及有多少条最近没有核对或已经失效。",
    publicSourcesScopeNote:
      "这里只展示公开且尚未结束的赛事与公开来源链接；隐藏赛事、后台备注、操作者账号与邮箱不会出现在此页。",
    publicSourcesKpiContests: "公开赛事",
    publicSourcesKpiVerified: "已人工核对赛事",
    publicSourcesKpiSources: "公开来源链接",
    publicSourcesKpiFirstParty: "主办方来源",
    publicSourcesKpiAggregator: "聚合站 / 第三方来源",
    publicSourcesKpiLatestVerified: "最近核对日期",
    publicSourcesKpiLatestUpdated: "最近目录更新",
    publicSourcesKindBreakdown: "按来源类型统计",
    publicSourcesListTitle: "公开赛事信息来源",
    publicSourcesFilterKind: "按类型筛选",
    publicSourcesFilterState: "按状态筛选",
    publicSourcesAllKinds: "全部类型",
    publicSourcesAllStates: "全部状态",
    publicSourcesEmpty: "没有符合筛选条件的公开来源。",
    publicSourcesMethodologyTitle: "口径与可信度",
    publicSourcesMethodologyBody:
      "主办方自己的页面优先；聚合站和第三方页面只是方便查看，不是权威信息。未人工核对过的链接始终显示为「未核对」，不会拿赛事更新时间冒充核对日期。发现遗漏或错误，可以投稿新比赛或查看关于页。",
    publicSourcesSubmitLink: "投稿新比赛",
    publicSourcesAboutLink: "关于赛图",
    publicSourcesNotRecorded: "暂无记录",
    publicSourcesContestLink: "赛事详情",

    navTeams: "组队",
    teamTitle: "组队",
    teamStudyTitle: "找备赛搭子",
    teamLead: "为这场比赛寻找队友。联系方式默认私密，仅在申请被接受后向对方开放。",
    teamStudyLead: "为这场比赛寻找备赛搭子。联系方式默认私密，仅在申请被接受后向对方开放。",
    teamBrowseAll: "浏览全部组队招募",
    teamSpotsLeft: "剩余名额",
    teamRoles: "需要角色",
    teamGoal: "目标",
    teamTimezone: "时区",
    teamCommitment: "投入时间",
    teamIntro: "简介",
    teamContact: "联系方式",
    teamContactChannel: "联系渠道",
    teamContactValue: "联系方式内容",
    teamContactPrivate: "联系方式默认私密，仅对招募发起人和已接受的申请人可见。",
    teamContactUnlocked: "联系方式已解锁",
    teamContactOwner: "发起人联系方式",
    teamContactApplicant: "申请人联系方式",
    teamPostCreate: "发布招募",
    teamPostCreateTitle: "发布组队招募",
    teamPostTitle: "标题",
    teamPostRoles: "需要的角色",
    teamPostSpots: "总名额",
    teamPostGoal: "目标",
    teamPostTimezone: "时区",
    teamPostCommitment: "投入时间",
    teamPostIntro: "介绍",
    teamPostSubmit: "发布招募",
    teamPostCreated: "招募已发布。",
    teamPostEmpty: "还没有组队招募。",
    teamPostedBy: "发布者",
    teamOwnPost: "我的招募",
    teamSignInToPost: "登录后即可发布组队招募。",
    teamSignInToApply: "登录后即可申请加入。",
    teamEndedNotice: "该赛事已结束，组队板仅可查看。",
    teamApply: "申请加入",
    teamApplyTitle: "申请加入队伍",
    teamApplyRole: "角色",
    teamApplyIntro: "简短介绍",
    teamApplyIntroPlaceholder: "你能为队伍带来什么",
    teamApplyContactNote: "你的联系方式默认私密：仅在申请待处理或已接受时向招募发起人展示，绝不会公开显示。",
    teamApplySubmit: "提交申请",
    teamAppliedStatus: "申请状态",
    teamApplyPending: "待处理",
    teamApplyAccepted: "已接受",
    teamApplyDeclined: "已拒绝",
    teamApplyWithdrawn: "已撤回",
    teamStatusOpen: "招募中",
    teamStatusFull: "已满员",
    teamStatusClosed: "已关闭",
    teamModeTeam: "组队",
    teamModeStudy: "找搭子",
    teamModeAll: "全部模式",
    teamGoalLearn: "学习",
    teamGoalPortfolio: "作品集",
    teamGoalAward: "冲奖",
    teamRoleAiMl: "AI / 机器学习",
    teamRoleAlgorithm: "算法",
    teamRoleBackend: "后端",
    teamRoleFrontend: "前端",
    teamRoleSecurity: "安全",
    teamRoleSystems: "系统",
    teamRoleDesign: "设计",
    teamRoleHardware: "硬件",
    teamRoleOther: "其他",
    teamReport: "举报",
    teamReportReason: "原因",
    teamReportDetail: "补充说明",
    teamReportDetailPlaceholder: "可选，供管理员审核参考",
    teamReportSubmit: "提交举报",
    teamReportSent: "举报已提交，等待管理员审核。",
    teamReportSignIn: "登录后即可举报。",
    reportReasonSpam: "垃圾广告",
    reportReasonHarassment: "骚扰辱骂",
    reportReasonScam: "诈骗",
    reportReasonOffTopic: "无关内容",
    reportReasonOther: "其他",
    contactWechat: "微信",
    contactDiscord: "Discord",
    contactTelegram: "Telegram",
    contactEmail: "邮箱",
    contactGithub: "GitHub",
    contactOther: "其他",
    commentTitle: "讨论",
    commentLead: "提问、分享规则与参赛经验，或留下有用资源。",
    commentEmpty: "还没有评论，来发起讨论吧。",
    commentSignIn: "登录后即可参与讨论。",
    commentPlaceholder: "写下评论（最多 1500 字）",
    commentTagLabel: "标签",
    commentTagAll: "全部",
    commentTagQuestion: "提问",
    commentTagRules: "规则",
    commentTagExperience: "经验",
    commentTagResource: "资源",
    commentPost: "发表评论",
    commentReply: "回复",
    commentReplyPlaceholder: "写下回复",
    commentCancel: "取消",
    commentHelpful: "有帮助",
    commentReport: "举报",
    commentDelete: "删除",
    commentPinned: "置顶",
    commentEndedNotice: "该赛事已结束，评论仅可查看。",
    commentReplyDepthHint: "回复仅支持一层。",
    teamsTitle: "组队大厅",
    teamsLead: "为即将开始的计算机竞赛寻找队友或备赛搭子。联系方式默认私密，仅在申请被接受后开放。",
    teamsTabBrowse: "浏览招募",
    teamsTabMine: "我的队伍与申请",
    teamsFilterContest: "赛事",
    teamsFilterRole: "角色",
    teamsFilterGoal: "目标",
    teamsFilterTimezone: "时区",
    teamsFilterMode: "模式",
    teamsFilterStatus: "状态",
    teamsAll: "全部",
    teamsFilterReset: "重置筛选",
    teamsEmpty: "没有符合筛选条件的组队招募。",
    teamsMineTitle: "我的队伍与申请",
    teamsMyPosts: "我发布的招募",
    teamsMyApplications: "我提交的申请",
    teamsNoPosts: "你还没有发布过组队招募。",
    teamsNoApplications: "你还没有申请过队伍。",
    teamsApplicants: "申请者",
    teamsNoApplicants: "还没有申请。",
    teamsAccept: "接受",
    teamsDecline: "拒绝",
    teamsWithdraw: "撤回",
    teamsMarkOpen: "重新开放",
    teamsMarkFull: "标记满员",
    teamsMarkClosed: "关闭",
    teamsDelete: "删除招募",
    teamsSignInTitle: "登录后管理我的队伍",
    teamsSignInBody: "登录后查看你发布的招募、提交的申请以及已解锁的联系方式。",
    teamsOwnerContact: "发起人联系方式",
    teamsApplicantContact: "申请人联系方式",
    teamsContactHidden: "你的申请被接受后，才会解锁发起人的联系方式。",
    teamsApplicantContactHidden: "申请被拒绝或撤回后，申请人联系方式隐藏。",
    teamsMyPostStatus: "状态",
    teamsHiddenNotice: "已被管理员隐藏",
    teamsPostedAt: "发布于",
    teamsViewContest: "查看赛事",
    teamsMatchCount: "条符合条件的招募",

    breadcrumb: "面包屑导航",
    timezoneNote: "日期按 Asia/Shanghai（UTC+8）日历；标注的时间如无特别说明也按此时区，最终以官网通知为准。",
    catalogUnavailableTitle: "赛事数据暂时不可用",
    catalogUnavailableBody: "刚才读取公开赛事数据失败，页面没有缓存这次错误。请稍后重试；如果持续出现，请稍后再打开本站。",
    catalogUnavailableRetry: "重新加载",
    catalogUnavailableHome: "返回首页",
    topicGuideTitle: "怎么用这个专题",
    topicGuideAudience: "适合谁",
    topicGuideDates: "日期怎么看",
    topicGuideRules: "规则与形式",
    topicGuideAdvice: "选择建议",
    topicDateRangeLabel: "专题内日期范围",
    topicNoFixedDate: "常设赛事没有固定开赛日",
    topicCategoriesTitle: "按类型看竞赛",
    topicYearsTitle: "按年份看赛程",
    topicPrev: "上一个专题",
    topicNext: "下一个专题",
    topicOpenCalendar: "打开年历",
    topicOpenDirectory: "打开完整赛事目录",
    topicYearTitle: "计算机竞赛年度赛程",
    topicYearIntro: "按 Asia/Shanghai 日历汇总这一年内有公开赛程节点的计算机竞赛，包含报名、初赛、分站、决赛与比赛周，方便按学期和月份规划。",
    topicYearWho: "适合按学年或自然年规划备赛的学生、教练和家长；不区分学校或年龄段，具体资格仍以各赛事官网规则为准。",
    topicYearDates: "日期取自公开赛程中的真实阶段，只列出有明确日期的非周期赛事；每个阶段都标明是报名、预选、分站、决赛还是比赛周，不做没有依据的推算。",
    topicYearRules: "同一赛事在同一年可能有多个阶段，卡片会列出该年度的真实日期；常设周赛没有单一开赛日，因此不按年份归档，可在“线上”和“在线常设”专题查看。",
    topicYearAdvice: "先看本月或下个月的报名截止，再安排长期训练；日期带“通常/预计”说明的条目请以官网通知为准，必要时回到完整年历确认。",
    categoryTopics: {
      oi: {
        label: "信奥",
        title: "信息学奥林匹克竞赛",
        intro: "面向中学阶段的信息学竞赛路径：CSP-J/S、NOIP 与 NOI 等公开赛事，按下一截止节点排序，方便按赛季规划。",
        who: "主要面向中学生与信息学教练；CSP-J/S 是入门台阶，NOIP 与省队选拔衔接，具体名额和报名资格以各省通知为准。",
        dates: "秋季通常从 CSP-J/S 第一轮开始，随后是 NOIP；日期以公开赛程中的报名、第一轮、第二轮和比赛周节点为准。",
        rules: "个人赛，CSP 第一轮为笔试、第二轮为上机；NOIP 与 NOI 纪律和评测规则由 CCF 当年章程规定。",
        advice: "刚入门先按 CSP-J 节奏准备，再根据 CSP-S 成绩决定是否冲 NOIP；所有名额与截止日都请回官网确认。",
      },
      algorithm: {
        label: "算法",
        title: "算法与程序设计竞赛",
        intro: "从高校组队赛到个人在线赛的算法竞赛专题，汇总 ICPC、CCPC、蓝桥杯、Kaggle 等公开赛事与报名日期。",
        who: "适合大学生、算法爱好者与准备竞赛保研/求职的同学；团队赛注意每校名额，个人赛可自由选择线上赛站。",
        dates: "秋季到冬季是区域赛和网络预选密集期，春季有总决赛与部分年度赛；卡片按下一个可行动截止节点排序。",
        rules: "ICPC/CCPC 通常三人一队、一台电脑、现场封榜；蓝桥杯分省赛与国赛；Kaggle 等线上赛按平台评测规则执行。",
        advice: "先确认自己是要攒区域赛名额、练限时编程还是做数据建模，再按日期选择；组队赛尽早确认学校名额和队友。",
      },
      ctf: {
        label: "安全",
        title: "网络安全与 CTF 竞赛",
        intro: "网络安全攻防与 CTF 方向公开赛事，包含注册、预选和决赛节点，按最近截止时间排列。",
        who: "适合高校安全社团、CTF 战队和个人学习者；部分赛事要求学校组队或单位报名，先看参赛资格说明。",
        dates: "高校赛事多集中在春夏，线上常设 CTF 日历全年可查；报名与比赛日期以公开节点为准。",
        rules: "常见为团队解题（Web、Pwn、Reverse、Crypto、Misc 等方向）或攻防对抗，具体赛制和公平竞赛条款以赛事章程为准。",
        advice: "先选一个主方向打基础，再用线上常设赛积累经验；报名前确认队伍人数、身份要求和是否允许跨校组队。",
      },
      systems: {
        label: "系统",
        title: "系统能力与底层技术竞赛",
        intro: "操作系统、数据库、编译与硬件系统方向的公开赛事，侧重工程实现和性能优化。",
        who: "适合计算机系统方向的高校学生与工程实践爱好者；部分赛道需要学校或团队报名并提交可运行作品。",
        dates: "赛程通常横跨数周或数月，包含报名、开发周期和评审/答辩节点；按公开日程查看各阶段。",
        rules: "多数为团队提交代码或系统作品，需遵守开源/提交规范与原创要求，具体评测环境以官网说明为准。",
        advice: "如果偏好长期工程实践，优先看截止日期较晚但需要作品交付的赛事；先确认是否允许使用开源组件和往年作品。",
      },
      dev: {
        label: "设计开发",
        title: "计算机设计与开发竞赛",
        intro: "面向应用设计、软件开发和作品赛的计算机竞赛专题，适合把课程项目或团队作品打磨成参赛作品。",
        who: "适合高校学生团队与设计开发爱好者；部分比赛按学校组织报名或限制作品主题，报名前查看对象要求。",
        dates: "报名和作品提交窗口通常较长，决赛/答辩集中在暑期或年末；卡片会标出最近的关键节点。",
        rules: "常见为团队提交作品、文档和演示，需遵守原创、版权与主题范围要求；不同赛道规则差异较大。",
        advice: "先确定主题和可展示的完成度，再倒排提交时间；如果时间有限，优先选择报名与提交窗口仍在开放且要求清晰的赛事。",
      },
      online: {
        label: "在线常设",
        title: "在线常设编程竞赛",
        intro: "没有单一决赛日的在线常设平台与系列赛：Codeforces、AtCoder、洛谷、牛客等，适合长期刷题和以赛代练。",
        who: "适合所有阶段的学习者，时间灵活、可跨地区参加；无需学校名额，水平和语言选择按各平台规则。",
        dates: "常设赛事没有固定开赛日，不按单一年份归档；请查看平台赛程或日历订阅获取下一场时间。",
        rules: "以各平台比赛规则为准，通常为个人在线作答并启用反作弊；评分和等级变化由平台计算。",
        advice: "把常设赛当作每周固定训练，再挑一两个有明确日期的目标赛事冲刺；不要用常设赛的开赛时间替代报名截止。",
      },
      ai: {
        label: "AI / 数据科学",
        title: "AI 与数据科学竞赛",
        intro: "面向 AI 应用、机器学习、数据建模与大模型方向的公开赛事，按截止日期排列，方便安排报名与准备。",
        who: "适合对 AI、数据分析和应用开发感兴趣的学习者与团队；有的赛事实行个人参赛，有的允许组队，先确认人数与身份限制。",
        dates: "很多赛事是数周到数月的线上赛或黑客松，报名、组队锁定和提交截止日期各不相同；卡片按最近可行动节点排序。",
        rules: "常见为线上数据集评测、开源项目提交或作品演示；需遵守数据使用、开源许可与原创规则，奖励可能是现金或非现金资源。",
        advice: "先看目标方向（算法、应用还是开源贡献）和时间投入，再比较截止日；数据类比赛留意时区（UTC/CST）和组队截止，勿把报名截止当成比赛开始。",
      },
    },
    collectionGuide: {
      closingSoon: {
        who: "适合正在找近期可报名赛事的学生和读者；页面同时保留周期赛事之外的公开截止节点。",
        dates: "以 Asia/Shanghai 日历计算未来 14 天内的可行动截止；不足 3 场时如实改为列出最近截止节点，不虚构窗口。",
        rules: "只统计报名、预选、分站、决赛等可行动节点的结束日期；常设周赛没有单一截止日，不会混入倒计时。",
        advice: "先处理 7 天内截止的报名，再按地点和组队要求筛选；点开详情核对官网通知后再提交。",
      },
      cashPrizes: {
        who: "适合关注现金奖励与奖金池的参赛者；仅展示写明结构化 USD 现金奖的公开赛事。",
        dates: "按奖池从高到低展示，并给出可行动截止日期；没有明确日期的常设赛事也可能因为奖金信息出现。",
        rules: "只采纳结构化现金奖字段，不把非现金资源、Token 或赞助权益算作现金；页面显示的是公开奖池合计，税费与发放以官网为准。",
        advice: "先确认奖金是否含多个赛道/名次以及是否需要现场参赛，再按截止日准备；不要把奖金池当成个人必然获得的金额。",
      },
      online: {
        who: "适合希望跨地区参加、无需固定线下考点的学习者；页面包含纯线上和部分混合赛信息的边界以数据字段为准。",
        dates: "按下一可行动截止节点排序；线上常设赛事没有单一日期，会显示为周期性。",
        rules: "线上赛仍需遵守身份、组队和反作弊规则；部分混合赛事的决赛可能转为线下，请以官网说明为准。",
        advice: "时间碎片化时优先选线上赛，并确认时区与截止时刻；需要线下决赛的赛事请额外预留行程。",
      },
      openToAll: {
        who: "适合不适用特定学生证或学校身份限制的参赛者；页面按公开受众字段筛选。",
        dates: "按下一可行动截止节点排序，方便先处理最近开放报名的赛事。",
        rules: "公开受众字段不等于没有年龄或地区限制；参赛前请核对官网完整规则和组队要求。",
        advice: "先确认自己对赛事主题和形式感兴趣，再核查截止日期与是否允许组队；不确定资格时直接以官网为准。",
      },
    },

    seo: {
      home: {
        title: "赛图 Contest Atlas · 计算机竞赛介绍与赛程",
        desc: "计算机竞赛的中英双语介绍与 2026–2027 赛程：覆盖算法、AI / 数据科学、安全与系统赛事，以及信奥、设计开发和在线常设，可筛选、可订阅日历。",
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
      archive: {
        title: "历史归档 · 赛图 Contest Atlas",
        desc: "已结束的非周期计算机竞赛归档，按年份与分类查看往届报名和比赛时间，作为新赛季参考。",
      },
      submit: {
        title: "投稿新比赛 · 赛图 Contest Atlas",
        desc: "无需 GitHub 账号，填写比赛中英文名、官网、分类、受众、报名与比赛日期，向赛图投稿新比赛。",
      },
      notFound: {
        title: "页面不存在 · 赛图 Contest Atlas",
        desc: "链接可能写错了，回首页或赛事列表。",
      },
      closingSoon: {
        title: "即将截止的计算机竞赛 · 赛图 Contest Atlas",
        desc: "按 Asia/Shanghai 日历查看未来 14 天内即将截止的公开计算机竞赛，按截止日期排序；如果不足 3 场则列出最近有截止节点的赛事。",
      },
      ai: {
        title: "AI / 数据科学竞赛 · 赛图 Contest Atlas",
        desc: "按截止日期查看公开的 AI 与数据科学计算机竞赛，包含报名与比赛时间、现金奖金与官网入口。",
      },
      cashPrizes: {
        title: "有现金奖金的计算机竞赛 · 赛图 Contest Atlas",
        desc: "汇总写明结构化现金奖金的公开计算机竞赛，按奖池从高到低排序并显示总现金奖池。",
      },
      online: {
        title: "线上计算机竞赛 · 赛图 Contest Atlas",
        desc: "按截止日期查看可以线上参加的公开计算机竞赛，适合跨地区参加并订阅赛程。",
      },
      openToAll: {
        title: "不限对象可参加的计算机竞赛 · 赛图 Contest Atlas",
        desc: "不要求学生证或特定学校身份的公开计算机竞赛，按截止日期排序，方便任何人查看报名时间。",
      },
      sources: {
        title: "数据来源与核对状态 · 赛图 Contest Atlas",
        desc: "查看赛图公开赛事的信息来源类型、主办方与第三方链接数量、人工核对状态与最近更新日期。",
      },
      teams: {
        title: "组队大厅 · 赛图 Contest Atlas",
        desc: "为计算机竞赛寻找队友或备赛搭子，按赛事、角色、目标、时区、模式与状态筛选；联系方式默认私密，仅在申请被接受后开放。",
      },
      account: {
        title: "账号 · 赛图 Contest Atlas",
        desc: "管理赛图账号的邮箱、密码、登录会话与个人数据导出。",
      },
      category: {
        title: "竞赛类型专题 · 赛图 Contest Atlas",
        desc: "按竞赛类型查看公开的计算机竞赛、参赛人群、日期与规则说明。",
      },
      year: {
        title: "年度竞赛专题 · 赛图 Contest Atlas",
        desc: "按年份查看公开的计算机竞赛赛程与报名节点，按 Asia/Shanghai 日历整理。",
      },
    },
  },
  en: {
    brand: "Contest Atlas",
    tagline:
      "Introductions and 2026–2027 schedules for computer contests across algorithms, AI & data science, security and systems, laid out in one place. Not a bracket, not a venue map.",
    navHome: "Home",
    navContests: "Contests",
    navCalendar: "Calendar",
    navArchive: "Archive",
    navSubmit: "Submit",
    navAbout: "About",
    navGithub: "GitHub repository",
    navContribute: "Contribute contest data",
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
    catAi: "AI & Data Science",
    audMiddle: "Secondary school",
    audCollege: "University",
    audOpen: "Open",
    teamIndividual: "Individual",
    teamTeam: "Team",
    venueOnline: "Online",
    venueOnsite: "On-site",
    sortStart: "Start date",
    sortDeadline: "Nearest DDL",
    sortPrize: "Highest prize",
    sortHot: "Popular",
    sortRelevance: "Relevance",
    prizeFilter: "Prize",
    prizeAnyCash: "Any cash prize",
    prize1k: "$1,000+",
    prize10k: "$10,000+",
    prize50k: "$50,000+",
    cashPrize: "Cash prize",
    prizePool: "Cash prize pool",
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
      "Contest Atlas keeps introductions and rough calendars for the computer contests students in China actually meet: algorithms, AI & data science, security, systems, olympiad, design and software, and the weekly online series. Precise dates stay precise. Month-only habits are labeled as habits.",
    aboutCommunityTitle: "Open source & community",
    aboutCommunityBody:
      "Contest Atlas is open source, and contest data lives in reviewable JSON files in the repository. If something is missing or wrong, submit it here, open an issue, or contribute data on GitHub.",
    aboutArchiveLink: "Browse the archive",
    aboutSubmitLink: "Submit a contest",
    aboutGithubStar: "GitHub repository · Star / contribute data",
    sourcesTitle: "Where the dates come from",
    statusTitle: "How status is decided",
    statusBody:
      "Registration open: today sits inside a registration window. In progress: today sits inside a qualifier, regional, final, or season window. Coming up: a later node exists, and today is outside it. Season over: every listed node is in the past. Recurring: weekly or monthly, with no single final day.",
    archiveTitle: "Archive",
    archiveLead: "Finished non-recurring contests, kept as a reference for past schedules and registration windows.",
    archiveEmpty: "No ended contests match these filters.",
    archiveYear: "Year",
    archiveAllYears: "All years",
    archivePastHint: "Past dates are for reference only. Registration and start times follow the official notice.",
    submitTitle: "Submit a contest",
    submitLead:
      "Missing a contest? No GitHub account needed — fill in the fields below and it enters the moderation queue. An operator checks the official site and promotes it in one click.",
    submitNameZh: "Chinese name",
    submitNameEn: "English name",
    submitOfficialUrl: "Official URL",
    submitCategory: "Category",
    submitAudience: "Audience",
    submitRegStart: "Registration opens",
    submitRegEnd: "Registration closes",
    submitContestStart: "Contest starts",
    submitContestEnd: "Contest ends",
    submitSummaryZh: "Summary (Chinese)",
    submitSummaryEn: "Summary (English)",
    submitSourceUrl: "Source URL",
    submitContact: "How to reach you (optional)",
    submitContactHint: "Leave a contact only if you want a reply. The submission works either way.",
    submitButton: "Submit contest",
    submitWorking: "Submitting",
    submitSent: "Submission received — thank you.",
    submitSentBody: "An operator will check the official site; once promoted it appears in the contest list.",
    submitFailed: "Could not submit. Check the required fields and try again.",
    submitRequiredHint: "Fields marked * are required; dates use YYYY-MM-DD.",
    submitSourceHint: "The official page or organizer notice with the schedule.",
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
    calendarPrevYear: "Previous year",
    calendarNextYear: "Next year",
    calendarDayEventsOne: "1 event",
    calendarDayEventsMany: "{n} events",
    lastUpdated: "Record last updated",
    updatedUnknown: "Update time unknown",
    subscribeTitle: "Subscribe",
    subscribeBody: "Once subscribed, date changes sync to your calendar on their own — no re-downloading.",
    subscribeAll: "Subscribe to all dates",
    subscribeMonth: "This month only",
    downloadIcs: "Download .ics",
    subscribeBarTitle: "Subscribe to all deadlines",
    subscribeBarBody: "Add the live schedule to your calendar in one click; date corrections sync automatically.",
    subscribeViewCalendar: "Open calendar",
    calendarGoogle: "Google Calendar",
    calendarApple: "Apple / iPhone",
    calendarOutlook: "Outlook",
    calendarCopyLink: "Copy link",
    calendarCopied: "Copied",
    calendarCopyFailed: "Copy failed. Please try again.",
    icsDownloadFailed: "Calendar download failed. Please try again.",
    icsDownloadRetry: "Retry",
    starInvite: "Your calendar is ready. If Contest Atlas helps, consider starring it on GitHub.",
    starInviteLink: "Star on GitHub",
    starInviteDismiss: "Dismiss Star invitation",
    addGoogleCalendar: "Add to Google Calendar",
    appleOutlookIcs: "Apple / Outlook (.ics)",
    kpiActive: "Active contests",
    kpiOpen: "Open for registration",
    kpiClosing7: "Closing in 7 days",
    kpiPrize: "Total cash prize",
    qfOnline: "Online",
    qfPrize10k: "$10K+ prize",
    qfCash: "Cash prize",
    qfClosing7: "Closes in 7 days",
    qfOpen: "No student ID",
    qfAi: "AI & Data",
    qfSaved: "Saved",
    closingThisWeek: "Closing this week",
    closingInTwoWeeks: "Closing in 14 days",
    closingUpcoming: "Upcoming deadlines",
    closingNone: "No dated deadlines coming up.",
    daysLeftToday: "Ends today",
    dayLeftOne: "1 day left",
    daysLeftMany: "{n} days left",
    closingVenueOnline: "Online",
    closingVenueOnsite: "In-person",
    closingVenueHybrid: "Hybrid",
    confirm: "Confirm on the official site",
    also: "Also",
    signIn: "Sign in",
    signUp: "Create account",
    signOut: "Sign out",
    signingOut: "Signing out…",
    navSaved: "Saved",
    navAccount: "Account",
    navAdmin: "Admin",
    save: "Save",
    saved: "Saved",
    saveLocked: "Sign in to save",
    guestBannerTitle: "Sign in to sync across devices",
    guestBannerBody:
      "Your saved list works on this device without an account. Sign in to sync it across devices and unlock a live personal ICS feed URL plus automated deadline reminders.",
    loginTitle: "Sign in",
    loginLead: "Saves and private notes follow the account. Sign in with your email and password.",
    registerTitle: "Create account",
    email: "Email",
    password: "Password",
    displayName: "Name",
    continueWith: "Continue with",
    authError: "That didn't work. Check the email and password, or try again.",
    loginInvalidEmail: "Enter a complete email address.",
    alreadyIn: "You're already signed in",
    goAccount: "Go to account",
    forgotTitle: "Forgot password",
    forgotLead: "Enter the email you signed up with and we will send a reset link.",
    forgotSubmit: "Send reset link",
    forgotSent: "If that address has an account, a reset link is on its way.",
    forgotNoMail:
      "Nothing yet? This site has no mail service wired up, so no email actually went out. During development, set ATLAS_MAIL_LOG_TOKEN=1 on the server process and the reset link will be printed to its log.",
    forgotNoMailNotice:
      "This site has no password-recovery email service configured, so reset emails cannot be sent. Contact the site maintainer (see the footer or the GitHub repository) to reset your password.",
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
    passwordHint: "Password must be at least 8 characters.",
    authBrandTitle: "One account, every contest",
    authBrandLead: "Keep saved contests, private notes, teammates and reminders in one place.",
    loginValueSync: "Sync saved contests across devices with a live personal ICS feed",
    loginValueTeams: "Find teammates or a study buddy for a single contest",
    loginValuePrivacy: "Contacts stay private and reminders go only where you choose",
    loginFootnote: "Passwords are hashed and never shown to anyone. After signing in you can change it or sign out other devices from Account.",
    showPassword: "Show password",
    hidePassword: "Hide password",
    passwordStrengthLabel: "Password strength",
    strengthTooWeak: "Too weak",
    strengthWeak: "Weak",
    strengthFair: "Fair",
    strengthGood: "Good",
    strengthStrong: "Strong",
    checkMinLength: "At least 8 characters",
    checkLetter: "Contains a letter",
    checkNumber: "Contains a number",
    checkMixedOrSymbol: "Mixed case or a symbol",
    checkNotCommon: "Not a common password, and not your email",
    confirmMismatch: "The two passwords do not match.",
    passwordTooShort: "Password must be at least 8 characters.",
    passwordTooLong: "Password is too long.",
    passwordTooCommon: "That password is too common. Choose something harder to guess.",
    passwordContainsEmail: "Password must not match your email address or its local part.",
    authInvalidCredentials: "Incorrect email or password.",
    authTooManyAttempts: "Too many attempts. Try again in {n}s.",
    authSignUpFailed: "Could not create the account. If you already registered, sign in instead.",
    actionFailed: "That did not work. Please try again.",
    formSaveFailed: "Could not save. Please try again.",
    saveEmail: "Update email",
    savePassword: "Update password",
    saveChanges: "Save changes",
    cancelEdit: "Cancel edit",
    edit: "Edit",
    saveEmailFailed: "Could not update email. Please try again.",
    savePasswordFailed: "Could not update password. Please try again.",
    accountExportFailed: "Could not export. Please try again.",
    accountDeleteFailed: "Could not delete the account. Please try again.",
    viewAllWithCount: "View all ({n})",
    saving: "Saving…",
    savedTitle: "Saved contests",
    savedEmpty: "Nothing saved yet",
    savedEmptyBody: "Save a contest from its card, then come back here.",
    exportTitle: "Export & import",
    exportBody:
      "Take your saved list into a calendar or a data file. Importing on a new device merges — it never overwrites.",
    exportIcs: "Download .ics",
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

    trustVerified: "Verified",
    trustVerifiedOn: "Checked against the official site on {n}",
    trustUnverified: "Not checked by hand",
    trustStale: "May be out of date",
    trustStaleBody: "This schedule has not been updated in {n} days. Check the official site before relying on it.",
    trustUnknown: "Update time unknown",
    trustUnknownBody: "This record has never been verified. Check the official site before registering.",

    remindersTitle: "Closing soon",
    remindersBody: "Registration deadlines and start dates inside your lead time, pulled from the schedule.",
    remindersEmpty: "Nothing needs your attention in this window.",
    remindersOff: "Reminders are off",
    reminderSettings: "Reminder settings",
    reminderEnabled: "Show closing-soon deadlines on the site",
    reminderLeadDays: "Lead time (days)",
    reminderFavoritesOnly: "Only contests I saved",
    reminderEmailDigest: "Also email me a digest",
    reminderSendNow: "Email the digest to me",
    reminderSent: "Digest sent",
    reminderNoMail: "This deployment has no mail provider, so digests cannot be sent. On-site reminders are unaffected.",
    reminderNothingToSay: "Nothing to report in this window, so no mail was sent.",
    reminderRegistration: "Sign-up closes",
    reminderStart: "Starts",
    reminderFeed: "Subscribe to notices (RSS)",
    webhookTitle: "Deadline webhook",
    webhookBody: "Besides on-site reminders, push approaching deadlines to your own webhook, Bark, Feishu, or Telegram.",
    webhookChannel: "Channel",
    webhookUrl: "Webhook / bot URL",
    webhookUrlHint: "Public https only; private, loopback, and non-http(s) addresses are refused.",
    webhookTelegramChatId: "Telegram chat id",
    webhookSave: "Save webhook settings",
    webhookSaved: "Webhook settings saved",
    webhookTest: "Send test push",
    webhookTestOk: "Test push sent",
    webhookTestNoConfig: "Enter and save a webhook URL first.",
    webhookTestFailed: "Test push failed. Check the URL and channel.",
    webhookChannelGeneric: "Generic JSON",
    webhookChannelBark: "Bark",
    webhookChannelFeishu: "Feishu bot",
    webhookChannelTelegram: "Telegram Bot",
    icsTokenTitle: "Personal favorites calendar",
    icsTokenBody: "Generate a calendar subscription URL that contains only your saved contests. Rotate or revoke it any time.",
    icsTokenGenerate: "Generate feed URL",
    icsTokenRotate: "Rotate feed URL",
    icsTokenRevoke: "Revoke feed URL",
    icsTokenCurrentPrefix: "Current token: {n}",
    icsTokenCreated: "Created {n}",
    icsTokenUrlLabel: "Feed URL (shown once — copy it now)",
    icsTokenCopy: "Copy URL",
    icsTokenCopied: "Copied",
    icsTokenRotateWarn: "Rotating invalidates the old URL immediately.",
    icsTokenError: "That did not work. Please try again.",

    accountEmail: "Email",
    accountChangeEmail: "Change email",
    accountEmailUpdated: "Email updated",
    accountPassword: "Password",
    accountChangePassword: "Change password",
    accountSetPassword: "Set a password",
    accountSetPasswordBody: "This account was created through a third-party sign-in and has no password yet. Setting one lets you recover access yourself if you forget it.",
    accountPasswordUpdated: "Password updated, and your other sessions were signed out",
    accountCurrentPassword: "Current password",
    accountNewPassword: "New password",
    accountJoined: "Joined",
    accountDataCount: "{n} records in total (saved contests, private notes, submitted corrections)",
    accountExportTitle: "Export my data",
    accountExportBody: "Download everything this account holds here: saved contests (with full schedules), private notes, reminder preferences and the corrections you submitted. Password hashes, session records, IP addresses and agent tokens are not included — those are credentials or operator data.",
    accountExportData: "Download my data",
    accountExported: "Data downloaded",
    accountDangerTitle: "Delete account",
    accountDangerBody: "This deletes the account along with every saved contest, private note and reminder preference. It cannot be undone.",
    accountDeleteConfirm: "Type this account\u2019s email address to confirm",
    accountDelete: "Permanently delete my account",
    accountDeleted: "Account deleted",
    accountNoMailNotice: "This deployment has no mail provider, so “forgot password” emails cannot be delivered. If you are signed in, set or change your password above instead.",
    accountSecurityTitle: "Security overview",
    accountEmailVerified: "Email verified",
    accountEmailUnverified: "Email not verified",
    accountPasswordSet: "Password set",
    accountPasswordNotSet: "No password set",
    accountActiveSessions: "Active sessions",
    accountLastSignIn: "Last sign-in",
    accountNeverSignedIn: "Never",
    accountSessionsTitle: "Active devices & sessions",
    accountSessionsBody: "Devices currently signed in to this account. Revoking a session signs that device out immediately.",
    accountThisDevice: "This device",
    accountSessionSignedIn: "Signed in",
    accountSessionExpires: "Expires",
    accountSessionUnknownDevice: "Unknown device",
    accountSessionRevoke: "Revoke",
    accountSessionsRevokeOthers: "Sign out all other devices",
    accountSessionRevoked: "Session revoked.",
    accountSessionsRevoked: "Other devices signed out.",

    feedbackTitle: "Corrections and feedback",
    feedbackBody: "Found a wrong date or description? Write it here and the operator will see it.",
    feedbackBodyPlaceholder: "Which field is wrong? What is the correct value? Where did you see it?",
    feedbackKind: "Kind",
    feedbackContact: "How to reach you (optional)",
    feedbackContactHint: "Leave a contact only if you want a reply. The report works either way.",
    feedbackSubmit: "Send",
    feedbackSent: "Received — thank you.",
    feedbackSendFailed: "Could not send. Please try again.",
    feedbackWrongDate: "Wrong date?",
    feedbackOnContest: "About this contest",

    noticePinned: "Pinned",
    noticeActive: "Live",
    noticeExpires: "Expires",
    noticeSeverity: "Severity",
    noticeSeverityInfo: "Info",
    noticeSeverityWarning: "Warning",
    noticeSeverityCritical: "Critical",
    noticeExpiredBadge: "Expired",

    sourceOfficial: "Official",
    sourceRegistration: "Registration",
    sourceSchedule: "Schedule",
    sourceRules: "Rules",
    sourceResults: "Results",
    sourceArchive: "Archive",
    sourceAggregator: "Third-party aggregator",
    sourceOther: "Unclassified",
    sourceChecked: "Checked",
    sourceUnchecked: "Not checked",
    sourceStale: "Not checked lately",
    sourceBroken: "Broken",
    sourceFirstParty: "Organizer",
    sourceThirdParty: "Third party",
    sourceCheckedOn: "Checked on",
    sourceKindHint:
      "A third-party source is not authoritative. Dates come from the organizer's own page; an aggregator is just easier to read.",

    sourcesAdminTitle: "Information sources",
    sourcesAdminBody:
      "Every date here should trace back to a specific page. This records who published each link, when a human last opened it, and whether it still works.",
    sourceAdd: "Add source",
    sourceKind: "Kind",
    sourceUrl: "URL",
    sourceLabelZh: "Chinese label",
    sourceLabelEn: "English label",
    sourceNoteZh: "Chinese note",
    sourceNoteEn: "English note",
    sourceSortOrder: "Order",
    sourceMarkBroken: "Mark as broken (site moved, 404)",
    sourceMarkChecked: "I just opened this link and it still says what we recorded",
    sourceRemove: "Remove from the list",
    sourceRemoveHint:
      "Marking it broken is reversible and is the recommended route. If the contest entry still lists this link, saving that contest will register it again.",
    sourceSync: "Register the sources in the catalog",
    sourceSyncResult: "Checked {n} contests and registered the links the catalog had but the list did not.",
    sourceHealthTitle: "Sources needing attention",
    sourceHealthBody:
      "These contests need somebody to look: some links have never been opened, and some have no page from the organizers at all.",
    sourceNeedsFirstParty: "No organizer source",
    sourceNoSources: "None registered",
    sourceFilterState: "State",
    sourceFilterKind: "Kind",
    sourceFilterContest: "Contest",
    sourceAllWithCount: "All ({n})",
    sourceCoverageForContest: "Coverage for this contest",
    sourceHealthEmpty: "No contests need attention.",
    sourceSelectContest: "Select a contest…",
    sourceMarkCheckedAction: "Mark as checked",
    sourceMarkBrokenAction: "Mark as broken",
    sourceClearBrokenAction: "Clear broken flag",
    sourceRemoveConfirm: "Remove “{n}” from the source list?",
    sourceErrorForbidden: "Admin permission required",
    sourceErrorHttpOnly: "Only http / https links are allowed",
    sourceErrorBadUrl: "Not a valid URL",
    sourceErrorContestNotFound: "Contest not found",
    sourceErrorBadSlug: "Invalid contest slug",
    sourceSearchPlaceholder: "Search contest, URL or label",
    sourceTotal: "{n} total",
    sourceEmpty: "No sources match these filters.",

    collectionClosingSoon: "Closing soon",
    collectionAi: "AI & data science",
    collectionCashPrizes: "Cash prizes",
    collectionOnline: "Online contests",
    collectionOpenToAll: "Open to all",
    collectionClosingSoonTitle: "Computer contests closing soon",
    collectionClosingSoonIntro:
      "Public contests with an actionable deadline inside the next 14 days, counted on the Asia/Shanghai calendar. If fewer than 3 fall in that window, the page honestly switches to the soonest actionable deadlines.",
    collectionAiTitle: "AI & data science contests",
    collectionAiIntro:
      "Public computer contests focused on AI and data science, ordered by their next actionable deadline so registration and preparation fit together.",
    collectionCashPrizesTitle: "Computer contests with cash prizes",
    collectionCashPrizesIntro:
      "Only public contests with a structured USD cash prize stated in the awards, sorted highest prize pool first, with the combined pool shown above.",
    collectionOnlineTitle: "Online computer contests",
    collectionOnlineIntro:
      "Public computer contests you can join online without travelling to a venue, ordered by their next actionable deadline.",
    collectionOpenToAllTitle: "Computer contests open to all",
    collectionOpenToAllIntro:
      "Public computer contests that do not require a specific student ID or school affiliation, ordered by their next actionable deadline.",
    collectionOpenDirectory: "Open in full directory",
    collectionStatContests: "Contests in this collection",
    collectionStatPrizePool: "Total cash prize pool",
    collectionMore: "More collections",
    collectionEmptyTitle: "Nothing in this collection yet",
    collectionEmptyIntro: "No public contest currently matches this collection.",
    collectionEmptyBody: "Browse the full contest directory or check back later.",
    collectionWindow14: "Closing in the next 14 days",
    collectionWindowSoonest: "Soonest actionable deadlines",
    collectionWindowFallbackNote:
      "Fewer than 3 contests close in the next 14 days, so this page lists the soonest actionable deadlines instead.",
    navSources: "Sources",
    collectionsFooter: "Collections",
    publicSourcesTitle: "Data sources & freshness",
    publicSourcesIntro:
      "How Contest Atlas sources its public dates: which links are registered for every public contest, what kind each source is, when a human last checked it, and how many links are overdue or broken.",
    publicSourcesScopeNote:
      "Only public, non-ended contests and public source links appear here. Hidden contests, admin notes, operator accounts and emails never appear on this page.",
    publicSourcesKpiContests: "Public contests tracked",
    publicSourcesKpiVerified: "Human-verified contests",
    publicSourcesKpiSources: "Public source links",
    publicSourcesKpiFirstParty: "First-party sources",
    publicSourcesKpiAggregator: "Aggregators / third-party",
    publicSourcesKpiLatestVerified: "Latest verification",
    publicSourcesKpiLatestUpdated: "Latest catalog update",
    publicSourcesKindBreakdown: "Sources by kind",
    publicSourcesListTitle: "Public contest sources",
    publicSourcesFilterKind: "Filter by kind",
    publicSourcesFilterState: "Filter by state",
    publicSourcesAllKinds: "All kinds",
    publicSourcesAllStates: "All states",
    publicSourcesEmpty: "No public sources match these filters.",
    publicSourcesMethodologyTitle: "Methodology & trust",
    publicSourcesMethodologyBody:
      "Organizer pages come first; aggregators and third-party pages are convenient but not authoritative. A link nobody has checked always reads Not checked — a contest update time never stands in for a check date. Found a gap or mistake? Submit a contest or read the about page.",
    publicSourcesSubmitLink: "Submit a contest",
    publicSourcesAboutLink: "About Contest Atlas",
    publicSourcesNotRecorded: "Not recorded",
    publicSourcesContestLink: "Contest page",

    navTeams: "Teams",
    teamTitle: "Team Up",
    teamStudyTitle: "Study buddy",
    teamLead: "Find teammates for this contest. Contact details stay private until an application is accepted.",
    teamStudyLead: "Find a study buddy preparing for this contest. Contact details stay private until an application is accepted.",
    teamBrowseAll: "Browse all team-up posts",
    teamSpotsLeft: "Open spots",
    teamRoles: "Roles needed",
    teamGoal: "Goal",
    teamTimezone: "Timezone",
    teamCommitment: "Commitment",
    teamIntro: "Intro",
    teamContact: "Contact",
    teamContactChannel: "Contact channel",
    teamContactValue: "Contact detail",
    teamContactPrivate: "Contact details are private and are shared only with the owner and accepted applicants.",
    teamContactUnlocked: "Contact unlocked",
    teamContactOwner: "Owner contact",
    teamContactApplicant: "Applicant contact",
    teamPostCreate: "Create a post",
    teamPostCreateTitle: "Create a team-up post",
    teamPostTitle: "Title",
    teamPostRoles: "Roles needed",
    teamPostSpots: "Total spots",
    teamPostGoal: "Goal",
    teamPostTimezone: "Timezone",
    teamPostCommitment: "Commitment",
    teamPostIntro: "Introduction",
    teamPostSubmit: "Publish post",
    teamPostCreated: "Post published.",
    teamPostEmpty: "No team-up posts yet.",
    teamPostedBy: "Posted by",
    teamOwnPost: "Your post",
    teamSignInToPost: "Sign in to create a team-up post.",
    teamSignInToApply: "Sign in to apply.",
    teamEndedNotice: "This contest has ended. The team board is read-only.",
    teamApply: "Apply",
    teamApplyTitle: "Apply to join",
    teamApplyRole: "Role",
    teamApplyIntro: "Short intro",
    teamApplyIntroPlaceholder: "What you bring to the team",
    teamApplyContactNote: "Your contact detail is private: the team owner sees it while your application is pending or accepted, and it is never shown publicly.",
    teamApplySubmit: "Send application",
    teamAppliedStatus: "Application",
    teamApplyPending: "Pending",
    teamApplyAccepted: "Accepted",
    teamApplyDeclined: "Declined",
    teamApplyWithdrawn: "Withdrawn",
    teamStatusOpen: "Open",
    teamStatusFull: "Full",
    teamStatusClosed: "Closed",
    teamModeTeam: "Team",
    teamModeStudy: "Study buddy",
    teamModeAll: "All modes",
    teamGoalLearn: "Learn",
    teamGoalPortfolio: "Portfolio",
    teamGoalAward: "Award",
    teamRoleAiMl: "AI / ML",
    teamRoleAlgorithm: "Algorithm",
    teamRoleBackend: "Backend",
    teamRoleFrontend: "Frontend",
    teamRoleSecurity: "Security",
    teamRoleSystems: "Systems",
    teamRoleDesign: "Design",
    teamRoleHardware: "Hardware",
    teamRoleOther: "Other",
    teamReport: "Report",
    teamReportReason: "Reason",
    teamReportDetail: "Details",
    teamReportDetailPlaceholder: "Optional details for moderators",
    teamReportSubmit: "Submit report",
    teamReportSent: "Report submitted for review.",
    teamReportSignIn: "Sign in to report.",
    reportReasonSpam: "Spam",
    reportReasonHarassment: "Harassment",
    reportReasonScam: "Scam",
    reportReasonOffTopic: "Off topic",
    reportReasonOther: "Other",
    contactWechat: "WeChat",
    contactDiscord: "Discord",
    contactTelegram: "Telegram",
    contactEmail: "Email",
    contactGithub: "GitHub",
    contactOther: "Other",
    commentTitle: "Discussion",
    commentLead: "Ask questions, share rules and experience, or leave a useful resource.",
    commentEmpty: "No comments yet. Start the discussion.",
    commentSignIn: "Sign in to join the discussion.",
    commentPlaceholder: "Write a comment (max 1500 characters)",
    commentTagLabel: "Tag",
    commentTagAll: "All",
    commentTagQuestion: "Question",
    commentTagRules: "Rules",
    commentTagExperience: "Experience",
    commentTagResource: "Resource",
    commentPost: "Post comment",
    commentReply: "Reply",
    commentReplyPlaceholder: "Write a reply",
    commentCancel: "Cancel",
    commentHelpful: "Helpful",
    commentReport: "Report",
    commentDelete: "Delete",
    commentPinned: "Pinned",
    commentEndedNotice: "This contest has ended. Comments are read-only.",
    commentReplyDepthHint: "Replies are one level deep.",
    teamsTitle: "Team Up Board",
    teamsLead: "Find teammates or a study buddy for upcoming computer contests. Contact details are private until an application is accepted.",
    teamsTabBrowse: "Browse",
    teamsTabMine: "My Teams & Applications",
    teamsFilterContest: "Contest",
    teamsFilterRole: "Role",
    teamsFilterGoal: "Goal",
    teamsFilterTimezone: "Timezone",
    teamsFilterMode: "Mode",
    teamsFilterStatus: "Status",
    teamsAll: "All",
    teamsFilterReset: "Reset filters",
    teamsEmpty: "No team-up posts match these filters.",
    teamsMineTitle: "My Teams & Applications",
    teamsMyPosts: "My posts",
    teamsMyApplications: "My applications",
    teamsNoPosts: "You have not posted a team-up yet.",
    teamsNoApplications: "You have not applied to any team yet.",
    teamsApplicants: "Applicants",
    teamsNoApplicants: "No applications yet.",
    teamsAccept: "Accept",
    teamsDecline: "Decline",
    teamsWithdraw: "Withdraw",
    teamsMarkOpen: "Reopen",
    teamsMarkFull: "Mark full",
    teamsMarkClosed: "Close",
    teamsDelete: "Delete post",
    teamsSignInTitle: "Sign in to manage your teams",
    teamsSignInBody: "Sign in to see your posts, applications, and unlocked contacts.",
    teamsOwnerContact: "Owner contact",
    teamsApplicantContact: "Applicant contact",
    teamsContactHidden: "Owner contact unlocks after your application is accepted.",
    teamsApplicantContactHidden: "Applicant contact is hidden after a decline or withdrawal.",
    teamsMyPostStatus: "Status",
    teamsHiddenNotice: "Hidden by moderation",
    teamsPostedAt: "Posted",
    teamsViewContest: "View contest",
    teamsMatchCount: "matching posts",

    breadcrumb: "Breadcrumb",
    timezoneNote: "Dates follow the Asia/Shanghai (UTC+8) calendar; clock times use that timezone unless stated otherwise. The official notice is final.",
    catalogUnavailableTitle: "Contest data is temporarily unavailable",
    catalogUnavailableBody: "Reading the public contest data failed just now, and this error was not cached. Please retry shortly; if it keeps happening, come back in a little while.",
    catalogUnavailableRetry: "Reload",
    catalogUnavailableHome: "Back to home",
    topicGuideTitle: "How to use this topic",
    topicGuideAudience: "Who it is for",
    topicGuideDates: "How to read the dates",
    topicGuideRules: "Rules & format",
    topicGuideAdvice: "How to choose",
    topicDateRangeLabel: "Date range in this topic",
    topicNoFixedDate: "Standing series have no single start date",
    topicCategoriesTitle: "Browse by category",
    topicYearsTitle: "Browse by year",
    topicPrev: "Previous topic",
    topicNext: "Next topic",
    topicOpenCalendar: "Open the calendar",
    topicOpenDirectory: "Open the full contest directory",
    topicYearTitle: "computer contest calendar",
    topicYearIntro: "Public computer contests with dated schedule nodes in this calendar year, counted on the Asia/Shanghai calendar across registration, qualifiers, regionals, finals and contest weeks.",
    topicYearWho: "For students, coaches and parents planning by school year or calendar year; eligibility still follows each contest's official rules.",
    topicYearDates: "Dates come from real published season phases. Only non-recurring contests with explicit dates are included, and each phase says whether it is registration, a qualifier, a regional, a final or a contest week.",
    topicYearRules: "One contest can have several phases in the same year; its card lists the actual dates in that year. Standing online series have no single start date and are not filed under a year; use the Online and standing-series topics instead.",
    topicYearAdvice: "Start with the next registration deadline, then plan longer preparation. Entries described as typical or estimated still defer to the official notice; check the full calendar when in doubt.",
    categoryTopics: {
      oi: {
        label: "Olympiad",
        title: "Informatics olympiad contests",
        intro: "The secondary-school informatics path, including CSP-J/S, NOIP and NOI, ordered by the next actionable deadline so a season is easy to plan.",
        who: "Mainly secondary-school students and informatics coaches. CSP-J/S is the entry step, NOIP leads toward provincial teams, and quotas follow each province's notice.",
        dates: "The autumn usually starts with CSP-J/S round one and continues to NOIP; dates follow the registration, round-one, round-two and contest-week nodes in the public schedule.",
        rules: "Individual contests. CSP round one is a written paper and round two is on a computer; NOIP and NOI rules come from that year's CCF regulations.",
        advice: "Start with the CSP-J pace if you are new, then use CSP-S results to decide whether to aim for NOIP. Confirm quotas and deadlines on the official site.",
      },
      algorithm: {
        label: "Algorithms",
        title: "Algorithm & programming contests",
        intro: "Algorithm contests from collegiate team events to individual online rounds, covering ICPC, CCPC, Lanqiao Cup, Kaggle and other public competitions with dates.",
        who: "For university students, algorithm enthusiasts and readers preparing for contests or interviews. Team events have school seat caps; individual online rounds are more flexible.",
        dates: "Autumn through winter is dense with regionals and online qualifiers; spring has finals and some annual events. Cards sort by the next actionable deadline.",
        rules: "ICPC and CCPC usually use three-person teams on one computer with a frozen scoreboard; Lanqiao has provincial and national rounds; online platforms follow their own judging rules.",
        advice: "Decide whether you want a regional seat, timed programming practice or data modelling, then pick by date. For team events confirm school quotas and teammates early.",
      },
      ctf: {
        label: "Security",
        title: "Cybersecurity & CTF contests",
        intro: "Public security and CTF competitions with registration, qualifier and final nodes, ordered by the nearest deadline.",
        who: "For university security clubs, CTF teams and individual learners. Some events require school teams or institutional registration, so check eligibility first.",
        dates: "University events often cluster in spring and summer, while standing CTF calendars run year-round. Registration and contest dates follow the published nodes.",
        rules: "Common formats are team jeopardy across web, pwn, reverse, crypto and misc, or attack-defence; the event charter controls format and fair-play rules.",
        advice: "Pick one main track to build fundamentals, then use standing online events for practice. Confirm team size, identity rules and cross-school eligibility before registering.",
      },
      systems: {
        label: "Systems",
        title: "Systems & low-level engineering contests",
        intro: "Public contests in operating systems, databases, compilers and hardware systems, focused on implementation and performance engineering.",
        who: "For university students and engineering enthusiasts interested in computer systems. Some tracks require school or team registration and a runnable deliverable.",
        dates: "Schedules often span weeks or months, with registration, development and review/demo nodes. Use the published schedule to plan each stage.",
        rules: "Most tracks ask teams to submit code or a system project and follow originality and submission rules; check the official judging environment.",
        advice: "If you prefer long-form engineering, favour contests with a later deadline but a real deliverable. First check whether open-source components or previous work are allowed.",
      },
      dev: {
        label: "Build & design",
        title: "Computing design & development contests",
        intro: "Application design, software development and project competitions for turning coursework or team projects into a polished entry.",
        who: "For university student teams and design/development enthusiasts. Some contests register through schools or restrict themes, so read the audience rules.",
        dates: "Registration and submission windows are often long, with finals or demos in summer or late in the year. Cards show the nearest key node.",
        rules: "Typical entries are a team project with documentation and a demo, subject to originality, copyright and theme rules; tracks differ significantly.",
        advice: "Choose a theme and a realistic demo scope first, then work backward from the submission date. When time is short, prefer a contest whose window is still open and whose requirements are clear.",
      },
      online: {
        label: "Standing online",
        title: "Standing online programming contests",
        intro: "Online platforms and series without a single final day, including Codeforces, AtCoder, Luogu and Nowcoder, for steady practice and contest-style training.",
        who: "For learners at any stage who want flexible timing and cross-region participation without school quotas; level and language depend on the platform.",
        dates: "Standing events have no single start date and are not filed under one year. Check the platform schedule or calendar subscription for the next round.",
        rules: "Each platform's contest rules apply, usually individual online solving with anti-cheat; ratings and scoring are computed by the platform.",
        advice: "Treat standing contests as weekly training, then pick one or two dated target contests to peak for. Never substitute a standing series' schedule for a registration deadline.",
      },
      ai: {
        label: "AI & data science",
        title: "AI & data science contests",
        intro: "Public contests in AI applications, machine learning, data modelling and large models, ordered by deadline to fit registration and preparation.",
        who: "For learners and teams interested in AI, data analysis and applied development. Some events are individual and some allow teams; check size and eligibility limits first.",
        dates: "Many are online challenges or hackathons lasting weeks to months, with different registration, team-lock and submission deadlines. Cards sort by the next actionable node.",
        rules: "Common formats are online dataset evaluation, open-source project submission or demos; data-use, open-source licence and originality rules apply, and prizes may be cash or non-cash resources.",
        advice: "Compare direction (algorithms, applications or open-source contribution) and time commitment before comparing deadlines. Watch UTC/CST cutoffs and team locks, and do not confuse a registration deadline with the contest start.",
      },
    },
    collectionGuide: {
      closingSoon: {
        who: "For students and readers looking for contests they can still enter soon; public deadlines exclude standing series.",
        dates: "Counts actionable deadlines within the next 14 days on the Asia/Shanghai calendar. If fewer than three qualify it honestly switches to the soonest deadlines instead of inventing a window.",
        rules: "Only end dates of actionable nodes such as registration, qualifiers, regionals and finals count; standing weekly series have no single deadline and are not mixed into the countdown.",
        advice: "Handle registrations closing within seven days first, then filter by venue and team requirements. Open the detail page and confirm the official notice before submitting.",
      },
      cashPrizes: {
        who: "For participants watching cash awards and prize pools; only public contests with a structured USD cash prize field appear.",
        dates: "Sorted highest prize pool first and paired with the actionable deadline; standing series with no fixed date can appear when their prize data qualifies.",
        rules: "Only the structured cash-prize field is counted; non-cash resources, token grants and sponsorship benefits are excluded. The total is the sum of published pools; taxes and payment follow the official rules.",
        advice: "Check whether the pool covers multiple tracks or places and whether travel to an on-site final is required, then prepare against the deadline; never treat the whole pool as a guaranteed individual payout.",
      },
      online: {
        who: "For learners who want to join across regions without a fixed on-site test centre; the data field decides whether an event is purely online or hybrid.",
        dates: "Sorted by the next actionable deadline; standing online series have no single date and show as recurring.",
        rules: "Online events still enforce identity, team and anti-cheat rules; some hybrid events move their final on site, so check the official page.",
        advice: "With a fragmented schedule prefer online events and confirm the timezone and cutoff; if an on-site final is possible, leave room for travel.",
      },
      openToAll: {
        who: "For participants who do not need a particular student ID or school affiliation; filtered by the public audience field.",
        dates: "Sorted by the next actionable deadline so the nearest open registrations come first.",
        rules: "An open audience field does not mean there are no age or regional limits; read the full official rules and team requirements before entering.",
        advice: "First check that the theme and format interest you, then verify the deadline and whether teams are allowed; when eligibility is unclear, the official site is the source of truth.",
      },
    },

    seo: {
      home: {
        title: "Contest Atlas · Computer contest introductions and schedules",
        desc: "Bilingual notes and 2026–2027 schedules for computer contests across algorithms, AI & data science, security and systems, olympiad, build & design, and online series. Filterable and subscribable.",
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
      archive: {
        title: "Archive · Contest Atlas",
        desc: "Finished non-recurring computer contests, browsable by year and category as a reference for past registration and contest dates.",
      },
      submit: {
        title: "Submit a contest · Contest Atlas",
        desc: "Suggest a missing computer contest without a GitHub account: names, official URL, category, audience, dates and a source link.",
      },
      notFound: {
        title: "Page not found · Contest Atlas",
        desc: "That link may be wrong. Head back to the home page or the contest list.",
      },
      closingSoon: {
        title: "Computer contests closing soon · Contest Atlas",
        desc: "Public computer contests with a deadline in the next 14 days, ordered by deadline on the Asia/Shanghai calendar, with an honest soonest-deadlines fallback.",
      },
      ai: {
        title: "AI & data science contests · Contest Atlas",
        desc: "Public AI and data science computer contests ordered by deadline, with registration dates, cash prizes and official links.",
      },
      cashPrizes: {
        title: "Computer contests with cash prizes · Contest Atlas",
        desc: "Public computer contests with a structured cash prize, sorted by prize pool with the combined total shown.",
      },
      online: {
        title: "Online computer contests · Contest Atlas",
        desc: "Public computer contests you can join online, ordered by deadline, with subscribable schedules.",
      },
      openToAll: {
        title: "Computer contests open to all · Contest Atlas",
        desc: "Public computer contests with no student ID or school requirement, ordered by deadline for anyone eligible under the rules.",
      },
      sources: {
        title: "Data sources & freshness · Contest Atlas",
        desc: "See source kinds, first-party and third-party link counts, human verification state and latest update dates for public contests.",
      },
      teams: {
        title: "Team Up board · Contest Atlas",
        desc: "Find teammates or a study buddy for computer contests. Filter by contest, role, goal, timezone, mode and status; contact details stay private until an application is accepted.",
      },
      account: {
        title: "Account · Contest Atlas",
        desc: "Manage your Contest Atlas email, password, active sessions and personal data export.",
      },
      category: {
        title: "Contest category topics · Contest Atlas",
        desc: "Browse public computer contests by category with audience, date and rule guidance.",
      },
      year: {
        title: "Contest year topics · Contest Atlas",
        desc: "Browse public computer contest schedules and registration nodes by calendar year.",
      },
    },
  },
};
