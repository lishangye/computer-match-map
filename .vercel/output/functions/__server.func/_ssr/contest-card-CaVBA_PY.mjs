import { b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { i as Bookmark } from "../_libs/lucide-react.mjs";
import { a as cn, o as useI18n, p as useAtlas } from "./router-DwUkmhUo.mjs";
import { a as nearestPhase, c as statusOf, i as formatRange, l as todayISO } from "./contest-DU_sBUW-.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/contest-card-CaVBA_PY.js
var import_jsx_runtime = require_jsx_runtime();
var style = {
	open: "bg-accent text-bg",
	ongoing: "bg-fg text-bg",
	upcoming: "border border-accent/50 text-accent",
	ended: "border border-fg/15 text-muted",
	periodic: "border border-fg/15 text-fg"
};
function StatusChip({ status }) {
	const { t } = useI18n();
	const label = {
		open: t.statusOpen,
		upcoming: t.statusUpcoming,
		ongoing: t.statusOngoing,
		ended: t.statusEnded,
		periodic: t.statusPeriodic
	}[status];
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		suppressHydrationWarning: true,
		className: cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium", style[status]),
		children: label
	});
}
function FavoriteButton({ slug }) {
	const { lang, t } = useI18n();
	const { authPending, signedIn, ready, slugs, toggle } = useAtlas();
	const saved = slugs.includes(slug);
	if (authPending || signedIn && !ready) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: "inline-flex h-11 w-24 animate-pulse rounded-lg bg-fg/10",
		"aria-hidden": "true"
	});
	if (!signedIn) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Link, {
		to: "/login",
		search: { lang },
		className: "inline-flex h-11 items-center gap-2 rounded-lg border border-fg/15 px-4 text-sm font-medium text-fg",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Bookmark, { className: "size-4" }), t.saveLocked]
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
		type: "button",
		onClick: () => toggle(slug),
		className: cn("inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium", saved ? "border-accent bg-accent text-bg" : "border-fg/15 text-fg"),
		"aria-pressed": saved,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Bookmark, {
			className: "size-4",
			fill: saved ? "currentColor" : "none"
		}), saved ? t.saved : t.save]
	});
}
var categoryKey = {
	oi: "catOi",
	algorithm: "catAlgorithm",
	ctf: "catCtf",
	systems: "catSystems",
	dev: "catDev",
	online: "catOnline"
};
function ContestCard({ contest }) {
	const { lang, t } = useI18n();
	const today = todayISO();
	const status = statusOf(contest, today);
	const name = lang === "zh" ? contest.name_zh : contest.name_en;
	const short = lang === "zh" ? contest.short_zh : contest.short_en;
	const summary = lang === "zh" ? contest.summary_zh : contest.summary_en;
	const phase = nearestPhase(contest, today);
	const when = contest.periodic ? t.statusPeriodic : phase ? `${t.phase[phase.phase]} · ${formatRange(phase.start, phase.end, lang)}` : t.confirm;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
		className: "flex h-full flex-col gap-3 rounded-card border border-fg/10 bg-surface p-4 transition-colors duration-200 hover:border-accent/40",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex items-start justify-between gap-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "min-w-0",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs font-medium tracking-wide text-accent",
						children: short
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
						className: "mt-1 text-lg font-semibold leading-snug text-fg",
						children: name
					})]
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusChip, { status })]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm text-fg",
				children: when
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "w-fit rounded-md border border-fg/15 px-2 py-1 text-xs text-muted",
				children: t[categoryKey[contest.category]]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "line-clamp-3 text-sm leading-relaxed text-muted",
				children: summary
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "mt-auto flex flex-wrap gap-2 pt-1",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
						to: "/contest/$slug",
						params: { slug: contest.slug },
						search: { lang },
						className: "inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg",
						children: t.details
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
						href: contest.official_url,
						target: "_blank",
						rel: "noreferrer noopener",
						className: "inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm font-medium text-fg",
						children: t.official
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(FavoriteButton, { slug: contest.slug })
				]
			})
		]
	});
}
function ContestSkeleton() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "h-56 animate-pulse rounded-card border border-fg/10 bg-surface",
		"aria-hidden": "true",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "m-4 h-3 w-16 rounded bg-fg/10" }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "mx-4 h-5 w-2/3 rounded bg-fg/10" }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "mx-4 mt-4 h-3 w-1/2 rounded bg-fg/10" }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "mx-4 mt-3 h-12 rounded bg-fg/5" })
		]
	});
}
//#endregion
export { StatusChip as i, ContestSkeleton as n, FavoriteButton as r, ContestCard as t };
