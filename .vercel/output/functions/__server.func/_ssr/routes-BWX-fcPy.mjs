import { o as __toESM } from "../_runtime.mjs";
import { Z as require_react, b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { n as contests } from "./middleware-Bo5QM-5l.mjs";
import { a as cn, i as Route$9, o as useI18n } from "./router-DwUkmhUo.mjs";
import { c as statusOf, l as todayISO, t as contestsInMonth } from "./contest-DU_sBUW-.mjs";
import { t as ContestCard } from "./contest-card-CaVBA_PY.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-BWX-fcPy.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var buckets = [
	"open",
	"upcoming",
	"ongoing"
];
function Home() {
	const { lang, t } = useI18n();
	const { notices } = Route$9.useLoaderData();
	const today = todayISO();
	const year = Number(today.slice(0, 4));
	const currentMonth = Number(today.slice(5, 7));
	const [month, setMonth] = (0, import_react.useState)(currentMonth);
	const [showAll, setShowAll] = (0, import_react.useState)(false);
	const monthContests = contestsInMonth(contests, year, currentMonth);
	const periodic = contests.filter((contest) => contest.periodic);
	const visible = showAll ? contests.filter((contest) => contest.featured) : month === null ? contests.filter((contest) => contest.featured) : contestsInMonth(contests, year, month);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "space-y-8",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "grid gap-6 rounded-card border border-fg/10 bg-surface p-6 sm:grid-cols-[1.4fr_0.8fr] sm:p-8",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs font-medium tracking-widest text-accent uppercase",
						children: "Contest Atlas"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
						className: "mt-2 text-4xl font-semibold tracking-tight",
						children: t.brand
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "mt-3 max-w-xl text-base leading-relaxed text-muted",
						children: t.tagline
					})
				] }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "border-t border-fg/10 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-5xl font-semibold tabular-nums",
							suppressHydrationWarning: true,
							children: monthContests.length
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "mt-1 text-sm text-fg",
							children: t.thisMonthCount
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "mt-2 text-sm text-muted",
							children: t.thisMonthHint
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
							className: "mt-2 text-sm text-muted",
							children: [
								t.periodicHint,
								" ",
								periodic.length
							]
						})
					]
				})]
			}),
			notices.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "space-y-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "text-xl font-semibold",
					children: t.siteNotices
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
					className: "space-y-2",
					children: notices.map((notice) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
						className: "rounded-card border border-fg/10 bg-surface px-4 py-3",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "font-medium",
							children: lang === "zh" ? notice.titleZh : notice.titleEn
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "mt-1 text-sm leading-relaxed text-muted",
							children: lang === "zh" ? notice.bodyZh : notice.bodyEn
						})]
					}, notice.id))
				})]
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("section", {
				className: "grid gap-3 md:grid-cols-3",
				children: buckets.map((status) => {
					const items = contests.filter((contest) => statusOf(contest, today) === status);
					const label = status === "open" ? t.statusOpen : status === "upcoming" ? t.statusUpcoming : t.statusOngoing;
					return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "rounded-card border border-fg/10 bg-surface p-4",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-baseline justify-between gap-3",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
									className: "text-base font-semibold",
									children: label
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-sm tabular-nums text-muted",
									suppressHydrationWarning: true,
									children: items.length
								})]
							}),
							items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "mt-3 text-sm text-muted",
								children: t.emptyBucket
							}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
								className: "mt-3 space-y-2",
								children: items.slice(0, 4).map((contest) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Link, {
									to: "/contest/$slug",
									params: { slug: contest.slug },
									search: { lang },
									className: "block rounded-lg px-2 py-2 text-sm hover:bg-bg",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: "font-medium",
										children: lang === "zh" ? contest.short_zh : contest.short_en
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: "mt-0.5 block text-muted",
										children: lang === "zh" ? contest.name_zh : contest.name_en
									})]
								}) }, contest.id))
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
								to: "/contest",
								search: {
									status,
									lang
								},
								className: "mt-3 inline-flex h-11 items-center text-sm font-medium text-accent",
								children: t.viewAll
							})
						]
					}, status);
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "space-y-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-wrap items-end justify-between gap-3",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
							className: "text-xl font-semibold",
							children: showAll ? t.allMonths : t.featured
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "h-11 rounded-lg border border-fg/15 px-3 text-sm",
							onClick: () => {
								setShowAll((value) => !value);
								setMonth(showAll ? currentMonth : null);
							},
							children: showAll ? t.months[currentMonth - 1] : t.allMonths
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "grid grid-cols-6 gap-2 sm:grid-cols-12",
						children: t.months.map((label, index) => {
							const value = index + 1;
							const active = !showAll && month === value;
							const count = contestsInMonth(contests, year, value).length;
							return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: () => {
									setShowAll(false);
									setMonth(value);
								},
								className: cn("flex h-14 flex-col items-center justify-center rounded-lg border text-xs", active ? "border-accent bg-accent text-bg" : "border-fg/10 bg-surface text-fg"),
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: cn("tabular-nums", active ? "text-bg/80" : "text-muted"),
									children: count
								})]
							}, label);
						})
					}),
					visible.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "rounded-card border border-dashed border-fg/15 px-4 py-8 text-sm text-muted",
						children: t.emptyBucket
					}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "grid gap-3 sm:grid-cols-2 lg:grid-cols-3",
						children: visible.map((contest) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestCard, { contest }, contest.id))
					})
				]
			})
		]
	});
}
//#endregion
export { Home as component };
