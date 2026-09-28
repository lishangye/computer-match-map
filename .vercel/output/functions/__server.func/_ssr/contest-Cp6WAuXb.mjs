import { o as __toESM } from "../_runtime.mjs";
import { S as useNavigate, Z as require_react, b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { n as contests } from "./middleware-Bo5QM-5l.mjs";
import { a as cn, o as useI18n, p as useAtlas, r as Route$2 } from "./router-DwUkmhUo.mjs";
import { r as filterContests } from "./contest-DU_sBUW-.mjs";
import { n as ContestSkeleton, t as ContestCard } from "./contest-card-CaVBA_PY.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/contest-Cp6WAuXb.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function ContestListPage() {
	const search = Route$2.useSearch();
	const navigate = useNavigate();
	const { t, lang } = useI18n();
	const { signedIn, ready, slugs } = useAtlas();
	const [draft, setDraft] = (0, import_react.useState)(search.q ?? "");
	const [pending, setPending] = (0, import_react.useState)(false);
	(0, import_react.useEffect)(() => {
		setDraft(search.q ?? "");
	}, [search.q]);
	(0, import_react.useEffect)(() => {
		if (draft === (search.q ?? "")) {
			setPending(false);
			return;
		}
		setPending(true);
		const timer = window.setTimeout(() => {
			setPending(false);
			navigate({
				to: "/contest",
				search: {
					...search,
					q: draft.trim() || void 0
				},
				replace: true
			});
		}, 180);
		return () => window.clearTimeout(timer);
	}, [
		draft,
		navigate,
		search
	]);
	const filtered = filterContests(contests, search);
	const results = search.saved ? filtered.filter((contest) => slugs.includes(contest.slug)) : filtered;
	const year = search.year ?? (/* @__PURE__ */ new Date()).getFullYear();
	const patch = (partial) => {
		navigate({
			to: "/contest",
			search: {
				...search,
				...partial
			},
			replace: true
		});
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "space-y-5",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-3xl font-semibold tracking-tight",
				children: t.navContests
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
				className: "mt-2 text-sm text-muted",
				children: [
					results.length,
					" ",
					t.results
				]
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid gap-3 rounded-card border border-fg/10 bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "block text-xs text-muted",
						children: [t.search, /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
							value: draft,
							onChange: (event) => setDraft(event.target.value),
							placeholder: t.searchPlaceholder,
							className: "mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.category,
						value: search.category ?? "all",
						onChange: (category) => patch({ category: category === "all" ? void 0 : category }),
						options: [
							["all", t.all],
							["oi", t.catOi],
							["algorithm", t.catAlgorithm],
							["ctf", t.catCtf],
							["systems", t.catSystems],
							["dev", t.catDev],
							["online", t.catOnline]
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.audience,
						value: search.audience ?? "all",
						onChange: (audience) => patch({ audience: audience === "all" ? void 0 : audience }),
						options: [
							["all", t.all],
							["middle", t.audMiddle],
							["college", t.audCollege],
							["open", t.audOpen]
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.team,
						value: search.team ?? "all",
						onChange: (team) => patch({ team: team === "all" ? void 0 : team }),
						options: [
							["all", t.all],
							["individual", t.teamIndividual],
							["team", t.teamTeam]
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.venue,
						value: search.venue ?? "all",
						onChange: (venue) => patch({ venue: venue === "all" ? void 0 : venue }),
						options: [
							["all", t.all],
							["online", t.venueOnline],
							["onsite", t.venueOnsite]
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.status,
						value: search.status ?? "all",
						onChange: (status) => patch({ status: status === "all" ? void 0 : status }),
						options: [
							["all", t.all],
							["open", t.statusOpen],
							["upcoming", t.statusUpcoming],
							["ongoing", t.statusOngoing],
							["ended", t.statusEnded],
							["periodic", t.statusPeriodic]
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.month,
						value: search.month ? String(search.month) : "all",
						onChange: (month) => patch({
							month: month === "all" ? void 0 : Number(month),
							year
						}),
						options: [["all", t.all], ...t.months.map((label, index) => [String(index + 1), label])]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Select, {
						label: t.sort,
						value: search.sort ?? "start",
						onChange: (sort) => patch({ sort }),
						options: [
							["start", t.sortStart],
							["deadline", t.sortDeadline],
							["hot", t.sortHot]
						]
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-wrap justify-end gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: cn("h-11 rounded-lg border px-3 text-sm", search.saved ? "border-accent bg-accent text-bg" : "border-fg/15"),
					onClick: () => patch({ saved: search.saved ? void 0 : true }),
					children: t.onlySaved
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "h-11 rounded-lg border border-fg/15 px-3 text-sm",
					onClick: () => {
						setDraft("");
						navigate({
							to: "/contest",
							search: { lang: search.lang },
							replace: true
						});
					},
					children: t.reset
				})]
			}),
			search.saved && !signedIn && ready ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "rounded-card border border-dashed border-fg/15 px-4 py-12 text-center",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "text-lg font-semibold",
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
			}) : pending || search.saved && signedIn && !ready ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid gap-3 sm:grid-cols-2 lg:grid-cols-3",
				"aria-busy": "true",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestSkeleton, {}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestSkeleton, {}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestSkeleton, {})
				]
			}) : results.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "rounded-card border border-dashed border-fg/15 px-4 py-12 text-center",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "text-lg font-semibold",
					children: t.emptyTitle
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-2 text-sm text-muted",
					children: t.emptyBody
				})]
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "grid gap-3 sm:grid-cols-2 lg:grid-cols-3",
				children: results.map((contest) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestCard, { contest }, contest.id))
			})
		]
	});
}
function Select({ label, value, onChange, options }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
		className: "block text-xs text-muted",
		children: [label, /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", {
			value,
			onChange: (event) => onChange(event.target.value),
			className: "mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg",
			children: options.map(([optionValue, optionLabel]) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", {
				value: optionValue,
				children: optionLabel
			}, optionValue))
		})]
	});
}
//#endregion
export { ContestListPage as component };
