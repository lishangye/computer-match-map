import { b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { h as useCurrentUserState, o as useI18n, p as useAtlas } from "./router-DwUkmhUo.mjs";
import { n as UserButton, t as RedirectToSignIn } from "./gates-BuTbK9Ch.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/account-ChYzz5Do.js
var import_jsx_runtime = require_jsx_runtime();
function AccountPage() {
	const { lang, t } = useI18n();
	const { user, isPending } = useCurrentUserState();
	const { ready, role, slugs } = useAtlas();
	if (isPending) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "h-40 animate-pulse rounded-card border border-fg/10 bg-surface" });
	if (!user) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(RedirectToSignIn, {});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "mx-auto max-w-xl space-y-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-3xl font-semibold tracking-tight",
				children: t.navAccount
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-muted",
				children: t.accountLead
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "rounded-card border border-fg/10 bg-surface p-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-lg font-semibold",
						children: user.displayName ?? t.displayName
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "mt-1 text-sm text-muted",
						children: user.primaryEmail
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
						className: "mt-3 text-sm",
						children: [!ready || !role ? t.working : role === "admin" ? t.roleAdmin : t.roleUser, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
							className: "text-muted",
							children: [
								" · ",
								slugs.length,
								" ",
								t.navSaved
							]
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "mt-4 flex flex-wrap gap-3",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
							to: "/saved",
							search: { lang },
							className: "inline-flex h-11 items-center text-sm font-medium text-accent",
							children: t.navSaved
						}), role === "admin" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
							to: "/admin",
							search: { lang },
							className: "inline-flex h-11 items-center text-sm font-medium text-accent",
							children: t.navAdmin
						}) : null]
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "rounded-card border border-fg/10 bg-surface p-4",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(UserButton, {})
			})
		]
	});
}
//#endregion
export { AccountPage as component };
