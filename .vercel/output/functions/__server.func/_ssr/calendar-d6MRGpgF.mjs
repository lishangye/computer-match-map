import { o as __toESM } from "../_runtime.mjs";
import { Z as require_react, b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { n as contests } from "./middleware-Bo5QM-5l.mjs";
import { a as cn, o as useI18n } from "./router-DwUkmhUo.mjs";
import { i as formatRange, l as todayISO, o as overlapsMonth, t as contestsInMonth } from "./contest-DU_sBUW-.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/calendar-d6MRGpgF.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function CalendarPage() {
	const { lang, t } = useI18n();
	const today = todayISO();
	const [year, setYear] = (0, import_react.useState)(Number(today.slice(0, 4)));
	const [month, setMonth] = (0, import_react.useState)(Number(today.slice(5, 7)));
	const periodic = contests.filter((contest) => contest.periodic);
	const nodes = contests.flatMap((contest) => contest.season.filter((phase) => overlapsMonth(phase, year, month)).map((phase) => ({
		contest,
		phase
	}))).sort((a, b) => a.phase.start.localeCompare(b.phase.start));
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "space-y-6",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-wrap items-end justify-between gap-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
					className: "text-3xl font-semibold tracking-tight",
					children: t.navCalendar
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-2 text-sm text-muted",
					children: t.disclaimer
				})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex items-center gap-2",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "size-11 rounded-lg border border-fg/15",
							onClick: () => setYear((value) => value - 1),
							"aria-label": "-",
							children: "−"
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "min-w-16 text-center text-lg font-semibold tabular-nums",
							children: year
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "size-11 rounded-lg border border-fg/15",
							onClick: () => setYear((value) => value + 1),
							"aria-label": "+",
							children: "+"
						})
					]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12",
				children: t.months.map((label, index) => {
					const value = index + 1;
					const count = contestsInMonth(contests, year, value).length;
					const active = month === value;
					return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
						type: "button",
						onClick: () => setMonth(value),
						className: cn("flex h-16 flex-col items-center justify-center rounded-lg border text-sm", active ? "border-accent bg-accent text-bg" : "border-fg/10 bg-surface"),
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: cn("text-xs tabular-nums", active ? "text-bg/80" : "text-muted"),
							children: count
						})]
					}, label);
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("h2", {
				className: "text-xl font-semibold",
				children: [
					t.months[month - 1],
					" · ",
					t.monthNodes
				]
			}), nodes.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-3 text-sm text-muted",
				children: t.noPhases
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-3 space-y-2",
				children: nodes.map(({ contest, phase }) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Link, {
					to: "/contest/$slug",
					params: { slug: contest.slug },
					search: { lang },
					className: "flex flex-wrap items-baseline justify-between gap-2 rounded-card border border-fg/10 bg-surface px-4 py-3",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "font-medium",
							children: lang === "zh" ? contest.short_zh : contest.short_en
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "ml-2 text-sm text-muted",
							children: t.phase[phase.phase]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "mt-1 block text-sm text-fg",
							children: lang === "zh" ? phase.note_zh : phase.note_en
						})
					] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "text-sm text-muted",
						children: formatRange(phase.start, phase.end, lang)
					})]
				}) }, `${contest.id}-${phase.start}-${phase.phase}`))
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "text-xl font-semibold",
					children: t.standing
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-2 text-sm text-muted",
					children: t.standingBody
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
					className: "mt-3 grid gap-2 sm:grid-cols-2",
					children: periodic.map((contest) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Link, {
						to: "/contest/$slug",
						params: { slug: contest.slug },
						search: { lang },
						className: "block rounded-card border border-fg/10 bg-surface px-4 py-3",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "font-medium",
							children: lang === "zh" ? contest.short_zh : contest.short_en
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "mt-1 block text-sm text-muted",
							children: lang === "zh" ? contest.name_zh : contest.name_en
						})]
					}) }, contest.id))
				})
			] })
		]
	});
}
//#endregion
export { CalendarPage as component };
