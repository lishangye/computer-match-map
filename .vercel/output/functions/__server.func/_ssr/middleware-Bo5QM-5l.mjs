import { n as createMiddleware } from "./ssr.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/middleware-Bo5QM-5l.js
/** Schedules follow recent seasons. Exact days can shift — confirm on the official site. */
var contests = [
	{
		id: "noi",
		slug: "noi",
		name_zh: "全国青少年信息学奥林匹克竞赛",
		name_en: "National Olympiad in Informatics",
		short_zh: "NOI",
		short_en: "NOI",
		category: "oi",
		audience: "middle",
		format: {
			team: "individual",
			venue: "onsite"
		},
		organizer_zh: "中国计算机学会（CCF）",
		organizer_en: "China Computer Federation (CCF)",
		summary_zh: "中学信息学竞赛的全国决赛。省队选手两天机试，金牌前列进入国家集训队，是信奥升学路径里最重的一场。",
		summary_en: "The national final of China's secondary-school informatics olympiad. Provincial teams sit two contest days; the top gold medalists enter the national training camp.",
		rules_zh: "个人赛。正式选手通常两试，每试约 5 小时，中间隔一天。另有夏令营与非正式名额，规则以当年章程为准。",
		rules_en: "Individual. Formal contestants usually take two five-hour rounds on separate days. Camp and unofficial quotas follow that year's regulations.",
		focus_zh: "算法与数据结构、数学推理、代码实现。难度对齐 NOI / IOI 训练水平。",
		focus_en: "Algorithms, data structures, mathematical reasoning, and implementation at NOI / IOI training level.",
		awards_zh: "金、银、铜牌。金牌约前 50 名进入国家集训队，并与保送、强基政策相关。",
		awards_en: "Gold, silver, and bronze. Roughly the top 50 gold medalists enter the national training team, which matters for admission policy.",
		weight_zh: "中学信奥含金量最高的一站。名额按省分配，不是开放报名。",
		weight_en: "The heaviest stop on the middle-school informatics path. Entry is by provincial quota, not open registration.",
		official_url: "https://www.noi.cn/",
		extra_links: [],
		sites_zh: ["2026 决赛：青岛城阳第一高级中学（以通知为准）"],
		sites_en: ["2026 final: Chengyang No.1 Senior High, Qingdao (confirm the notice)"],
		season: [{
			year: 2026,
			phase: "contest",
			start: "2026-07-18",
			end: "2026-07-24",
			note_zh: "NOI 2026 决赛周。日期来自当年公开日程，入场安排以通知为准。",
			note_en: "NOI 2026 final week. Dates follow the published calendar; check the notice for check-in."
		}],
		periodic: false,
		featured: true,
		popularity: 95,
		tags: [
			"NOI",
			"信奥",
			"OI",
			"CCF",
			"信息学"
		]
	},
	{
		id: "csp",
		slug: "csp",
		name_zh: "CCF 非专业级软件能力认证",
		name_en: "CSP-J/S Certification",
		short_zh: "CSP-J/S",
		short_en: "CSP-J/S",
		category: "oi",
		audience: "middle",
		format: {
			team: "individual",
			venue: "onsite"
		},
		organizer_zh: "中国计算机学会（CCF）",
		organizer_en: "China Computer Federation (CCF)",
		summary_zh: "信奥入门台阶。入门组 CSP-J、提高组 CSP-S 各两轮：第一轮笔试，第二轮上机。CSP-S 第二轮成绩通常决定能不能报 NOIP。",
		summary_en: "The entry step into informatics olympiad. CSP-J (junior) and CSP-S (senior) each have a written round and a programming round. CSP-S round two is the usual gate to NOIP.",
		rules_zh: "个人。第一轮约 2 小时笔试；第二轮上机，J 组约 3.5 小时、S 组约 4 小时，各 4 题。",
		rules_en: "Individual. Round one is a written paper of about two hours. Round two is on a computer: about 3.5 hours for J and 4 hours for S, four problems each.",
		focus_zh: "J 组考编程基础和简单算法；S 组考数据结构、搜索、动态规划、图论入门。",
		focus_en: "J covers programming basics and simple algorithms. S covers data structures, search, DP, and introductory graph theory.",
		awards_zh: "按省划一等、二等、三等，不是全国统一分数线。",
		awards_en: "First, second, and third awards are cut by province, not by one national score line.",
		weight_zh: "想走 NOIP / NOI，这是每年秋天的第一场硬考试。",
		weight_en: "If you are aiming at NOIP or NOI, this is the first hard exam of the autumn.",
		official_url: "https://www.noi.cn/",
		extra_links: [],
		sites_zh: ["各省认证点，第一轮、第二轮考点以省特派员通知为准"],
		sites_en: ["Provincial test centers. Exact rooms come from the provincial organizer."],
		season: [
			{
				year: 2026,
				phase: "registration",
				start: "2026-07-01",
				end: "2026-09-10",
				note_zh: "报名窗口按省开放，截止日常落在第一轮前。以官网为准。",
				note_en: "Registration opens by province and usually closes before round one. Confirm on the official site."
			},
			{
				year: 2026,
				phase: "prelim",
				start: "2026-09-19",
				end: "2026-09-19",
				note_zh: "CSP-J/S 2026 第一轮。",
				note_en: "CSP-J/S 2026, round one."
			},
			{
				year: 2026,
				phase: "final",
				start: "2026-10-31",
				end: "2026-10-31",
				note_zh: "CSP-J/S 2026 第二轮。",
				note_en: "CSP-J/S 2026, round two."
			}
		],
		periodic: false,
		featured: true,
		popularity: 90,
		tags: [
			"CSP",
			"CSP-J",
			"CSP-S",
			"信奥",
			"认证"
		]
	},
	{
		id: "noip",
		slug: "noip",
		name_zh: "全国青少年信息学奥林匹克联赛",
		name_en: "NOIP",
		short_zh: "NOIP",
		short_en: "NOIP",
		category: "oi",
		audience: "middle",
		format: {
			team: "individual",
			venue: "onsite"
		},
		organizer_zh: "中国计算机学会（CCF）",
		organizer_en: "China Computer Federation (CCF)",
		summary_zh: "面向高中生的省级联赛，一场上机。成绩用于省一、省队选拔。原则上要通过 CSP-S 或学校推荐才能报名。",
		summary_en: "A one-day programming league for high-school students. Scores feed provincial awards and the team selection. Entry usually requires CSP-S or a school recommendation.",
		rules_zh: "个人，上机约 4.5 小时。同年常有女生赛，日程以通知为准。",
		rules_en: "Individual, about 4.5 hours on a computer. A girls' contest often shares the season; check the notice.",
		focus_zh: "提高组算法：数据结构、图论、动态规划、数学。",
		focus_en: "Senior-division algorithms: data structures, graphs, dynamic programming, and math.",
		awards_zh: "省一、省二、省三。省一是冲省队的主要依据之一。",
		awards_en: "Provincial first, second, and third prizes. A provincial first is a main input to team selection.",
		weight_zh: "高中信奥一年里最关键的联赛，但不是全国决赛。全国决赛看 NOI。",
		weight_en: "The key high-school league of the year, not the national final. That is NOI.",
		official_url: "https://www.noi.cn/",
		extra_links: [],
		sites_zh: ["各省同时开考，考点由省组织单位公布"],
		sites_en: ["Held in every province. Sites are posted by the provincial organizer."],
		season: [{
			year: 2026,
			phase: "registration",
			start: "2026-10-08",
			end: "2026-11-12",
			note_zh: "报名一般在 CSP 第一轮之后。各省截止日不同。",
			note_en: "Registration usually opens after CSP round one. Provincial deadlines differ."
		}, {
			year: 2026,
			phase: "contest",
			start: "2026-11-28",
			end: "2026-11-28",
			note_zh: "NOIP 2026。女生赛常同日或邻近，以通知为准。",
			note_en: "NOIP 2026. The girls' contest is often the same day or nearby."
		}],
		periodic: false,
		featured: true,
		popularity: 88,
		tags: [
			"NOIP",
			"信奥",
			"联赛",
			"省选"
		]
	},
	{
		id: "icpc-asia-east",
		slug: "icpc-asia-east",
		name_zh: "ICPC 亚洲区域赛（东亚）",
		name_en: "ICPC Asia East Regional",
		short_zh: "ICPC 区域赛",
		short_en: "ICPC Regional",
		category: "algorithm",
		audience: "college",
		format: {
			team: "team",
			venue: "onsite"
		},
		organizer_zh: "ICPC 基金会，东亚区由各赛站组委会承办",
		organizer_en: "ICPC Foundation, hosted by each East Asia site",
		summary_zh: "大学生程序设计竞赛的区域赛。三人一队、一台电脑、约 5 小时。中国队伍经网络预选赛和邀请赛拿到赛站名额，秋季到冬季在多个城市轮转。",
		summary_en: "The regional tier of the collegiate programming contest. Three people, one computer, about five hours. Chinese teams earn seats through online qualifiers and invitationals, then travel a city circuit from autumn into winter.",
		rules_zh: "3 人组队。ICPC 赛制，现场封榜。每校名额有上限。网络预选赛通常在区域赛之前。",
		rules_en: "Teams of three. ICPC rules, with a frozen scoreboard on site. Schools have a seat cap. Online qualifiers usually come first.",
		focus_zh: "全套算法竞赛题：数据结构、图论、数学、字符串、几何、构造。",
		focus_en: "Full contest sets: data structures, graphs, math, strings, geometry, and constructive problems.",
		awards_zh: "赛站金、银、铜。成绩影响 EC Final 和 World Finals 资格。",
		awards_en: "Gold, silver, and bronze at each site. Results feed EC Final and World Finals qualification.",
		weight_zh: "高校算法竞赛里认可度最高的线下系列之一。学校名额和网络赛排名比个人报名更重要。",
		weight_en: "One of the most recognized on-site series in university algorithms. School quotas and qualifier rank matter more than an open form.",
		official_url: "https://icpc.global/",
		extra_links: [{
			label_zh: "ICPC 北京总部赛站汇总",
			label_en: "ICPC Beijing HQ site list",
			href: "https://icpc.pku.edu.cn/"
		}],
		sites_zh: ["2026 赛季（拟）：西安、成都、武汉、南京、沈阳、上海、南昌、香港"],
		sites_en: ["2026 season (planned): Xi'an, Chengdu, Wuhan, Nanjing, Shenyang, Shanghai, Nanchang, Hong Kong"],
		season: [
			{
				year: 2026,
				phase: "registration",
				start: "2026-09-01",
				end: "2026-10-12",
				note_zh: "网络预选与赛站报名。各站截止日不同，以邀请函为准。",
				note_en: "Online qualifier and site registration. Deadlines differ by site."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-10-17",
				end: "2026-10-18",
				note_zh: "西安站（拟）。",
				note_en: "Xi'an site (planned)."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-10-24",
				end: "2026-10-25",
				note_zh: "成都站（拟）。",
				note_en: "Chengdu site (planned)."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-10-31",
				end: "2026-11-01",
				note_zh: "武汉站（拟）。",
				note_en: "Wuhan site (planned)."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-11-07",
				end: "2026-11-08",
				note_zh: "南京站（拟）。",
				note_en: "Nanjing site (planned)."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-11-14",
				end: "2026-11-15",
				note_zh: "沈阳站（拟）。",
				note_en: "Shenyang site (planned)."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-12-05",
				end: "2026-12-06",
				note_zh: "上海站（拟）。",
				note_en: "Shanghai site (planned)."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-12-19",
				end: "2026-12-20",
				note_zh: "南昌站（拟）。",
				note_en: "Nanchang site (planned)."
			},
			{
				year: 2027,
				phase: "regional",
				start: "2027-01-09",
				end: "2027-01-10",
				note_zh: "港澳站（拟）。",
				note_en: "Hong Kong / Macau site (planned)."
			}
		],
		periodic: false,
		featured: true,
		popularity: 98,
		tags: [
			"ICPC",
			"ACM",
			"区域赛",
			"XCPC",
			"算法"
		]
	},
	{
		id: "icpc-ec-final",
		slug: "icpc-ec-final",
		name_zh: "ICPC 东亚区总决赛",
		name_en: "ICPC Asia East Continent Final",
		short_zh: "EC Final",
		short_en: "EC Final",
		category: "algorithm",
		audience: "college",
		format: {
			team: "team",
			venue: "onsite"
		},
		organizer_zh: "ICPC 东亚区组委会",
		organizer_en: "ICPC Asia East Continent",
		summary_zh: "东亚区各赛站之上的总决赛。名额来自区域赛成绩，不是单独开放报名。",
		summary_en: "The continent final above the East Asia regionals. Seats come from regional results, not an open entry form.",
		rules_zh: "3 人组队，ICPC 赛制。受邀队伍参赛。",
		rules_en: "Teams of three under ICPC rules. Invitation only.",
		focus_zh: "与区域赛同级或略难的全套算法题。",
		focus_en: "A full algorithm set, at or slightly above regional difficulty.",
		awards_zh: "金、银、铜，以及通往世界总决赛的积分参考。",
		awards_en: "Gold, silver, bronze, and a reference point toward the World Finals.",
		weight_zh: "区域赛打完才用得上。把它当成赛季末的加赛，而不是另一场入门赛。",
		weight_en: "Relevant only after regionals. Treat it as the season's extra round, not a beginner contest.",
		official_url: "https://icpc.pku.edu.cn/",
		extra_links: [{
			label_zh: "ICPC 全球站",
			label_en: "ICPC global",
			href: "https://icpc.global/"
		}],
		sites_zh: ["2026 赛季总决赛（拟）：杭州，2027 年 1 月下旬"],
		sites_en: ["2026-season final (planned): Hangzhou, late January 2027"],
		season: [{
			year: 2027,
			phase: "final",
			start: "2027-01-26",
			end: "2027-01-28",
			note_zh: "杭州 EC Final（拟）。名额办法随赛季公布。",
			note_en: "Hangzhou EC Final (planned). The quota rule is published with the season."
		}],
		periodic: false,
		featured: false,
		popularity: 80,
		tags: [
			"EC Final",
			"ICPC",
			"总决赛",
			"杭州"
		]
	},
	{
		id: "ccpc",
		slug: "ccpc",
		name_zh: "中国大学生程序设计竞赛",
		name_en: "China Collegiate Programming Contest",
		short_zh: "CCPC",
		short_en: "CCPC",
		category: "algorithm",
		audience: "college",
		format: {
			team: "team",
			venue: "onsite"
		},
		organizer_zh: "教育部高等学校计算机类专业教学指导委员会等，赛站由高校承办",
		organizer_en: "Collegiate computing teaching committees, hosted by universities",
		summary_zh: "国内另一条大学生组队算法赛。网络选拔之后是秋季分站，再是总决赛。赛制和 ICPC 接近，题目风格不完全一样。",
		summary_en: "The other major Chinese team programming series. An online qualifier leads to autumn regionals, then a final. The format is close to ICPC; the problem style is not identical.",
		rules_zh: "3 人一队、一台电脑。分站名额看网络赛和学校分配。",
		rules_en: "Three people, one computer. Regional seats depend on the online round and school allocation.",
		focus_zh: "算法竞赛综合题，偏实现与思维，偶尔比 ICPC 更「会做题」。",
		focus_en: "Mixed algorithm sets. Often a bit more about implementation and craft than a raw ICPC regional.",
		awards_zh: "分站金、银、铜、优胜。总决赛另计。",
		awards_en: "Regional gold, silver, bronze, and honorable mentions. The final is awarded separately.",
		weight_zh: "和 ICPC 一起构成 XCPC。保研、简历上通常并列认可，具体加分看学校。",
		weight_en: "Together with ICPC it is what people mean by XCPC. Résumé value is similar; school credit is local policy.",
		official_url: "https://ccpc.io/",
		extra_links: [],
		sites_zh: ["分站城市每年换。近年出现过哈尔滨、济南、郑州、桂林、威海、秦皇岛等"],
		sites_en: ["Host cities change. Recent years included Harbin, Jinan, Zhengzhou, Guilin, Weihai, and Qinhuangdao."],
		season: [
			{
				year: 2026,
				phase: "registration",
				start: "2026-08-20",
				end: "2026-10-31",
				note_zh: "网络赛与分站报名窗口按站公布，这里是赛季跨度，不是单一截止日。",
				note_en: "Online rounds and regional entry are posted per site. This is the season span, not one deadline."
			},
			{
				year: 2026,
				phase: "regional",
				start: "2026-10-17",
				end: "2026-12-20",
				note_zh: "分站赛季。具体一站一天，以 ccpc.io 为准。",
				note_en: "Regional window. Each site is a single weekend; confirm on ccpc.io."
			},
			{
				year: 2027,
				phase: "final",
				start: "2027-04-17",
				end: "2027-04-19",
				note_zh: "总决赛常在次年春天。日期是近年惯例，不是已公布赛历。",
				note_en: "The final is often the next spring. This date is the recent pattern, not a published fixture."
			}
		],
		periodic: false,
		featured: true,
		popularity: 92,
		tags: [
			"CCPC",
			"XCPC",
			"分站",
			"算法",
			"组队"
		]
	},
	{
		id: "lanqiao",
		slug: "lanqiao",
		name_zh: "蓝桥杯全国软件和信息技术专业人才大赛",
		name_en: "Lanqiao Cup",
		short_zh: "蓝桥杯",
		short_en: "Lanqiao Cup",
		category: "algorithm",
		audience: "college",
		format: {
			team: "individual",
			venue: "hybrid"
		},
		organizer_zh: "工业和信息化部人才交流中心",
		organizer_en: "MIIT Talent Exchange Center",
		summary_zh: "覆盖面很大的软件人才赛。软件类个人算法赛最常见：省赛约在 4 月，国赛约在 6 月。另有电子类、项目类和职业院校赛道。",
		summary_en: "A very wide software-talent contest. The common path is an individual algorithm round: provincial around April, national around June. Electronics, project, and vocational tracks also exist.",
		rules_zh: "软件类算法赛道为个人赛，支持 C/C++、Java、Python。先省赛再国赛。",
		rules_en: "The software algorithm track is individual, in C/C++, Java, or Python. Province first, then nationals.",
		focus_zh: "算法与编程基础，难度通常低于 ICPC 区域赛，适合第一次打正式比赛。",
		focus_en: "Algorithms and programming fundamentals, usually below an ICPC regional. A reasonable first formal contest.",
		awards_zh: "省赛、国赛各设一、二、三等奖。",
		awards_en: "First, second, and third prizes at both provincial and national rounds.",
		weight_zh: "参与人多，省一以上在不少学校能算竞赛加分，但含金量低于 ICPC / CCPC 奖牌。",
		weight_en: "Huge entry list. A provincial first counts at many schools, but a medal here is not an ICPC or CCPC medal.",
		official_url: "https://dasai.lanqiao.cn/",
		extra_links: [],
		sites_zh: ["省赛在各省设点", "国赛集中在若干城市，近年常在 6 月"],
		sites_en: ["Provincial sites in each province", "Nationals cluster in a few cities, often in June"],
		season: [
			{
				year: 2026,
				phase: "prelim",
				start: "2026-04-11",
				end: "2026-04-12",
				note_zh: "2026 省赛（惯例档期）。",
				note_en: "2026 provincial round (typical window)."
			},
			{
				year: 2026,
				phase: "final",
				start: "2026-06-13",
				end: "2026-06-14",
				note_zh: "2026 国赛（惯例档期）。",
				note_en: "2026 national final (typical window)."
			},
			{
				year: 2026,
				phase: "registration",
				start: "2026-10-20",
				end: "2027-03-20",
				note_zh: "下一届报名常从秋冬开到次年 3 月。具体以官网为准。",
				note_en: "The next edition often opens registration from autumn through March. Confirm on the site."
			}
		],
		periodic: false,
		featured: true,
		popularity: 85,
		tags: [
			"蓝桥杯",
			"Lanqiao",
			"省赛",
			"个人赛"
		]
	},
	{
		id: "cccc",
		slug: "cccc",
		name_zh: "中国大学生计算机设计大赛",
		name_en: "Chinese Collegiate Computing Design Competition",
		short_zh: "计算机设计大赛",
		short_en: "4C Design",
		category: "dev",
		audience: "college",
		format: {
			team: "team",
			venue: "hybrid"
		},
		organizer_zh: "中国大学生计算机设计大赛组织委员会",
		organizer_en: "Collegiate Computing Design Contest committee",
		summary_zh: "作品赛，不是算法榜。软件、大数据、人工智能、数媒、物联网等分大类。校赛、省赛之后，国赛在夏天分区决赛。",
		summary_en: "A works contest, not a scoreboard grind. Tracks include software, big data, AI, digital media, and IoT. School and province rounds lead to summer national finals.",
		rules_zh: "团队提交作品。国赛只收省赛推上来的本科生作品。类别每年会改名，以当年通知为准。",
		rules_en: "Teams submit a work. Nationals only take undergraduate entries promoted from the province. Category names change; read that year's notice.",
		focus_zh: "做得出能演示的作品：应用、可视化、交互、短片、音乐，而不是 5 小时解题。",
		focus_en: "A demoable product: an app, a visualization, interaction, film, or music — not a five-hour problem set.",
		awards_zh: "省奖与国赛一、二、三等奖。",
		awards_en: "Provincial awards, then national first, second, and third prizes.",
		weight_zh: "设计、媒体、应用开发方向比纯算法选手更该看它。评奖看作品，不看刷题量。",
		weight_en: "More relevant for design, media, and applied development than for pure algorithm squads. Judged on the work.",
		official_url: "http://jsjds.blcu.edu.cn/",
		extra_links: [],
		sites_zh: ["国赛分上海、杭州等地若干决赛区，夏天举行"],
		sites_en: ["National finals split across cities such as Shanghai and Hangzhou, in summer"],
		season: [
			{
				year: 2026,
				phase: "registration",
				start: "2026-01-20",
				end: "2026-05-31",
				note_zh: "2026 赛季报名与作品准备。",
				note_en: "2026 registration and production window."
			},
			{
				year: 2026,
				phase: "final",
				start: "2026-07-17",
				end: "2026-07-26",
				note_zh: "国赛分区决赛（近年 7 月）。各区日期错开。",
				note_en: "National finals by region (typically July). Dates differ by city."
			},
			{
				year: 2027,
				phase: "registration",
				start: "2027-01-15",
				end: "2027-05-31",
				note_zh: "下一届报名通常年初启动。",
				note_en: "The next registration usually starts early in the year."
			}
		],
		periodic: false,
		featured: false,
		popularity: 70,
		tags: [
			"计算机设计大赛",
			"4C",
			"作品赛",
			"数媒"
		]
	},
	{
		id: "c4",
		slug: "c4",
		name_zh: "中国高校计算机大赛",
		name_en: "China Collegiate Computing Contest",
		short_zh: "C4",
		short_en: "C4",
		category: "dev",
		audience: "college",
		format: {
			team: "both",
			venue: "hybrid"
		},
		organizer_zh: "高校计算机类教指委、软件工程教指委、大学计算机课程教指委、计算机教育研究会",
		organizer_en: "National computing teaching committees and the computer-education association",
		summary_zh: "一个牌子下面好几场：团体程序设计天梯赛、大数据挑战赛、移动应用创新赛、网络技术挑战赛、人工智能创意赛等。天梯赛偏算法，其他偏作品或方案。",
		summary_en: "Several contests under one name: the team programming ladder, a big-data challenge, mobile-app innovation, a network challenge, and an AI ideas contest. The ladder is algorithms; the others are works or proposals.",
		rules_zh: "按子赛报名。天梯赛是团队算法计分；大数据、网挑、移动应用、AI 创意按各自赛制提交。",
		rules_en: "Register per track. The ladder scores teams on algorithms. Big data, networking, mobile, and AI ideas each have their own submission rules.",
		focus_zh: "从算法速度到大数据方案、网络设计、App 和 AI 创意，看你报的那一项。",
		focus_en: "From algorithm speed to data proposals, network design, apps, and AI concepts — it depends on the track.",
		awards_zh: "各子赛单独评奖，常见高校、省、全国三层。",
		awards_en: "Each track awards on its own, often at school, province, and national level.",
		weight_zh: "天梯赛在校内很常见；其他子赛适合想拿作品奖而不是榜单奖的队。",
		weight_en: "The ladder is a campus staple. The other tracks suit teams who want a works prize, not a scoreboard medal.",
		official_url: "http://www.c4best.cn/",
		extra_links: [],
		sites_zh: ["天梯赛多在高校机房", "创意类决赛城市按年公布"],
		sites_en: ["The ladder is usually in campus labs", "Idea-track finals name a host city each year"],
		season: [
			{
				year: 2026,
				phase: "contest",
				start: "2026-03-28",
				end: "2026-04-26",
				note_zh: "团体程序设计天梯赛（惯例在春季）。",
				note_en: "Team programming ladder (typically spring)."
			},
			{
				year: 2026,
				phase: "contest",
				start: "2026-04-01",
				end: "2026-08-20",
				note_zh: "大数据挑战赛、网络技术挑战赛的赛季跨度。",
				note_en: "Season span for the big-data and network challenges."
			},
			{
				year: 2026,
				phase: "workshop",
				start: "2026-08-15",
				end: "2026-11-20",
				note_zh: "人工智能创意赛常在夏秋。是否仍在提交，以官网为准。",
				note_en: "The AI ideas track often runs through summer and autumn. Check whether submissions are still open."
			}
		],
		periodic: false,
		featured: true,
		popularity: 75,
		tags: [
			"C4",
			"天梯赛",
			"大数据",
			"网挑",
			"移动应用",
			"AI创意"
		]
	},
	{
		id: "nscscc",
		slug: "nscscc",
		name_zh: "全国大学生计算机系统能力大赛",
		name_en: "Computer System Development Capability Competition",
		short_zh: "系统能力大赛",
		short_en: "System Contest",
		category: "systems",
		audience: "college",
		format: {
			team: "team",
			venue: "hybrid"
		},
		organizer_zh: "全国高等学校计算机教育研究会，系统能力培养专家组发起",
		organizer_en: "National computer-education association, started by the systems-education group",
		summary_zh: "做系统而不是刷题。赛道包括 CPU（龙芯杯）、操作系统、编译系统、数据库。队伍交的是能跑的设计，赛程拉得很长。",
		summary_en: "Build systems, don't grind problems. Tracks include CPU (Loongson Cup), operating systems, compilers, and databases. Teams submit a working design over a long season.",
		rules_zh: "组队，通常 1 到 4 人。初赛提交、决赛答辩或上板演示，各赛道不同。",
		rules_en: "Teams, often 1–4 people. A qualifier submission, then a final defense or a board demo. Tracks differ.",
		focus_zh: "计算机系统：处理器、内核、编译器、数据库实现。",
		focus_en: "Computer systems: processors, kernels, compilers, and database engines.",
		awards_zh: "各赛道分设奖项，全国决赛公布名单。",
		awards_en: "Awards per track. National finalists are listed publicly.",
		weight_zh: "系统方向保研和简历上很硬。算法选手如果没写过 OS 或 CPU，别把它当周末赛。",
		weight_en: "Strong on a systems résumé. Algorithm squads who have never written an OS or a CPU should not treat it as a weekend round.",
		official_url: "https://cscc.educg.net/",
		extra_links: [{
			label_zh: "操作系统赛",
			label_en: "OS track",
			href: "https://os.educg.net/"
		}, {
			label_zh: "编译系统赛",
			label_en: "Compiler track",
			href: "https://compiler.educg.net/"
		}],
		sites_zh: ["初赛线上提交", "决赛由当年承办校公布"],
		sites_en: ["Qualifier submissions are online", "The final host is named each year"],
		season: [{
			year: 2026,
			phase: "registration",
			start: "2026-03-18",
			end: "2026-04-30",
			note_zh: "2026 各赛道报名大体在春天。CPU 赛报名约到 3 月底。",
			note_en: "2026 registration sat in spring. The CPU track's entry was around late March."
		}, {
			year: 2026,
			phase: "contest",
			start: "2026-03-18",
			end: "2026-06-30",
			note_zh: "OS 功能/内核与 CPU 赛的 2026 赛程落在这个区间。",
			note_en: "The 2026 OS and CPU tracks ran inside this window."
		}],
		periodic: false,
		featured: false,
		popularity: 72,
		tags: [
			"系统能力",
			"龙芯杯",
			"OS",
			"编译",
			"CPU"
		]
	},
	{
		id: "ciscn",
		slug: "ciscn",
		name_zh: "全国大学生信息安全竞赛",
		name_en: "China Information Security Contest",
		short_zh: "信息安全竞赛",
		short_en: "CISCN",
		category: "ctf",
		audience: "college",
		format: {
			team: "team",
			venue: "hybrid"
		},
		organizer_zh: "教育部高等学校网络空间安全专业教学指导委员会等",
		organizer_en: "Cyberspace-security teaching committee and partners",
		summary_zh: "信息安全方向的全国赛，通常分作品赛和攻防赛。春天报名，初夏线上，之后是决赛。和纯娱乐 CTF 比，它更「校方认」。",
		summary_en: "The national information-security contest, usually split into a works track and an attack-defense track. Register in spring, play online in early summer, then a final. Schools treat it more formally than a casual CTF.",
		rules_zh: "组队。作品赛交系统或论文式成果；创新实践/攻防赛是 CTF 或防守题。",
		rules_en: "Teams. The works track submits a system or report. The practice track is CTF-style attack and defense.",
		focus_zh: "Web、二进制、密码、应急响应，或一套安全产品。",
		focus_en: "Web, binary, crypto, incident response — or a security product.",
		awards_zh: "分赛道评一、二、三等奖。",
		awards_en: "First, second, and third prizes per track.",
		weight_zh: "安全专业和安全社团的主赛。算法奖替代不了它，它也替代不了 ICPC。",
		weight_en: "The main contest for security majors and clubs. It does not replace ICPC, and ICPC does not replace it.",
		official_url: "http://www.ciscn.cn/",
		extra_links: [],
		sites_zh: ["初赛线上", "决赛城市按年公布"],
		sites_en: ["Qualifier online", "Final city announced yearly"],
		season: [
			{
				year: 2026,
				phase: "registration",
				start: "2026-04-01",
				end: "2026-05-20",
				note_zh: "报名约在 4 月到 5 月。",
				note_en: "Registration is typically April to May."
			},
			{
				year: 2026,
				phase: "prelim",
				start: "2026-05-21",
				end: "2026-06-15",
				note_zh: "线上初赛。",
				note_en: "Online qualifier."
			},
			{
				year: 2026,
				phase: "final",
				start: "2026-07-10",
				end: "2026-07-20",
				note_zh: "决赛档期按近年 7 月估计。",
				note_en: "Final window estimated from recent Julys."
			}
		],
		periodic: false,
		featured: true,
		popularity: 74,
		tags: [
			"CISCN",
			"信息安全",
			"CTF",
			"作品赛"
		]
	},
	{
		id: "cnsoftbei",
		slug: "cnsoftbei",
		name_zh: "中国软件杯大学生软件设计大赛",
		name_en: "China Software Cup",
		short_zh: "中国软件杯",
		short_en: "Software Cup",
		category: "dev",
		audience: "college",
		format: {
			team: "team",
			venue: "online"
		},
		organizer_zh: "工业和信息化部、教育部、江苏省人民政府共同主办",
		organizer_en: "MIIT, the Ministry of Education, and the Jiangsu government",
		summary_zh: "企业出题、学生做软件。分本科组和职业组，还有信创专项。春天公布赛题，夏天截止提交。比的是作品完整度，不是算法速度。",
		summary_en: "Companies set problems; students build software. There is an undergraduate group, a vocational group, and an IT-innovation track. Topics drop in spring and submissions close in summer. Completeness beats algorithm speed.",
		rules_zh: "团队报名，队长组队。按赛题提交作品，指导老师信息在报名时填写。",
		rules_en: "Team entry, led by a captain. Submit against a published topic. Advisor details go on the form.",
		focus_zh: "企业场景下的软件设计与实现，含信创环境。",
		focus_en: "Software design against an industry brief, including domestic IT stacks.",
		awards_zh: "一、二、三等奖，部分赛题有企业专项奖。",
		awards_en: "First, second, and third prizes, plus occasional sponsor awards.",
		weight_zh: "作品集和校企经历比奖牌本身更有用。题目质量一年一个样。",
		weight_en: "The portfolio and the industry brief are worth more than the medal. Topic quality varies by year.",
		official_url: "https://www.cnsoftbei.com/",
		extra_links: [],
		sites_zh: ["全程以线上报名和提交为主，决赛形式看当年通知"],
		sites_en: ["Registration and submission are online. The final format follows that year's notice."],
		season: [{
			year: 2026,
			phase: "registration",
			start: "2026-03-24",
			end: "2026-06-18",
			note_zh: "第十五届：通知 3 月下旬，报名与作品提交约在 6 月中截止。",
			note_en: "15th edition: notice in late March, registration and submissions closed around mid-June."
		}],
		periodic: false,
		featured: false,
		popularity: 68,
		tags: [
			"软件杯",
			"作品赛",
			"信创",
			"企业命题"
		]
	},
	{
		id: "baidu-star",
		slug: "baidu-star",
		name_zh: "百度之星程序设计大赛",
		name_en: "Baidu Star Programming Contest",
		short_zh: "百度之星",
		short_en: "Baidu Star",
		category: "algorithm",
		audience: "open",
		format: {
			team: "individual",
			venue: "hybrid"
		},
		organizer_zh: "百度公司",
		organizer_en: "Baidu",
		summary_zh: "企业办的个人算法赛，初赛线上，决赛线下。中学生和大学生都能打，决赛现场很热闹。已进入高校竞赛目录。",
		summary_en: "A company-run individual algorithm contest. Qualifiers are online, the final is on site. Middle-school and university students both enter, and the final is a big room. It sits on the university contest directory.",
		rules_zh: "个人。初赛约 3 小时、8 题；决赛更长。语言一般包含 C/C++、Java、Python。常有多场初赛取最好成绩。",
		rules_en: "Individual. A qualifier is about three hours and eight problems; the final is longer. C/C++, Java, and Python are typical. Several qualifier slots, best result counts.",
		focus_zh: "ACM 赛制算法题，难度从入门到区域赛之间。",
		focus_en: "ACM-style algorithm problems, from introductory up toward regional level.",
		awards_zh: "决赛一、二、三等奖，另有低龄组奖项。",
		awards_en: "Final first, second, and third prizes, plus awards for younger divisions.",
		weight_zh: "企业赛里名气大。奖牌好看，但不要把它写成 ICPC 区域赛金牌。",
		weight_en: "Famous among company contests. A prize is real; do not write it up as an ICPC regional gold.",
		official_url: "https://astar.baidu.com/",
		extra_links: [{
			label_zh: "报名站",
			label_en: "Registration",
			href: "https://star.baidu.com/"
		}],
		sites_zh: ["初赛线上", "决赛城市由百度当年公布"],
		sites_en: ["Qualifiers online", "Baidu names the final city each year"],
		season: [{
			year: 2026,
			phase: "prelim",
			start: "2026-06-20",
			end: "2026-08-16",
			note_zh: "初赛多场，近年常在 6 月和 8 月。2026 场次以官网为准。",
			note_en: "Several qualifiers, recently in June and August. Confirm the 2026 slots on the site."
		}, {
			year: 2026,
			phase: "final",
			start: "2026-08-22",
			end: "2026-08-23",
			note_zh: "决赛档期按近年夏末估计。",
			note_en: "Final window estimated from recent late summers."
		}],
		periodic: false,
		featured: false,
		popularity: 78,
		tags: [
			"百度之星",
			"Astar",
			"企业赛",
			"个人"
		]
	},
	{
		id: "codeforces",
		slug: "codeforces",
		name_zh: "Codeforces 比赛",
		name_en: "Codeforces Rounds",
		short_zh: "Codeforces",
		short_en: "Codeforces",
		category: "online",
		audience: "open",
		format: {
			team: "individual",
			venue: "online"
		},
		organizer_zh: "Codeforces（ITMO 维护的竞赛平台）",
		organizer_en: "Codeforces (contest platform maintained with ITMO)",
		summary_zh: "全球最密的算法轮次。Div. 1 到 Div. 4 都有，一轮大约两小时。没有中国赛区奖状，但有 rating。",
		summary_en: "The densest algorithm schedule in the world. Div. 1 through Div. 4, a round about two hours. No Chinese award certificate — you get a rating.",
		rules_zh: "个人为主。赛时先跑预测试，赛后系统测试。掉分、涨分都算数。",
		rules_en: "Mostly individual. Pretests during the round, system tests after. Rating moves both ways.",
		focus_zh: "思维和实现速度。Div. 2 / 3 适合周常训练。",
		focus_en: "Ideas and implementation speed. Div. 2 and Div. 3 are the weekly habit.",
		awards_zh: "无实体奖牌。Rating 和 round 名次。",
		awards_en: "No physical medal. Rating and round rank.",
		weight_zh: "训练价值高于奖状价值。拿它刷手感，别拿它替代学校认定的比赛。",
		weight_en: "Training value beats certificate value. Use it for touch, not as a substitute for a school-listed contest.",
		official_url: "https://codeforces.com/contests",
		extra_links: [{
			label_zh: "赛事日历聚合",
			label_en: "Contest calendar",
			href: "https://clist.by/"
		}],
		sites_zh: ["线上"],
		sites_en: ["Online"],
		season: [],
		periodic: true,
		featured: true,
		popularity: 99,
		tags: [
			"CF",
			"Codeforces",
			"rating",
			"Div2",
			"周赛"
		]
	},
	{
		id: "atcoder",
		slug: "atcoder",
		name_zh: "AtCoder 比赛",
		name_en: "AtCoder Contests",
		short_zh: "AtCoder",
		short_en: "AtCoder",
		category: "online",
		audience: "open",
		format: {
			team: "individual",
			venue: "online"
		},
		organizer_zh: "AtCoder 株式会社",
		organizer_en: "AtCoder Inc.",
		summary_zh: "日本平台。Beginner（ABC）几乎每周都有，Regular（ARC）更难。题面干净，适合补基础。",
		summary_en: "The Japanese platform. Beginner contests (ABC) land almost every week; Regular (ARC) is harder. Statements are clean, which makes them good fundamentals practice.",
		rules_zh: "个人，线上。ABC 约 100 分钟。启发式比赛（AHC）是另一条赛道。",
		rules_en: "Individual, online. ABC is about 100 minutes. Heuristic contests (AHC) are a separate track.",
		focus_zh: "基础算法和实现。ABC 前几题很适合新手。",
		focus_en: "Core algorithms and implementation. The early ABC problems are genuinely for beginners.",
		awards_zh: "Rating。无国内奖状。",
		awards_en: "Rating. No domestic certificate.",
		weight_zh: "和 Codeforces 一起当周训。想要学校加分，去打 ICPC、蓝桥或信奥。",
		weight_en: "Pair it with Codeforces for weekly practice. For school credit, sit ICPC, Lanqiao, or the olympiad.",
		official_url: "https://atcoder.jp/contests/",
		extra_links: [],
		sites_zh: ["线上"],
		sites_en: ["Online"],
		season: [],
		periodic: true,
		featured: false,
		popularity: 93,
		tags: [
			"AtCoder",
			"ABC",
			"ARC",
			"周赛"
		]
	},
	{
		id: "luogu",
		slug: "luogu",
		name_zh: "洛谷月赛",
		name_en: "Luogu Monthly Contests",
		short_zh: "洛谷",
		short_en: "Luogu",
		category: "online",
		audience: "open",
		format: {
			team: "individual",
			venue: "online"
		},
		organizer_zh: "洛谷",
		organizer_en: "Luogu",
		summary_zh: "国内信息学社区的自办比赛，月赛分 Div. 难度。题解多，适合中文选手跟赛后复盘。",
		summary_en: "Contests run by the main Chinese informatics community. Monthlies are split by division. Editorials are plentiful, which helps a Chinese-language post-contest review.",
		rules_zh: "个人，线上，OI 或 IOI 赛制都有，看当场说明。",
		rules_en: "Individual and online. OI or IOI rules, stated on the round.",
		focus_zh: "从入门到提高的算法题，也有主题赛。",
		focus_en: "Algorithm problems from beginner to intermediate, plus themed rounds.",
		awards_zh: "站内 rating 或月赛奖项，一般不进高校竞赛目录。",
		awards_en: "On-site rating or monthly prizes. Generally not on the university contest directory.",
		weight_zh: "练中文题面和复盘很值。别把月赛奖写进保研栏。",
		weight_en: "Excellent for Chinese statements and editorials. Do not list a monthly prize as graduate-admission credit.",
		official_url: "https://www.luogu.com.cn/",
		extra_links: [],
		sites_zh: ["线上"],
		sites_en: ["Online"],
		season: [],
		periodic: true,
		featured: false,
		popularity: 84,
		tags: [
			"洛谷",
			"Luogu",
			"月赛",
			"OI"
		]
	},
	{
		id: "nowcoder",
		slug: "nowcoder",
		name_zh: "牛客竞赛",
		name_en: "Nowcoder Contests",
		short_zh: "牛客",
		short_en: "Nowcoder",
		category: "online",
		audience: "open",
		format: {
			team: "both",
			venue: "online"
		},
		organizer_zh: "牛客网",
		organizer_en: "Nowcoder",
		summary_zh: "周赛、小白赛、挑战赛，寒暑假还有多校和训练营。题有中文，假期多校更接近区域赛训练。",
		summary_en: "Weekly rounds, beginner rounds, and challenges, plus multi-university camps in the holidays. Problems are in Chinese. The holiday series is closer to regional training.",
		rules_zh: "多数个人、线上。多校和部分挑战赛可以组队，看当场规则。",
		rules_en: "Mostly individual and online. Multi-university rounds and some challenges allow teams.",
		focus_zh: "算法，从招聘笔试风格到 ICPC 风格都有。",
		focus_en: "Algorithms, from interview style to ICPC style.",
		awards_zh: "小奖品或证书不一定有。多校名次在圈内有讨论度，学校不一定认。",
		awards_en: "Prizes and certificates are inconsistent. Multi-uni ranks are discussed in the community; schools may ignore them.",
		weight_zh: "假期多校值得打。普通周赛就当作业。",
		weight_en: "The holiday multi-uni series is worth entering. Ordinary weeklies are homework.",
		official_url: "https://ac.nowcoder.com/acm/contest/vip-index",
		extra_links: [],
		sites_zh: ["线上"],
		sites_en: ["Online"],
		season: [],
		periodic: true,
		featured: false,
		popularity: 82,
		tags: [
			"牛客",
			"Nowcoder",
			"多校",
			"周赛"
		]
	},
	{
		id: "ctf-calendar",
		slug: "ctf-calendar",
		name_zh: "国际与国内 CTF 日历",
		name_en: "CTF Calendar",
		short_zh: "CTF 日历",
		short_en: "CTF Calendar",
		category: "ctf",
		audience: "open",
		format: {
			team: "both",
			venue: "online"
		},
		organizer_zh: "各战队与安全厂商。日历由 CTFtime、SuperMatch、Hello CTF 汇总",
		organizer_en: "Clubs and security vendors. Calendars by CTFtime, SuperMatch, and Hello CTF",
		summary_zh: "不是一场比赛，是攻防赛的总日程。国际赛看 CTFtime，国内赛看 SuperMatch 或 Hello CTF。周末几乎总有 Jeopardy。",
		summary_en: "Not one contest — the schedule of them. International events live on CTFtime; Chinese events on SuperMatch or Hello CTF. A Jeopardy weekend is rarely empty.",
		rules_zh: "常见是解题赛（Jeopardy），也有攻防赛（Attack-Defense）。组队或个人看主办方。",
		rules_en: "Usually Jeopardy, sometimes Attack-Defense. Team or solo depends on the host.",
		focus_zh: "Web、Pwn、Reverse、Crypto、Misc、取证。",
		focus_en: "Web, pwn, reverse, crypto, misc, and forensics.",
		awards_zh: "各赛自己发。CTFtime 有积分权重，国内小赛很多没有。",
		awards_en: "Each event sets its own prizes. CTFtime weights rating; many small Chinese events do not.",
		weight_zh: "想打安全，用日历找下一场，而不是等学校发通知。正式奖状仍要看国赛和 CISCN。",
		weight_en: "If you play security, pick the next event off the calendar instead of waiting for a school email. Formal certificates still mean the national contests and CISCN.",
		official_url: "https://ctftime.org/",
		extra_links: [{
			label_zh: "SuperMatch 国内日历",
			label_en: "SuperMatch",
			href: "https://www.supermatch.fun/"
		}, {
			label_zh: "Hello CTF 赛事日历",
			label_en: "Hello CTF",
			href: "https://hello-ctf.com/sidebar/events.html"
		}],
		sites_zh: ["多数线上", "决赛有时在主办城市"],
		sites_en: ["Mostly online", "Finals are sometimes in the host city"],
		season: [],
		periodic: true,
		featured: true,
		popularity: 76,
		tags: [
			"CTF",
			"CTFtime",
			"攻防",
			"Jeopardy",
			"网安"
		]
	}
];
function getContest(slug) {
	return contests.find((contest) => contest.slug === slug);
}
var _0001_auth_default = "-- Better Auth schema (identity + sessions for \"Sign in with Grok\").\n--\n-- Generated by the Better Auth CLI for its Postgres adapter — DO NOT EDIT by\n-- hand. `@/lib/auth/server` runs Better Auth against these tables when\n-- DATABASE_URL is set. The columns are camelCase and MUST stay double-quoted so\n-- Postgres preserves the case Better Auth queries by.\n--\n-- Migrations in this folder are the single source of truth for your schema. They\n-- apply to Neon during the Vercel build (`npm run build`) and to the local\n-- PGLite fallback automatically on startup, so dev matches production. Applied\n-- files are recorded by name in `_migrations` and NEVER run again.\n--\n-- Put YOUR app's schema in NEW ordered files (0002_*.sql, 0003_*.sql, …), never\n-- in this one. For app tables, prefer snake_case and give per-user tables a\n-- `user_id TEXT NOT NULL` column (TEXT, not UUID — the preview dev user id is\n-- the string 'dev-user'), then scope every query to the authenticated user\n-- server-side (see the `neon` + `auth` skills and src/lib/auth/verify.server.ts).\n\ncreate table if not exists \"user\" (\n  \"id\" text not null primary key,\n  \"name\" text not null,\n  \"email\" text not null unique,\n  \"emailVerified\" boolean not null,\n  \"image\" text,\n  \"createdAt\" timestamptz default CURRENT_TIMESTAMP not null,\n  \"updatedAt\" timestamptz default CURRENT_TIMESTAMP not null\n);\n\ncreate table if not exists \"session\" (\n  \"id\" text not null primary key,\n  \"expiresAt\" timestamptz not null,\n  \"token\" text not null unique,\n  \"createdAt\" timestamptz default CURRENT_TIMESTAMP not null,\n  \"updatedAt\" timestamptz not null,\n  \"ipAddress\" text,\n  \"userAgent\" text,\n  \"userId\" text not null references \"user\" (\"id\") on delete cascade\n);\n\ncreate table if not exists \"account\" (\n  \"id\" text not null primary key,\n  \"accountId\" text not null,\n  \"providerId\" text not null,\n  \"userId\" text not null references \"user\" (\"id\") on delete cascade,\n  \"accessToken\" text,\n  \"refreshToken\" text,\n  \"idToken\" text,\n  \"accessTokenExpiresAt\" timestamptz,\n  \"refreshTokenExpiresAt\" timestamptz,\n  \"scope\" text,\n  \"password\" text,\n  \"createdAt\" timestamptz default CURRENT_TIMESTAMP not null,\n  \"updatedAt\" timestamptz not null\n);\n\ncreate table if not exists \"verification\" (\n  \"id\" text not null primary key,\n  \"identifier\" text not null,\n  \"value\" text not null,\n  \"expiresAt\" timestamptz not null,\n  \"createdAt\" timestamptz default CURRENT_TIMESTAMP not null,\n  \"updatedAt\" timestamptz default CURRENT_TIMESTAMP not null\n);\n\ncreate index if not exists \"session_userId_idx\" on \"session\" (\"userId\");\ncreate index if not exists \"account_userId_idx\" on \"account\" (\"userId\");\ncreate index if not exists \"verification_identifier_idx\" on \"verification\" (\"identifier\");\n";
var _0002_atlas_default = "create table if not exists profiles (\n  user_id text primary key references \"user\" (\"id\") on delete cascade,\n  role text not null default 'user',\n  created_at timestamptz not null default now(),\n  constraint profiles_role_check check (role in ('user', 'admin'))\n);\n\ncreate table if not exists favorites (\n  user_id text not null references \"user\" (\"id\") on delete cascade,\n  contest_slug text not null,\n  created_at timestamptz not null default now(),\n  primary key (user_id, contest_slug)\n);\n\ncreate index if not exists favorites_user_id_idx on favorites (user_id);\n\ncreate table if not exists contest_notes (\n  user_id text not null references \"user\" (\"id\") on delete cascade,\n  contest_slug text not null,\n  body text not null,\n  updated_at timestamptz not null default now(),\n  primary key (user_id, contest_slug)\n);\n\ncreate table if not exists notices (\n  id serial primary key,\n  title_zh text not null,\n  title_en text not null,\n  body_zh text not null,\n  body_en text not null,\n  author_id text not null,\n  created_at timestamptz not null default now()\n);\n";
/**
* Migration bookkeeping shared by the two appliers — `scripts/migrate.mjs`
* (deploy, `readdir`) and `src/lib/db.ts` (PGLite preview, `import.meta.glob`).
*
* Applied files are keyed by BASENAME, so the same file applies once no matter
* which directory it is globbed from. That is what makes the auth schema safe to
* copy from `migrations/auth/` into `migrations/` when an app turns sign-in on:
* a database that already has `0001_auth.sql` will not re-run it.
*
* Neither applier descends into subdirectories, so `migrations/auth/*.sql` is
* out of scope for both until it is copied up.
*/
/**
* The `_migrations` key for a migration path (or bare filename).
* @param {string} path
* @returns {string}
*/
function migrationName(path) {
	return path.split("/").pop() ?? path;
}
/**
* @param {string} path
* @returns {boolean}
*/
function isMigrationFile(path) {
	return path.endsWith(".sql");
}
/**
* Migrations in `paths` that are not yet in `applied`, in apply order.
* Non-`.sql` entries (a `readdir` also yields `migrations/auth/`) are dropped.
* @param {Iterable<string>} paths
* @param {Iterable<string>} applied
* @returns {Array<{ name: string, path: string }>}
*/
function pendingMigrations(paths, applied) {
	const done = new Set(applied);
	return [...paths].filter(isMigrationFile).map((path) => ({
		name: migrationName(path),
		path
	})).sort((a, b) => a.name.localeCompare(b.name)).filter(({ name }) => !done.has(name));
}
var rawDatabaseUrl = typeof process !== "undefined" ? process.env.DATABASE_URL : void 0;
var databaseUrl = rawDatabaseUrl && rawDatabaseUrl.trim() ? rawDatabaseUrl : void 0;
/**
* Active backend: real **Neon** when `DATABASE_URL` is set (deployed / configured
* sandbox), otherwise a local embedded **PGLite** (Postgres compiled to WASM) so
* the app has a working database even with nothing configured — the live preview
* included. Swap in Neon later by just setting `DATABASE_URL`; no code changes.
*/
var dbSource = databaseUrl ? "neon" : "pglite";
/**
* Init state lives on globalThis as promises: dev HMR creates new instances of
* this module, and two instances racing module-level state would open a second
* pool or run two concurrent PGLite migration passes (whose duplicate
* `_migrations` insert rejects — and would get memoized, poisoning every later
* `getSql()`). A failed init clears its slot so the next call retries.
*/
var globalRef = globalThis;
/**
* Result-type parity: Postgres sends every value as text plus a type OID — the
* JS value is the DRIVER's parsing choice, and pg and PGLite disagree (pg:
* int8 -> string, date -> local-midnight Date; PGLite: int8 -> BigInt, which
* JSON.stringify rejects, date -> UTC Date). Normalize both so preview and
* production return identical, JSON-safe shapes:
*   int8/bigint (incl. count(*)) -> number (past 2^53 loses precision — cast
*                                   `::text` if you ever need huge integers)
*   date                         -> 'YYYY-MM-DD' string
*   interval                     -> Postgres interval text
* numeric already comes back as a string on both (arbitrary precision).
*/
var OID_INT8 = 20;
var OID_DATE = 1082;
var OID_INTERVAL = 1186;
var identity = (v) => v;
/** Wrap a query runner in the tagged-template + `.query()` `Sql` surface. */
function toSql(run) {
	const sql = (async (strings, ...values) => {
		let text = strings[0];
		for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
		return run(text, values);
	});
	sql.query = (text, params = []) => run(text, params);
	return sql;
}
function createNeonSql() {
	globalRef.__pgSqlPromise__ ??= (async () => {
		const { Pool, types } = await import("../_libs/pg.mjs").then((n) => n.n);
		types.setTypeParser(OID_INT8, Number);
		types.setTypeParser(OID_DATE, identity);
		types.setTypeParser(OID_INTERVAL, identity);
		const pool = new Pool({ connectionString: databaseUrl });
		return toSql(async (text, params) => {
			return (await pool.query(text, params)).rows;
		});
	})().catch((err) => {
		globalRef.__pgSqlPromise__ = void 0;
		throw err;
	});
	return globalRef.__pgSqlPromise__;
}
async function createPgliteSql() {
	globalRef.__pgliteInstance__ ??= (async () => {
		const { PGlite } = await import("../_libs/electric-sql__pglite.mjs").then((n) => n.t);
		const pg = new PGlite({ parsers: {
			[OID_INT8]: Number,
			[OID_DATE]: identity,
			[OID_INTERVAL]: identity
		} });
		await pg.waitReady;
		await pg.exec("create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())");
		return pg;
	})().catch((err) => {
		globalRef.__pgliteInstance__ = void 0;
		throw err;
	});
	const pg = await globalRef.__pgliteInstance__;
	const migrate = async () => {
		const migrations = /* #__PURE__ */ Object.assign({
			"/migrations/0001_auth.sql": _0001_auth_default,
			"/migrations/0002_atlas.sql": _0002_atlas_default
		});
		const done = (await pg.query("select name from _migrations")).rows.map((r) => r.name);
		for (const { name, path } of pendingMigrations(Object.keys(migrations), done)) await pg.transaction(async (tx) => {
			await tx.exec(migrations[path]);
			await tx.query("insert into _migrations (name) values ($1)", [name]);
		});
	};
	const pass = (globalRef.__pgliteMigrateChain__ ?? Promise.resolve()).catch(() => void 0).then(migrate);
	globalRef.__pgliteMigrateChain__ = pass;
	await pass;
	return toSql(async (text, params) => {
		return (await pg.query(text, params)).rows;
	});
}
var sqlPromise = null;
async function createSql() {
	if (typeof window !== "undefined") throw new Error("@/lib/db is server-only — call getSql() from a createServerFn handler or a server route loader, never from client code.");
	return dbSource === "neon" ? createNeonSql() : createPgliteSql();
}
/**
* Get the shared, **server-only** SQL client. Neon when `DATABASE_URL` is set,
* otherwise the local PGLite fallback. Memoized — safe to call per request.
*
* Schema comes from `migrations/*.sql`, auto-applied before the first query on
* both backends — define tables there, never inline in server functions.
*/
function getSql() {
	sqlPromise ??= createSql().catch((err) => {
		sqlPromise = null;
		throw err;
	});
	return sqlPromise;
}
/**
* The shared PGLite instance (preview only), with `migrations/*.sql` applied.
* Lets Better Auth persist to the SAME embedded DB as app data in preview (via a
* Kysely dialect). Throws when `DATABASE_URL` is set (that path uses Neon).
*/
async function getPglite() {
	if (dbSource !== "pglite") throw new Error("getPglite() is only available on the PGLite fallback (no DATABASE_URL)");
	await getSql();
	const pg = await globalRef.__pgliteInstance__;
	if (!pg) throw new Error("PGLite instance failed to initialize");
	return pg;
}
/**
* Finish DB bootstrap before the server handles traffic.
*
* - **PGLite** (preview / no `DATABASE_URL`): open the in-memory DB and apply
*   `migrations/*.sql`. Idempotent — concurrent callers share one promise.
* - **Neon**: no-op (pool is created lazily on first query).
*
* Vite `configureServer` awaits this at dev startup; production imports of this
* module kick it off immediately (see bottom of file).
*/
function ensureDbReady() {
	if (dbSource !== "pglite") return Promise.resolve();
	return getSql().then(() => void 0);
}
var globalBoot = globalThis;
if (typeof window === "undefined" && dbSource === "pglite") globalBoot.__pgBootstrapPromise__ ??= ensureDbReady().catch((err) => {
	globalBoot.__pgBootstrapPromise__ = void 0;
	console.error("[db] PGLite bootstrap failed:", err);
	throw err;
});
/**
* Auth middleware for server functions — the standard way to get the caller's
* verified user id. When deployed the session cookie is same-origin and rides
* along automatically. In the live preview the client also forwards the bearer
* token (partitioned cookies) via the `.client` hook below — call sites do not
* thread it themselves.
*
*   import { createServerFn } from "@tanstack/react-start";
*   import { getSql } from "@/lib/db";
*   import { authMiddleware } from "@/lib/auth/middleware";
*
*   export const listTodos = createServerFn({ method: "GET" })
*     .middleware([authMiddleware])
*     .handler(async ({ context }) => {
*       const sql = await getSql();
*       return sql`select * from todos where user_id = ${context.userId}`;
*     });
*
* Signed out with auth on (live preview included) -> throws `UnauthorizedError`
* (see `verify.server.ts`). With auth disabled (`VITE_AUTH_ENABLED=false`, the
* shipped default) it resolves the shared dev user — but throws instead when a
* `DATABASE_URL` is also set, so an app without sign-in must not use this at
* all. On the auth-on path, use it on every server function that touches
* per-user data and scope every query by `context.userId`.
*/
var authMiddleware = createMiddleware({ type: "function" }).client(async ({ next }) => {
	const { getBearerToken } = await import("./client-1vAx-gM_.mjs").then((n) => n.n);
	return next({ sendContext: { bearerToken: getBearerToken() ?? void 0 } });
}).server(async ({ next, context }) => {
	const { assertSameSiteRequest } = await import("./isolation.server-CGNg1r0B.mjs");
	const { requireUserId } = await import("./verify.server-COnrZp82.mjs");
	assertSameSiteRequest();
	return next({ context: { userId: await requireUserId(context.bearerToken) } });
});
//#endregion
export { getPglite as a, getContest as i, contests as n, getSql as o, ensureDbReady as r, authMiddleware as t };
