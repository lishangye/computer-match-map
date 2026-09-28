import { w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { o as useI18n } from "./router-DwUkmhUo.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/about-6dndH0LJ.js
var import_jsx_runtime = require_jsx_runtime();
var sources = [
	["NOI / CSP / NOIP", "https://www.noi.cn/"],
	["ICPC", "https://icpc.global/"],
	["ICPC 北京总部", "https://icpc.pku.edu.cn/"],
	["CCPC", "https://ccpc.io/"],
	["蓝桥杯", "https://dasai.lanqiao.cn/"],
	["计算机设计大赛", "http://jsjds.blcu.edu.cn/"],
	["C4", "http://www.c4best.cn/"],
	["系统能力大赛", "https://cscc.educg.net/"],
	["信息安全竞赛", "http://www.ciscn.cn/"],
	["中国软件杯", "https://www.cnsoftbei.com/"],
	["百度之星", "https://astar.baidu.com/"],
	["Codeforces", "https://codeforces.com/contests"],
	["AtCoder", "https://atcoder.jp/contests/"],
	["洛谷", "https://www.luogu.com.cn/"],
	["牛客", "https://ac.nowcoder.com/acm/contest/vip-index"],
	["CTFtime", "https://ctftime.org/"],
	["SuperMatch", "https://www.supermatch.fun/"]
];
function AboutPage() {
	const { t } = useI18n();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "max-w-3xl space-y-8",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-3xl font-semibold tracking-tight",
				children: t.aboutTitle
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-3 text-base leading-relaxed text-muted",
				children: t.aboutLead
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "text-xl font-semibold",
				children: t.statusTitle
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm leading-relaxed text-fg",
				children: t.statusBody
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "text-xl font-semibold",
				children: t.sourcesTitle
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-3 divide-y divide-fg/10 rounded-card border border-fg/10 bg-surface",
				children: sources.map(([name, href]) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
					className: "flex items-center justify-between gap-3 px-4 py-3 text-sm",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: name }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
						href,
						target: "_blank",
						rel: "noreferrer noopener",
						className: "shrink-0 text-accent",
						children: t.official
					})]
				}, href))
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm leading-relaxed text-muted",
				children: t.disclaimer
			})
		]
	});
}
//#endregion
export { AboutPage as component };
