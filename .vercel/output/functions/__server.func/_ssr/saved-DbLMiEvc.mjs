import { b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { n as contests } from "./middleware-Bo5QM-5l.mjs";
import { o as useI18n, p as useAtlas } from "./router-DwUkmhUo.mjs";
import { t as ContestCard } from "./contest-card-CaVBA_PY.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/saved-DbLMiEvc.js
var import_jsx_runtime = require_jsx_runtime();
function SavedPage() {
	const { lang, t } = useI18n();
	const { authPending, signedIn, ready, slugs } = useAtlas();
	const items = contests.filter((contest) => slugs.includes(contest.slug));
	if (authPending || signedIn && !ready) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "h-40 animate-pulse rounded-card border border-fg/10 bg-surface" });
	if (!signedIn) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-card border border-dashed border-fg/15 px-4 py-12 text-center",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-2xl font-semibold",
				children: t.savedTitle
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-muted",
				children: t.savedEmptyBody
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
				to: "/login",
				search: { lang },
				className: "mt-4 inline-flex h-11 items-center text-sm font-medium text-accent",
				children: t.signIn
			})
		]
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "space-y-5",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
			className: "text-3xl font-semibold tracking-tight",
			children: t.savedTitle
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
			className: "mt-2 text-sm text-muted",
			children: [
				items.length,
				" ",
				t.results
			]
		})] }), items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "rounded-card border border-dashed border-fg/15 px-4 py-12 text-center",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "text-lg font-semibold",
					children: t.savedEmpty
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-2 text-sm text-muted",
					children: t.savedEmptyBody
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
					to: "/contest",
					search: { lang },
					className: "mt-4 inline-flex h-11 items-center text-sm font-medium text-accent",
					children: t.navContests
				})
			]
		}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "grid gap-3 sm:grid-cols-2 lg:grid-cols-3",
			children: items.map((contest) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestCard, { contest }, contest.id))
		})]
	});
}
//#endregion
export { SavedPage as component };
