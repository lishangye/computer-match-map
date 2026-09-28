import { o as __toESM } from "../_runtime.mjs";
import { S as useNavigate, Z as require_react, b as Link, w as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { r as signIn, t as authClient } from "./client-1vAx-gM_.mjs";
import { t as GROK_PROVIDERS } from "./server-DK-PNOcR.mjs";
import { h as useCurrentUserState, o as useI18n } from "./router-DwUkmhUo.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/login-DnzRDsKQ.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function LoginPage() {
	const { lang, t } = useI18n();
	const navigate = useNavigate();
	const { user, isPending } = useCurrentUserState();
	const [mode, setMode] = (0, import_react.useState)("in");
	const [name, setName] = (0, import_react.useState)("");
	const [email, setEmail] = (0, import_react.useState)("");
	const [password, setPassword] = (0, import_react.useState)("");
	const [error, setError] = (0, import_react.useState)("");
	const [busy, setBusy] = (0, import_react.useState)(false);
	const onSubmit = (event) => {
		event.preventDefault();
		setError("");
		if (password.length < 8) {
			setError(t.passwordHint);
			return;
		}
		setBusy(true);
		(mode === "up" ? authClient.signUp.email({
			email: email.trim(),
			password,
			name: name.trim() || email.trim()
		}) : authClient.signIn.email({
			email: email.trim(),
			password
		})).then(async (result) => {
			if (result.error) {
				setError(result.error.message ?? t.authError);
				return;
			}
			const token = result.data && "token" in result.data ? result.data.token : void 0;
			if (token) try {
				window.sessionStorage.setItem("grok-auth.bearer-token", token);
			} catch {}
			await authClient.getSession();
			await navigate({
				to: "/account",
				search: { lang }
			});
		}).catch(() => setError(t.authError)).finally(() => setBusy(false));
	};
	if (isPending) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "mx-auto h-64 max-w-md animate-pulse rounded-card border border-fg/10 bg-surface" });
	if (user) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "mx-auto max-w-md rounded-card border border-fg/10 bg-surface p-6",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-2xl font-semibold",
				children: t.alreadyIn
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-muted",
				children: user.displayName ?? user.primaryEmail
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
				to: "/account",
				search: { lang },
				className: "mt-4 inline-flex h-11 items-center text-sm font-medium text-accent",
				children: t.goAccount
			})
		]
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "mx-auto max-w-md space-y-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-3xl font-semibold tracking-tight",
				children: mode === "up" ? t.registerTitle : t.loginTitle
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm leading-relaxed text-muted",
				children: t.loginLead
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid grid-cols-2 gap-2 rounded-card border border-fg/10 bg-surface p-1",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: () => setMode("in"),
					className: mode === "in" ? "h-11 rounded-lg bg-accent text-sm font-medium text-bg" : "h-11 rounded-lg text-sm text-muted",
					children: t.signIn
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: () => setMode("up"),
					className: mode === "up" ? "h-11 rounded-lg bg-accent text-sm font-medium text-bg" : "h-11 rounded-lg text-sm text-muted",
					children: t.signUp
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
				onSubmit,
				className: "space-y-3 rounded-card border border-fg/10 bg-surface p-4",
				children: [
					mode === "up" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: t.displayName,
						value: name,
						onChange: setName,
						autoComplete: "name"
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: t.email,
						value: email,
						onChange: setEmail,
						type: "email",
						autoComplete: "email"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Field, {
						label: t.password,
						value: password,
						onChange: setPassword,
						type: "password",
						autoComplete: mode === "up" ? "new-password" : "current-password"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs text-muted",
						children: t.passwordHint
					}),
					mode === "up" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs text-muted",
						children: t.firstAdmin
					}) : null,
					error ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm text-accent",
						children: error
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "submit",
						disabled: busy,
						className: "h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60",
						children: busy ? t.working : mode === "up" ? t.signUp : t.signIn
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "space-y-2",
				children: GROK_PROVIDERS.map((provider) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
					type: "button",
					className: "h-11 w-full rounded-lg border border-fg/15 text-sm font-medium",
					onClick: () => {
						setError("");
						signIn(provider.providerId, { callbackURL: `/?lang=${lang}` }).catch(() => setError(t.authError));
					},
					children: [
						t.continueWith,
						" ",
						provider.label
					]
				}, provider.providerId))
			})
		]
	});
}
function Field({ label, value, onChange, type = "text", autoComplete }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
		className: "block text-xs text-muted",
		children: [label, /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
			required: type !== "text",
			type,
			value,
			autoComplete,
			onChange: (event) => onChange(event.target.value),
			className: "mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg"
		})]
	});
}
//#endregion
export { LoginPage as component };
