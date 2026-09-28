import { o as __toESM } from "../_runtime.mjs";
import { C as useRouter, S as useNavigate, Z as require_react, _ as lazyRouteComponent, b as Link, d as Scripts, f as HeadContent, g as Outlet, h as createRouter, p as useRouterState, v as createFileRoute, w as require_jsx_runtime, y as createRootRoute } from "../_libs/@tanstack/react-router+[...].mjs";
import { a as getServerFnById, i as TSS_SERVER_FUNCTION, r as createServerFn, s as __exportAll } from "./ssr.mjs";
import { n as contests, t as authMiddleware } from "./middleware-Bo5QM-5l.mjs";
import { L as string, N as number, P as object, R as union, j as literal } from "../_libs/@better-auth/core+[...].mjs";
import { i as signOut, t as authClient } from "./client-1vAx-gM_.mjs";
import { a as hasGateSessionMarker, n as auth } from "./server-DK-PNOcR.mjs";
import { n as TriangleAlert, r as Menu, t as X } from "../_libs/lucide-react.mjs";
import { t as clsx } from "../_libs/clsx.mjs";
import { t as twMerge } from "../_libs/tailwind-merge.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/use-current-user-BYyFvsCd.js
/**
* Current user + loading state. Same behavior in live preview and when deployed:
*   - Auth enabled -> the real signed-in user; `user` is `null` while
*                            the session resolves (`isPending: true`) and when
*                            signed out (`isPending: false`). Session comes from
*                            Better Auth `useSession()` → `/api/auth/get-session`
*                            (cookie when deployed; bearer in live preview).
*   - Auth disabled (`VITE_AUTH_ENABLED=false`) -> `DEV_USER`, never pending.
*
* Protect a route by waiting out `isPending` before acting on `user` —
* redirecting on `user: null` alone bounces signed-in visitors to sign-in on
* every hard reload:
*
*   import { RedirectToSignIn } from "@/lib/auth/gates";
*   const { user, isPending } = useCurrentUserState();
*   if (isPending) return null;              // still resolving — don't redirect yet
*   if (!user) return <RedirectToSignIn />;  // definitely signed out
*
* `authEnabled` is a module-level constant fixed at load, so the guarded hook
* call keeps a stable hook order across every render of a given component.
*/
function useCurrentUserState() {
	const { data, isPending } = authClient.useSession();
	const user = data?.user;
	return {
		user: user ? {
			id: user.id,
			displayName: user.name ?? null,
			primaryEmail: user.email ?? null,
			profileImageUrl: user.image ?? null,
			isDevFallback: false
		} : null,
		isPending
	};
}
/**
* Convenience view of `useCurrentUserState().user` for display (e.g.
* `user?.displayName ?? "Guest"`). NOTE: `null` means *loading OR signed out* —
* for redirects/guards use `useCurrentUserState()` and check `isPending`.
*/
function useCurrentUser() {
	return useCurrentUserState().user;
}
//#endregion
//#region node_modules/.nitro/vite/services/ssr/assets/atlas-state-B4GbaC-C.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var createSsrRpc = (functionId) => {
	const url = "/_serverFn/" + functionId;
	const serverFnMeta = { id: functionId };
	const fn = async (...args) => {
		return (await getServerFnById(functionId, { origin: "server" }))(...args);
	};
	return Object.assign(fn, {
		url,
		serverFnMeta,
		[TSS_SERVER_FUNCTION]: true
	});
};
var slugs = new Set(contests.map((contest) => contest.slug));
function asSlug(value) {
	if (typeof value !== "string" || !slugs.has(value)) throw new Error("Unknown contest");
	return value;
}
function clip(value, max) {
	return typeof value === "string" ? value.trim().slice(0, max) : "";
}
var listNotices = createServerFn({ method: "GET" }).handler(createSsrRpc("cf093036e1809343a3f3f44d48670d93ee47c82e2b9b379dad55362193039c60"));
var getMyAtlas = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(createSsrRpc("4dd0a0be41aa6f8d451d31f10b5fee78a700c46ea657cd049b7b6e30a304c226"));
var toggleFavorite = createServerFn({ method: "POST" }).validator(asSlug).middleware([authMiddleware]).handler(createSsrRpc("355e40c1eef593924f6c5d830f4f9a075ce85709e3f63ddff4e87016b8b7346d"));
var getMyNote = createServerFn({ method: "GET" }).validator(asSlug).middleware([authMiddleware]).handler(createSsrRpc("604084ebada218bfa557eff7c094484f6a405977166b3794767ccc726d2e6367"));
var saveMyNote = createServerFn({ method: "POST" }).validator((input) => {
	if (!input || typeof input !== "object") throw new Error("Bad input");
	const raw = input;
	return {
		slug: asSlug(raw.slug),
		body: clip(raw.body, 500)
	};
}).middleware([authMiddleware]).handler(createSsrRpc("9886b4f139829d9873e9c9e968308b746bce6dd6c8736ee1085c2d0674e36e53"));
var adminOverview = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(createSsrRpc("7bf3cd21da6a414e6005a1a843d9dd69da6fd834254e3f41592adde77b1bf658"));
var setUserRole = createServerFn({ method: "POST" }).validator((input) => {
	if (!input || typeof input !== "object") throw new Error("Bad input");
	const raw = input;
	if (typeof raw.userId !== "string" || raw.userId.length < 1 || raw.userId.length > 128) throw new Error("Bad input");
	if (raw.role !== "admin" && raw.role !== "user") throw new Error("Bad input");
	return {
		userId: raw.userId,
		role: raw.role
	};
}).middleware([authMiddleware]).handler(createSsrRpc("44c3a7a0c20e047f807c6aeb67ec359673ed343bb637e60817e2a563b3c71387"));
var createNotice = createServerFn({ method: "POST" }).validator((input) => {
	if (!input || typeof input !== "object") throw new Error("Bad input");
	const raw = input;
	const notice = {
		titleZh: clip(raw.titleZh, 80),
		titleEn: clip(raw.titleEn, 80),
		bodyZh: clip(raw.bodyZh, 600),
		bodyEn: clip(raw.bodyEn, 600)
	};
	if (!notice.titleZh || !notice.titleEn || !notice.bodyZh || !notice.bodyEn) throw new Error("Missing fields");
	return notice;
}).middleware([authMiddleware]).handler(createSsrRpc("58c21a384f097fabf2fdc336f10771a0fd48d4f17bde587eaaccc30c1bde3c42"));
var deleteNotice = createServerFn({ method: "POST" }).validator((id) => {
	const value = typeof id === "number" ? id : Number(id);
	if (!Number.isInteger(value) || value < 1) throw new Error("Bad input");
	return value;
}).middleware([authMiddleware]).handler(createSsrRpc("9c86d5339edbbac45904510b4b6055c8d0d366d8acead7874ca0a29454436e2e"));
var AtlasContext = (0, import_react.createContext)(null);
function AtlasProvider({ children }) {
	const { user, isPending } = useCurrentUserState();
	const [role, setRole] = (0, import_react.useState)(null);
	const [slugs, setSlugs] = (0, import_react.useState)([]);
	const [ready, setReady] = (0, import_react.useState)(false);
	const userId = user?.id ?? null;
	(0, import_react.useEffect)(() => {
		if (isPending) return;
		if (!userId) {
			setRole(null);
			setSlugs([]);
			setReady(true);
			return;
		}
		let cancel = false;
		setReady(false);
		getMyAtlas().then((me) => {
			if (cancel) return;
			setRole(me.role);
			setSlugs(me.slugs);
			setReady(true);
		}).catch(() => {
			if (cancel) return;
			setRole(null);
			setSlugs([]);
			setReady(true);
		});
		return () => {
			cancel = true;
		};
	}, [isPending, userId]);
	const toggle = (0, import_react.useCallback)((slug) => {
		if (!userId) return;
		setSlugs((current) => current.includes(slug) ? current.filter((item) => item !== slug) : [slug, ...current]);
		toggleFavorite({ data: slug }).then((result) => {
			setSlugs((current) => {
				const without = current.filter((item) => item !== slug);
				return result.favorited ? [slug, ...without] : without;
			});
		}).catch(() => {
			getMyAtlas().then((me) => setSlugs(me.slugs)).catch(() => void 0);
		});
	}, [userId]);
	const value = (0, import_react.useMemo)(() => ({
		authPending: isPending,
		signedIn: Boolean(user),
		ready: isPending ? false : ready,
		role,
		slugs,
		toggle
	}), [
		isPending,
		ready,
		role,
		slugs,
		toggle,
		user
	]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AtlasContext.Provider, {
		value,
		children
	});
}
function useAtlas() {
	const value = (0, import_react.useContext)(AtlasContext);
	if (!value) throw new Error("useAtlas must be used inside AtlasProvider");
	return value;
}
//#endregion
//#region node_modules/.nitro/vite/services/ssr/assets/router-DwUkmhUo.js
var FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";
function errorMessage(error) {
	if (error instanceof Error && error.message) return error.message;
	if (typeof error === "string" && error) return error;
	return FALLBACK_MESSAGE;
}
function AppErrorComponent({ error }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
				className: "text-red-500",
				"aria-hidden": "true",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TriangleAlert, {
					className: "size-10",
					strokeWidth: 2
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-lg font-semibold",
				children: "Something went wrong"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "max-w-md text-sm break-words text-zinc-500 dark:text-zinc-400",
				children: errorMessage(error)
			})
		]
	});
}
/**
* App-wide client provider mounted once near the root (in `src/routes/__root.tsx`):
*
*   <AuthProvider><Outlet /></AuthProvider>
*
* Better Auth's React client (`@/lib/auth/client`) needs NO context provider —
* its `useSession()` works standalone — so this is a passthrough today. It's
* kept as the single, stable mount point for any future client-side providers
* (e.g. a toast or theme provider) without churning the root shell.
*/
function AuthProvider({ children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_jsx_runtime.Fragment, { children });
}
var CONNECTOR_TOKEN_READY_EVENT = "grok:connector-token-ready";
function isGrokEmbedderOrigin(origin) {
	try {
		const url = new URL(origin);
		if (url.protocol !== "https:" && url.protocol !== "http:") return false;
		const host = url.hostname.toLowerCase();
		if (host === "grok.com" || host.endsWith(".grok.com")) return true;
		if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return true;
		return false;
	} catch {
		return false;
	}
}
function isSandboxPreviewGuestHost(hostname) {
	const host = hostname.toLowerCase();
	return host === "grok-sandbox.com" || host.endsWith(".grok-sandbox.com");
}
function isRemintPreviewPair(guestHost, parentHost) {
	const guest = guestHost.toLowerCase();
	const parent = parentHost.toLowerCase();
	const i = guest.indexOf(".preview.");
	if (i <= 0) return false;
	const label = guest.slice(0, i);
	const rest = guest.slice(i + 9);
	if (label.includes(".") || !rest.includes(".")) return false;
	return parent === rest || parent === `grok.${rest}`;
}
function resolveParentEmbedderOrigin(parentIsSelf, referrer, ancestorOrigin, guestHostname = "") {
	if (parentIsSelf) return null;
	for (const candidate of [referrer, ancestorOrigin ?? ""].filter(Boolean)) try {
		const url = new URL(candidate.includes("://") ? candidate : `https://${candidate}`);
		if (url.protocol !== "https:" && url.protocol !== "http:") continue;
		if (isGrokEmbedderOrigin(url.origin)) return url.origin;
		if (isSandboxPreviewGuestHost(guestHostname) || isRemintPreviewPair(guestHostname, url.hostname)) return url.origin;
	} catch {}
	return null;
}
/**
* Guest side of the grok-web ↔ sandbox preview postMessage bridge.
*
* Activates only when this page is framed by an allowlisted Grok embedder.
* Top-level runs (download/export, local `npm run dev`, deployed sites) noop.
*/
var PREVIEW_BRIDGE_CHANNEL = "grok-preview-bridge";
var EnvelopeSchema = object({
	channel: literal(PREVIEW_BRIDGE_CHANNEL),
	version: number().int().positive(),
	type: string().min(1)
});
var HelloSchema = EnvelopeSchema.extend({ type: literal("hello") });
var NavigateSchema = EnvelopeSchema.extend({
	type: literal("navigate"),
	path: string().min(1)
});
var HistorySchema = EnvelopeSchema.extend({
	type: literal("history"),
	delta: union([literal(-1), literal(1)])
});
var ConnectorTokenReadySchema = EnvelopeSchema.extend({ type: literal("connector-token-ready") });
function isSafeBridgePath(path) {
	if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
	try {
		return new URL(path, "https://preview.invalid").origin === "https://preview.invalid";
	} catch {
		return false;
	}
}
/**
* Origin of the Grok embedder framing this page, or null when the page runs
* top-level (download/export, local `npm run dev`, deployed sites) or under a
* non-Grok parent. Client-only; null during SSR.
*/
function resolveCurrentEmbedderOrigin() {
	if (typeof window === "undefined") return null;
	const ancestorOrigin = typeof location.ancestorOrigins !== "undefined" && location.ancestorOrigins.length > 0 ? location.ancestorOrigins[0] : null;
	return resolveParentEmbedderOrigin(window.parent === window, document.referrer, ancestorOrigin, window.location.hostname);
}
/**
* Install host↔guest messaging. Returns a dispose function.
* Noops (returns a no-op dispose) when not embedded under a Grok parent.
*/
function installPreviewHostBridge(options = {}) {
	const parentOrigin = resolveCurrentEmbedderOrigin();
	if (parentOrigin === null) return () => {};
	const ROOT_STATE_KEY = "__grokPreviewBridgeRoot";
	const originalPushState = window.history.pushState.bind(window.history);
	const originalReplaceState = window.history.replaceState.bind(window.history);
	const isAtHistoryRoot = () => {
		const state = window.history.state;
		return Boolean(state && typeof state === "object" && state[ROOT_STATE_KEY] === true);
	};
	try {
		const current = window.history.state;
		if (!(current !== null && typeof current === "object" && Object.prototype.hasOwnProperty.call(current, ROOT_STATE_KEY))) {
			const isRoot = window.history.length <= 1;
			originalReplaceState(current && typeof current === "object" ? {
				...current,
				[ROOT_STATE_KEY]: isRoot
			} : { [ROOT_STATE_KEY]: isRoot }, "", window.location.href);
		}
	} catch {}
	const post = (message) => {
		window.parent.postMessage(message, parentOrigin);
	};
	const reportLocation = () => {
		post({
			channel: PREVIEW_BRIDGE_CHANNEL,
			version: 1,
			type: "location",
			path: window.location.pathname || "/",
			search: window.location.search,
			hash: window.location.hash
		});
	};
	const reportRoutes = () => {
		const paths = options.getRoutePaths?.() ?? [];
		post({
			channel: PREVIEW_BRIDGE_CHANNEL,
			version: 1,
			type: "routes",
			paths
		});
	};
	const defaultNavigate = (path) => {
		if (!isSafeBridgePath(path)) return;
		try {
			const url = new URL(path, window.location.origin);
			if (url.origin !== window.location.origin) return;
			const next = `${url.pathname}${url.search}${url.hash}`;
			window.history.pushState(window.history.state, "", next);
			window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
		} catch {}
	};
	const navigate = (path) => {
		if (!isSafeBridgePath(path)) return;
		if (options.navigate) {
			options.navigate(path);
			return;
		}
		defaultNavigate(path);
	};
	const announce = () => {
		reportLocation();
		reportRoutes();
		post({
			channel: PREVIEW_BRIDGE_CHANNEL,
			version: 1,
			type: "ready"
		});
	};
	const onHello = (data) => {
		if (!HelloSchema.safeParse(data).success) return;
		announce();
	};
	const onNavigate = (data) => {
		const parsed = NavigateSchema.safeParse(data);
		if (!parsed.success) return;
		navigate(parsed.data.path);
		queueMicrotask(reportLocation);
	};
	const onHistory = (data) => {
		const parsed = HistorySchema.safeParse(data);
		if (!parsed.success) return;
		if (parsed.data.delta === -1 && isAtHistoryRoot()) return;
		window.history.go(parsed.data.delta);
	};
	const onConnectorTokenReady = (data) => {
		if (!ConnectorTokenReadySchema.safeParse(data).success) return;
		window.dispatchEvent(new Event(CONNECTOR_TOKEN_READY_EVENT));
	};
	const hostMessageHandlers = /* @__PURE__ */ new Map([
		["hello", onHello],
		["navigate", onNavigate],
		["history", onHistory],
		["connector-token-ready", onConnectorTokenReady]
	]);
	const onMessage = (event) => {
		if (event.source !== window.parent) return;
		if (event.origin !== parentOrigin) return;
		const envelope = EnvelopeSchema.safeParse(event.data);
		if (!envelope.success || envelope.data.version !== 1) return;
		hostMessageHandlers.get(envelope.data.type)?.(event.data);
	};
	const onPopState = () => {
		reportLocation();
	};
	const onHashChange = () => {
		reportLocation();
	};
	window.history.pushState = (data, unused, url) => {
		const next = data && typeof data === "object" ? {
			...data,
			[ROOT_STATE_KEY]: false
		} : data;
		originalPushState(next, unused, url);
		reportLocation();
	};
	window.history.replaceState = (data, unused, url) => {
		const next = isAtHistoryRoot() ? {
			...data && typeof data === "object" ? data : {},
			[ROOT_STATE_KEY]: true
		} : data;
		originalReplaceState(next, unused, url);
		reportLocation();
	};
	window.addEventListener("message", onMessage);
	window.addEventListener("popstate", onPopState);
	window.addEventListener("hashchange", onHashChange);
	announce();
	return () => {
		window.removeEventListener("message", onMessage);
		window.removeEventListener("popstate", onPopState);
		window.removeEventListener("hashchange", onHashChange);
		window.history.pushState = originalPushState;
		window.history.replaceState = originalReplaceState;
	};
}
/** Collect static path patterns from a TanStack route tree (best-effort). */
function collectRoutePathsFromTree(routeTree) {
	const paths = /* @__PURE__ */ new Set();
	const walk = (node) => {
		if (!node || typeof node !== "object") return;
		const record = node;
		const full = typeof record.fullPath === "string" ? record.fullPath : typeof record.path === "string" ? record.path : null;
		if (full !== null && full !== "") paths.add(full.startsWith("/") ? full : `/${full}`);
		else if (full === "") paths.add("/");
		const children = record.children;
		if (Array.isArray(children)) for (const child of children) walk(child);
		else if (children && typeof children === "object") for (const child of Object.values(children)) walk(child);
	};
	walk(routeTree);
	return [...paths];
}
/**
* Mount once in `__root.tsx` so the Grok preview chrome can drive navigation
* (and later receive registered routes). Noops when the app is not embedded.
*/
function PreviewHostBridge() {
	const router = useRouter();
	(0, import_react.useEffect)(() => {
		return installPreviewHostBridge({
			navigate: (path) => {
				router.history.push(path);
			},
			getRoutePaths: () => collectRoutePathsFromTree(router.routeTree)
		});
	}, [router]);
	return null;
}
var dictionary = {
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
		aboutLead: "赛图把国内常见计算机比赛的介绍和大致时间放在一处：信奥、ICPC / CCPC、蓝桥、设计开发、系统、安全和在线周赛。日期能精确的写精确，只能精确到月份的就标明是惯例。",
		sourcesTitle: "数据从哪来",
		statusTitle: "状态怎么算",
		statusBody: "正在报名：今天落在报名区间。进行中：今天落在初赛、分站、决赛或赛季窗口。即将开始：后面还有节点，但今天不在窗口里。本季已结束：列出的节点都过去了。周期性：每周或每月都有，不占一个决赛日。",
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
		passwordHint: "密码至少 8 位。",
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
		firstAdmin: "第一个打开站点的账号会成为管理员。",
		lastAdmin: "至少留一个管理员。",
		missingFields: "中英文标题和正文都要填。",
		working: "处理中",
		months: [
			"1月",
			"2月",
			"3月",
			"4月",
			"5月",
			"6月",
			"7月",
			"8月",
			"9月",
			"10月",
			"11月",
			"12月"
		],
		phase: {
			registration: "报名",
			prelim: "初赛",
			regional: "分站",
			final: "决赛",
			contest: "比赛",
			workshop: "赛季"
		}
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
		aboutLead: "Contest Atlas keeps introductions and rough calendars for the computer contests students in China actually meet: olympiad, ICPC / CCPC, Lanqiao, design and software, systems, security, and the weekly online series. Precise dates stay precise. Month-only habits are labeled as habits.",
		sourcesTitle: "Where the dates come from",
		statusTitle: "How status is decided",
		statusBody: "Registration open: today sits inside a registration window. In progress: today sits inside a qualifier, regional, final, or season window. Coming up: a later node exists, and today is outside it. Season over: every listed node is in the past. Recurring: weekly or monthly, with no single final day.",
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
		passwordHint: "Use at least 8 characters.",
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
		firstAdmin: "The first account to open the site becomes the admin.",
		lastAdmin: "Keep at least one admin.",
		missingFields: "Titles and bodies in both languages are required.",
		working: "Working",
		months: [
			"Jan",
			"Feb",
			"Mar",
			"Apr",
			"May",
			"Jun",
			"Jul",
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec"
		],
		phase: {
			registration: "Registration",
			prelim: "Qualifier",
			regional: "Regional",
			final: "Final",
			contest: "Contest",
			workshop: "Season"
		}
	}
};
var STORAGE_KEY = "atlas-lang";
var I18nContext = (0, import_react.createContext)(null);
function readInitial() {
	if (typeof window === "undefined") return "zh";
	const query = new URLSearchParams(window.location.search).get("lang");
	if (query === "en" || query === "zh") return query;
	const saved = localStorage.getItem(STORAGE_KEY);
	if (saved === "en" || saved === "zh") return saved;
	return "zh";
}
function I18nProvider({ children }) {
	const [lang, setLangState] = (0, import_react.useState)("zh");
	(0, import_react.useEffect)(() => {
		const next = readInitial();
		setLangState(next);
		document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
	}, []);
	const setLang = (0, import_react.useCallback)((next) => {
		setLangState(next);
		localStorage.setItem(STORAGE_KEY, next);
		document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
		const url = new URL(window.location.href);
		url.searchParams.set("lang", next);
		window.history.replaceState(window.history.state, "", url);
	}, []);
	const value = (0, import_react.useMemo)(() => ({
		lang,
		t: dictionary[lang],
		setLang
	}), [lang]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(I18nContext.Provider, {
		value,
		children
	});
}
function useI18n() {
	const value = (0, import_react.useContext)(I18nContext);
	if (!value) throw new Error("useI18n must be used inside I18nProvider");
	return value;
}
function cn(...inputs) {
	return twMerge(clsx(inputs));
}
var links = [
	{
		to: "/",
		key: "navHome"
	},
	{
		to: "/contest",
		key: "navContests"
	},
	{
		to: "/calendar",
		key: "navCalendar"
	},
	{
		to: "/about",
		key: "navAbout"
	}
];
var categories = [
	{
		id: "oi",
		key: "catOi"
	},
	{
		id: "algorithm",
		key: "catAlgorithm"
	},
	{
		id: "ctf",
		key: "catCtf"
	},
	{
		id: "systems",
		key: "catSystems"
	},
	{
		id: "dev",
		key: "catDev"
	},
	{
		id: "online",
		key: "catOnline"
	}
];
function Shell({ children }) {
	const { lang, setLang, t } = useI18n();
	const navigate = useNavigate();
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	const category = useRouterState({ select: (state) => {
		const search = state.location.search;
		return typeof search.category === "string" ? search.category : void 0;
	} });
	const [open, setOpen] = (0, import_react.useState)(false);
	const [q, setQ] = (0, import_react.useState)("");
	const atlas = useAtlas();
	const user = useCurrentUser();
	const onSearch = (event) => {
		event.preventDefault();
		setOpen(false);
		navigate({
			to: "/contest",
			search: {
				q: q.trim() || void 0,
				lang
			}
		});
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "min-h-screen bg-bg text-fg",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
				className: "sticky top-0 z-20 border-b border-fg/10 bg-bg/95 backdrop-blur",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "mx-auto flex max-w-6xl items-center gap-3 px-4 py-3",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Link, {
								to: "/",
								search: { lang },
								className: "flex items-center gap-2",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "grid size-9 place-items-center rounded-lg border border-accent/60 text-accent",
									"aria-hidden": "true",
									children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", {
										viewBox: "0 0 24 24",
										className: "size-5",
										fill: "none",
										stroke: "currentColor",
										strokeWidth: "1.6",
										children: [
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", {
												x: "3",
												y: "3",
												width: "18",
												height: "18",
												rx: "3"
											}),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 12h18M12 3v18" }),
											/* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", {
												cx: "16",
												cy: "8",
												r: "1.4",
												fill: "currentColor",
												stroke: "none"
											})
										]
									})
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-base font-semibold",
									children: t.brand
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("nav", {
								className: "ml-4 hidden items-center gap-1 md:flex",
								children: links.map((link) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
									to: link.to,
									search: { lang },
									className: cn("inline-flex h-11 items-center rounded-lg px-3 text-sm", pathname === link.to ? "bg-surface text-fg" : "text-muted hover:text-fg"),
									children: t[link.key]
								}, link.to))
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
								onSubmit: onSearch,
								className: "ml-auto hidden min-w-0 flex-1 items-center justify-end gap-2 md:flex",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
									className: "sr-only",
									htmlFor: "atlas-search",
									children: t.search
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
									id: "atlas-search",
									value: q,
									onChange: (event) => setQ(event.target.value),
									placeholder: t.searchPlaceholder,
									className: "h-11 w-full max-w-xs rounded-lg border border-fg/15 bg-surface px-3 text-base text-fg placeholder:text-muted"
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "ml-auto flex items-center gap-1 md:ml-2",
								children: [
									/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
										className: "hidden items-center gap-1 md:flex",
										children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AuthLinks, {
											lang,
											atlas,
											t,
											pathname
										}), atlas.signedIn ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SignOutControl, { className: "inline-flex h-11 items-center rounded-lg px-2 text-sm text-muted" }) : null]
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
										type: "button",
										onClick: () => setLang(lang === "zh" ? "en" : "zh"),
										className: "inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm font-medium",
										children: lang === "zh" ? "English" : "中文"
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AuthMark, {
										lang,
										pending: atlas.authPending,
										signedIn: atlas.signedIn,
										name: user?.displayName ?? user?.primaryEmail ?? t.navAccount,
										image: user?.profileImageUrl ?? null
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
										type: "button",
										className: "inline-flex size-11 items-center justify-center rounded-lg border border-fg/15 md:hidden",
										"aria-expanded": open,
										"aria-label": open ? t.close : t.menu,
										onClick: () => setOpen((value) => !value),
										children: open ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(X, { className: "size-5" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Menu, { className: "size-5" })
									})
								]
							})
						]
					}),
					open ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "space-y-3 border-t border-fg/10 px-4 py-3 md:hidden",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("form", {
							onSubmit: onSearch,
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
								value: q,
								onChange: (event) => setQ(event.target.value),
								placeholder: t.searchPlaceholder,
								className: "h-11 w-full rounded-lg border border-fg/15 bg-surface px-3 text-base"
							})
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "grid grid-cols-2 gap-2",
							children: [
								links.map((link) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
									to: link.to,
									search: { lang },
									onClick: () => setOpen(false),
									className: "inline-flex h-11 items-center justify-center rounded-lg bg-surface text-sm",
									children: t[link.key]
								}, link.to)),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AuthLinks, {
									lang,
									atlas,
									t,
									pathname,
									stacked: true,
									onNavigate: () => setOpen(false)
								}),
								atlas.signedIn ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SignOutControl, {
									className: "col-span-2 inline-flex h-11 items-center justify-center rounded-lg border border-fg/15 text-sm",
									onDone: () => setOpen(false)
								}) : null
							]
						})]
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("nav", {
						"aria-label": t.category,
						className: "border-t border-fg/10",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "chip-scroll mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-2",
							children: categories.map((item) => {
								const active = pathname === "/contest" && category === item.id;
								return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
									to: "/contest",
									search: {
										category: item.id,
										lang
									},
									className: cn("inline-flex h-11 shrink-0 items-center rounded-lg border px-3 text-sm", active ? "border-accent bg-accent text-bg" : "border-fg/15 text-muted hover:text-fg"),
									children: t[item.key]
								}, item.id);
							})
						})
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("main", {
				className: "mx-auto w-full max-w-6xl px-4 py-6",
				children
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("footer", {
				className: "border-t border-fg/10",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mx-auto max-w-6xl px-4 py-6 text-sm leading-relaxed text-muted",
					children: t.disclaimer
				})
			})
		]
	});
}
function AuthLinks({ lang, atlas, t, pathname, stacked = false, onNavigate }) {
	const item = stacked ? "inline-flex h-11 items-center justify-center rounded-lg bg-surface px-3 text-sm" : "inline-flex h-11 items-center rounded-lg px-3 text-sm text-muted hover:text-fg";
	if (atlas.authPending) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: cn("h-11 animate-pulse rounded-lg bg-surface", stacked ? "col-span-2" : "w-16") });
	if (!atlas.signedIn) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
		to: "/login",
		search: { lang },
		onClick: onNavigate,
		className: cn(item, stacked && "col-span-2", pathname === "/login" && !stacked && "bg-surface text-fg"),
		children: t.signIn
	});
	const items = [
		{
			to: "/saved",
			label: t.navSaved
		},
		{
			to: "/account",
			label: t.navAccount
		},
		...atlas.role === "admin" ? [{
			to: "/admin",
			label: t.navAdmin
		}] : []
	];
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_jsx_runtime.Fragment, { children: items.map((itemLink) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
		to: itemLink.to,
		search: { lang },
		onClick: onNavigate,
		className: cn(item, pathname === itemLink.to && !stacked && "bg-surface text-fg"),
		children: itemLink.label
	}, itemLink.to)) });
}
var subscribeToNothing = () => () => {};
var noGateSessionOnServer = () => false;
function AuthMark({ lang, pending, signedIn, name, image }) {
	const { t } = useI18n();
	if (pending) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: "size-11 animate-pulse rounded-full bg-surface",
		"aria-hidden": "true"
	});
	if (!signedIn) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
		to: "/login",
		search: { lang },
		className: "inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm font-medium md:hidden",
		children: t.signIn
	});
	const letter = name.trim().charAt(0).toUpperCase() || "?";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
		to: "/account",
		search: { lang },
		"aria-label": t.navAccount,
		className: "grid size-11 place-items-center overflow-hidden rounded-full bg-accent text-sm font-semibold text-bg",
		children: image ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", {
			src: image,
			alt: "",
			className: "size-11 object-cover"
		}) : letter
	});
}
function SignOutControl({ className, onDone }) {
	const { t } = useI18n();
	const [busy, setBusy] = (0, import_react.useState)(false);
	if ((0, import_react.useSyncExternalStore)(subscribeToNothing, hasGateSessionMarker, noGateSessionOnServer)) return null;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		type: "button",
		disabled: busy,
		className,
		onClick: () => {
			setBusy(true);
			onDone?.();
			signOut().catch(() => setBusy(false));
		},
		children: busy ? t.working : t.signOut
	});
}
var styles_default = "/assets/styles-80IczdkL.css";
var Route$10 = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1"
			},
			{ title: "赛图 Contest Atlas" },
			{
				name: "description",
				content: "计算机竞赛介绍与赛程。Contest introductions and schedules."
			},
			{
				name: "theme-color",
				content: "#0b0f14"
			}
		],
		links: [
			{
				rel: "icon",
				type: "image/svg+xml",
				href: "/favicon.svg"
			},
			{
				rel: "stylesheet",
				href: styles_default
			},
			{
				rel: "preconnect",
				href: "https://fonts.googleapis.com"
			},
			{
				rel: "stylesheet",
				href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
			},
			{
				rel: "manifest",
				href: "/__grok/manifest.webmanifest"
			},
			{
				rel: "apple-touch-icon",
				href: "/__grok/icon-180.png"
			}
		]
	}),
	component: () => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("html", {
		lang: "zh-CN",
		suppressHydrationWarning: true,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("head", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(HeadContent, {}) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("body", { children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PreviewHostBridge, {}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AuthProvider, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(I18nProvider, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AtlasProvider, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Shell, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outlet, {}) }) }) }) }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Scripts, {})
		] })]
	})
});
var $$splitComponentImporter$8 = () => import("./routes-BWX-fcPy.mjs");
var Route$9 = createFileRoute("/")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	loader: async () => {
		try {
			return { notices: await listNotices() };
		} catch {
			return { notices: [] };
		}
	},
	component: lazyRouteComponent($$splitComponentImporter$8, "component")
});
var $$splitComponentImporter$7 = () => import("./about-6dndH0LJ.mjs");
var Route$8 = createFileRoute("/about")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter$7, "component")
});
var $$splitComponentImporter$6 = () => import("./account-ChYzz5Do.mjs");
var Route$7 = createFileRoute("/account")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter$6, "component")
});
var $$splitComponentImporter$5 = () => import("./admin-CgR9Noee.mjs");
var Route$6 = createFileRoute("/admin")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter$5, "component")
});
var $$splitComponentImporter$4 = () => import("./calendar-d6MRGpgF.mjs");
var Route$5 = createFileRoute("/calendar")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter$4, "component")
});
var $$splitComponentImporter$3 = () => import("./login-DnzRDsKQ.mjs");
var Route$4 = createFileRoute("/login")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter$3, "component")
});
var $$splitComponentImporter$2 = () => import("./saved-DbLMiEvc.mjs");
var Route$3 = createFileRoute("/saved")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter$2, "component")
});
var $$splitComponentImporter$1 = () => import("./contest-Cp6WAuXb.mjs");
function readQuery(search) {
	const month = Number(search.month);
	const year = Number(search.year);
	const sort = search.sort;
	return {
		q: typeof search.q === "string" && search.q ? search.q : void 0,
		category: typeof search.category === "string" ? search.category : void 0,
		audience: typeof search.audience === "string" ? search.audience : void 0,
		team: typeof search.team === "string" ? search.team : void 0,
		venue: typeof search.venue === "string" ? search.venue : void 0,
		status: typeof search.status === "string" ? search.status : void 0,
		month: month >= 1 && month <= 12 ? month : void 0,
		year: year >= 2020 && year <= 2035 ? year : void 0,
		sort: sort === "deadline" || sort === "hot" || sort === "start" ? sort : void 0,
		saved: search.saved === true || search.saved === "1" || search.saved === "true" ? true : void 0,
		lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0
	};
}
var Route$2 = createFileRoute("/contest/")({
	validateSearch: (search) => readQuery(search),
	component: lazyRouteComponent($$splitComponentImporter$1, "component")
});
var $$splitComponentImporter = () => import("../_slug-DNafiMi9.mjs");
var Route$1 = createFileRoute("/contest/$slug")({
	validateSearch: (search) => ({ lang: search.lang === "en" || search.lang === "zh" ? search.lang : void 0 }),
	component: lazyRouteComponent($$splitComponentImporter, "component")
});
var Route = createFileRoute("/api/auth/$")({ server: { handlers: {
	GET: ({ request }) => auth.handler(request),
	POST: ({ request }) => auth.handler(request)
} } });
var IndexRoute = Route$9.update({
	id: "/",
	path: "/",
	getParentRoute: () => Route$10
});
var AboutRoute = Route$8.update({
	id: "/about",
	path: "/about",
	getParentRoute: () => Route$10
});
var AccountRoute = Route$7.update({
	id: "/account",
	path: "/account",
	getParentRoute: () => Route$10
});
var AdminRoute = Route$6.update({
	id: "/admin",
	path: "/admin",
	getParentRoute: () => Route$10
});
var CalendarRoute = Route$5.update({
	id: "/calendar",
	path: "/calendar",
	getParentRoute: () => Route$10
});
var LoginRoute = Route$4.update({
	id: "/login",
	path: "/login",
	getParentRoute: () => Route$10
});
var SavedRoute = Route$3.update({
	id: "/saved",
	path: "/saved",
	getParentRoute: () => Route$10
});
var ContestIndexRoute = Route$2.update({
	id: "/contest/",
	path: "/contest/",
	getParentRoute: () => Route$10
});
var rootRouteChildren = {
	IndexRoute,
	AboutRoute,
	AccountRoute,
	AdminRoute,
	CalendarRoute,
	LoginRoute,
	SavedRoute,
	ContestSlugRoute: Route$1.update({
		id: "/contest/$slug",
		path: "/contest/$slug",
		getParentRoute: () => Route$10
	}),
	ContestIndexRoute,
	ApiAuthSplatRoute: Route.update({
		id: "/api/auth/$",
		path: "/api/auth/$",
		getParentRoute: () => Route$10
	})
};
var routeTree = Route$10._addFileChildren(rootRouteChildren)._addFileTypes();
var router_exports = /* @__PURE__ */ __exportAll({ getRouter: () => getRouter });
function getRouter() {
	return createRouter({
		routeTree,
		defaultErrorComponent: AppErrorComponent
	});
}
//#endregion
export { cn as a, createNotice as c, saveMyNote as d, setUserRole as f, useCurrentUserState as h, Route$9 as i, deleteNotice as l, useCurrentUser as m, Route$1 as n, useI18n as o, useAtlas as p, Route$2 as r, adminOverview as s, router_exports as t, getMyNote as u };
