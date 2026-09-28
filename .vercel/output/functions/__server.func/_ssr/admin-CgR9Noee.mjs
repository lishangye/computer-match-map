import { o as __toESM } from "../_runtime.mjs";
import { Z as require_react, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { i as getContest } from "./middleware-Bo5QM-5l.mjs";
import { c as createNotice, f as setUserRole, h as useCurrentUserState, l as deleteNotice, o as useI18n, p as useAtlas, s as adminOverview } from "./router-DwUkmhUo.mjs";
import { t as RedirectToSignIn } from "./gates-BuTbK9Ch.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/admin-CgR9Noee.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var emptyForm = {
	titleZh: "",
	titleEn: "",
	bodyZh: "",
	bodyEn: ""
};
function AdminPage() {
	const { lang, t } = useI18n();
	const { user, isPending } = useCurrentUserState();
	const { ready, role } = useAtlas();
	const [data, setData] = (0, import_react.useState)(null);
	const [error, setError] = (0, import_react.useState)("");
	const [form, setForm] = (0, import_react.useState)(emptyForm);
	const [busy, setBusy] = (0, import_react.useState)(false);
	const reload = () => {
		setError("");
		return adminOverview().then(setData).catch((err) => {
			setData(null);
			const message = err instanceof Error ? err.message : "";
			setError(message === "Forbidden" ? t.adminForbidden : t.authError);
		});
	};
	(0, import_react.useEffect)(() => {
		if (isPending || !user || !ready || role !== "admin") return;
		reload();
	}, [
		isPending,
		ready,
		role,
		user
	]);
	if (isPending || user && !ready) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "h-40 animate-pulse rounded-card border border-fg/10 bg-surface" });
	if (!user) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(RedirectToSignIn, {});
	if (role !== "admin") return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-card border border-fg/10 bg-surface px-6 py-12",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
			className: "text-2xl font-semibold",
			children: t.navAdmin
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "mt-2 text-sm text-muted",
			children: t.adminForbidden
		})]
	});
	const onPublish = (event) => {
		event.preventDefault();
		setBusy(true);
		setError("");
		createNotice({ data: form }).then(() => {
			setForm(emptyForm);
			return reload();
		}).catch((err) => {
			const message = err instanceof Error ? err.message : "";
			setError(message === "Missing fields" ? t.missingFields : t.authError);
		}).finally(() => setBusy(false));
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "space-y-8",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-3xl font-semibold tracking-tight",
				children: t.navAdmin
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 max-w-2xl text-sm leading-relaxed text-muted",
				children: t.adminLead
			})] }),
			error ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm text-accent",
				children: error
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "space-y-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "text-xl font-semibold",
					children: t.users
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
					className: "space-y-2",
					children: (data?.users ?? []).map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
						className: "flex flex-wrap items-center justify-between gap-3 rounded-card border border-fg/10 bg-surface px-4 py-3",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "min-w-0",
							children: [
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "font-medium",
									children: row.name
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "truncate text-sm text-muted",
									children: row.email
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "text-xs text-muted",
									children: row.role === "admin" ? t.roleAdmin : t.roleUser
								})
							]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "h-11 rounded-lg border border-fg/15 px-3 text-sm",
							onClick: () => {
								const next = row.role === "admin" ? "user" : "admin";
								setUserRole({ data: {
									userId: row.id,
									role: next
								} }).then(() => reload()).catch((err) => {
									const message = err instanceof Error ? err.message : "";
									setError(message === "Last admin" ? t.lastAdmin : t.authError);
								});
							},
							children: row.role === "admin" ? t.makeUser : t.makeAdmin
						})]
					}, row.id))
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "space-y-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "text-xl font-semibold",
						children: t.notices
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
						onSubmit: onPublish,
						className: "grid gap-3 rounded-card border border-fg/10 bg-surface p-4 sm:grid-cols-2",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
								label: t.noticeTitleZh,
								value: form.titleZh,
								onChange: (titleZh) => setForm({
									...form,
									titleZh
								})
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
								label: t.noticeTitleEn,
								value: form.titleEn,
								onChange: (titleEn) => setForm({
									...form,
									titleEn
								})
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Area, {
								label: t.noticeBodyZh,
								value: form.bodyZh,
								onChange: (bodyZh) => setForm({
									...form,
									bodyZh
								})
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Area, {
								label: t.noticeBodyEn,
								value: form.bodyEn,
								onChange: (bodyEn) => setForm({
									...form,
									bodyEn
								})
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "submit",
								disabled: busy,
								className: "h-11 rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60 sm:col-span-2",
								children: busy ? t.working : t.publish
							})
						]
					}),
					data && data.notices.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm text-muted",
						children: t.noNotices
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
						className: "space-y-2",
						children: (data?.notices ?? []).map((notice) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
							className: "rounded-card border border-fg/10 bg-surface px-4 py-3",
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-start justify-between gap-3",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "font-medium",
									children: lang === "zh" ? notice.titleZh : notice.titleEn
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "mt-1 text-sm text-muted",
									children: lang === "zh" ? notice.bodyZh : notice.bodyEn
								})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
									type: "button",
									className: "h-11 shrink-0 rounded-lg border border-fg/15 px-3 text-sm",
									onClick: () => {
										deleteNotice({ data: notice.id }).then(() => reload());
									},
									children: t.remove
								})]
							})
						}, notice.id))
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "space-y-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "text-xl font-semibold",
						children: t.favoriteRank
					}),
					data && data.ranks.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm text-muted",
						children: t.noFavoritesYet
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
						className: "space-y-2",
						children: (data?.ranks ?? []).map((rank) => {
							const contest = getContest(rank.slug);
							const name = contest ? lang === "zh" ? contest.short_zh : contest.short_en : rank.slug;
							return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
								className: "flex items-center justify-between rounded-card border border-fg/10 bg-surface px-4 py-3",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "font-medium",
									children: name
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-sm tabular-nums text-muted",
									children: rank.count
								})]
							}, rank.slug);
						})
					})
				]
			})
		]
	});
}
function Field({ label, value, onChange }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
		className: "block text-xs text-muted",
		children: [label, /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
			value,
			onChange: (event) => onChange(event.target.value),
			className: "mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
		})]
	});
}
function Area({ label, value, onChange }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
		className: "block text-xs text-muted",
		children: [label, /* @__PURE__ */ (0, import_jsx_runtime.jsx)("textarea", {
			value,
			onChange: (event) => onChange(event.target.value),
			className: "mt-1 min-h-24 w-full rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg"
		})]
	});
}
//#endregion
export { AdminPage as component };
