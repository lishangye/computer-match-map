import { o as __toESM } from "./_runtime.mjs";
import { Z as require_react, b as Link, w as require_jsx_runtime } from "./_libs/@tanstack/react-router+[...].mjs";
import { i as getContest, n as contests } from "./_ssr/middleware-Bo5QM-5l.mjs";
import { d as saveMyNote, n as Route$1, o as useI18n, p as useAtlas, u as getMyNote } from "./_ssr/router-DwUkmhUo.mjs";
import { c as statusOf, i as formatRange, n as downloadIcs, s as relatedContests } from "./_ssr/contest-DU_sBUW-.mjs";
import { i as StatusChip, r as FavoriteButton, t as ContestCard } from "./_ssr/contest-card-CaVBA_PY.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_slug-DNafiMi9.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function ContestNote({ slug }) {
	const { lang, t } = useI18n();
	const { authPending, signedIn, ready } = useAtlas();
	const [body, setBody] = (0, import_react.useState)("");
	const [loaded, setLoaded] = (0, import_react.useState)(false);
	const [saving, setSaving] = (0, import_react.useState)(false);
	const [hint, setHint] = (0, import_react.useState)("");
	(0, import_react.useEffect)(() => {
		if (authPending || !signedIn || !ready) return;
		let cancel = false;
		setLoaded(false);
		getMyNote({ data: slug }).then((note) => {
			if (cancel) return;
			setBody(note.body);
			setLoaded(true);
		}).catch(() => {
			if (!cancel) setLoaded(true);
		});
		return () => {
			cancel = true;
		};
	}, [
		authPending,
		ready,
		signedIn,
		slug
	]);
	if (authPending || signedIn && !ready) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "h-28 animate-pulse rounded-card border border-fg/10 bg-surface" });
	if (!signedIn) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
		className: "text-sm text-muted",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
			to: "/login",
			search: { lang },
			className: "font-medium text-accent",
			children: t.signIn
		}), t.noteLocked]
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
		className: "rounded-card border border-fg/10 bg-surface p-4",
		onSubmit: (event) => {
			event.preventDefault();
			setSaving(true);
			setHint("");
			saveMyNote({ data: {
				slug,
				body
			} }).then((saved) => {
				setBody(saved.body);
				setHint(t.noteSaved);
			}).catch(() => setHint(t.authError)).finally(() => setSaving(false));
		},
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
				className: "block text-sm font-medium",
				htmlFor: `note-${slug}`,
				children: t.noteTitle
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("textarea", {
				id: `note-${slug}`,
				value: body,
				disabled: !loaded || saving,
				maxLength: 500,
				onChange: (event) => setBody(event.target.value),
				placeholder: t.notePlaceholder,
				className: "mt-2 min-h-28 w-full rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg placeholder:text-muted"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "mt-3 flex items-center gap-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "submit",
					disabled: !loaded || saving,
					className: "h-11 rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60",
					children: saving ? t.working : t.noteSave
				}), hint ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "text-sm text-muted",
					children: hint
				}) : null]
			})
		]
	});
}
function ContestDetail() {
	const { slug } = Route$1.useParams();
	const { lang, t } = useI18n();
	const contest = getContest(slug);
	if (!contest) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-card border border-fg/10 bg-surface px-6 py-12",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-2xl font-semibold",
				children: t.notFound
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-muted",
				children: t.notFoundBody
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
				to: "/contest",
				search: { lang },
				className: "mt-6 inline-flex h-11 items-center text-sm font-medium text-accent",
				children: t.back
			})
		]
	});
	const name = lang === "zh" ? contest.name_zh : contest.name_en;
	const other = lang === "zh" ? contest.name_en : contest.name_zh;
	const pick = (zh, en) => lang === "zh" ? zh : en;
	const sites = lang === "zh" ? contest.sites_zh : contest.sites_en;
	const team = contest.format.team === "both" ? `${t.teamIndividual} / ${t.teamTeam}` : contest.format.team === "team" ? t.teamTeam : t.teamIndividual;
	const venue = contest.format.venue === "hybrid" ? `${t.venueOnline} / ${t.venueOnsite}` : contest.format.venue === "online" ? t.venueOnline : t.venueOnsite;
	const audience = contest.audience === "middle" ? t.audMiddle : contest.audience === "college" ? t.audCollege : t.audOpen;
	const related = relatedContests(contests, contest);
	const phases = [...contest.season].sort((a, b) => a.start.localeCompare(b.start) || a.phase.localeCompare(b.phase));
	const exportAll = () => {
		downloadIcs(`${contest.slug}.ics`, phases.map((phase) => ({
			uid: `${contest.slug}-${phase.start}-${phase.phase}@contest-atlas`,
			start: phase.start,
			end: phase.end,
			title: `${pick(contest.short_zh, contest.short_en)} · ${t.phase[phase.phase]}`,
			description: pick(phase.note_zh, phase.note_en),
			url: contest.official_url
		})));
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
		className: "space-y-8",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
					to: "/contest",
					search: { lang },
					className: "text-sm text-accent",
					children: t.back
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "mt-3 flex flex-wrap items-start justify-between gap-3",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-sm font-medium text-accent",
							children: pick(contest.short_zh, contest.short_en)
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
							className: "mt-1 text-3xl font-semibold tracking-tight",
							children: name
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "mt-1 text-sm text-muted",
							children: other
						})
					] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusChip, { status: statusOf(contest) })]
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-4 max-w-3xl text-base leading-relaxed text-fg",
					children: pick(contest.summary_zh, contest.summary_en)
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "mt-4 flex flex-wrap gap-2",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
							href: contest.official_url,
							target: "_blank",
							rel: "noreferrer noopener",
							className: "inline-flex h-11 items-center rounded-lg bg-accent px-4 text-sm font-medium text-bg",
							children: t.official
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(FavoriteButton, { slug: contest.slug }),
						contest.extra_links.map((link) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
							href: link.href,
							target: "_blank",
							rel: "noreferrer noopener",
							className: "inline-flex h-11 items-center rounded-lg border border-fg/15 px-4 text-sm",
							children: pick(link.label_zh, link.label_en)
						}, link.href))
					]
				})
			] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("dl", {
				className: "grid gap-3 sm:grid-cols-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Fact, {
						title: t.organizer,
						body: pick(contest.organizer_zh, contest.organizer_en)
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Fact, {
						title: t.who,
						body: audience
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Fact, {
						title: t.how,
						body: `${team} · ${venue}\n${pick(contest.rules_zh, contest.rules_en)}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Fact, {
						title: t.focus,
						body: pick(contest.focus_zh, contest.focus_en)
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Fact, {
						title: t.awards,
						body: pick(contest.awards_zh, contest.awards_en)
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Fact, {
						title: t.weight,
						body: pick(contest.weight_zh, contest.weight_en)
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestNote, { slug: contest.slug }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex flex-wrap items-center justify-between gap-3",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "text-xl font-semibold",
						children: t.timeline
					}), phases.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: exportAll,
						className: "h-11 rounded-lg border border-fg/15 px-3 text-sm",
						children: t.addAll
					}) : null]
				}),
				contest.periodic ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-3 text-sm text-muted",
					children: t.noIcs
				}) : null,
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("ol", {
					className: "mt-4 space-y-3",
					children: phases.map((phase) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
						className: "rounded-card border border-fg/10 bg-surface p-4",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex flex-wrap items-baseline justify-between gap-2",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "font-medium",
									children: t.phase[phase.phase]
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "text-sm text-muted",
									children: formatRange(phase.start, phase.end, lang)
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "mt-2 text-sm leading-relaxed text-fg",
								children: pick(phase.note_zh, phase.note_en)
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "mt-3 h-11 text-sm font-medium text-accent",
								onClick: () => downloadIcs(`${contest.slug}-${phase.start}.ics`, [{
									uid: `${contest.slug}-${phase.start}-${phase.phase}@contest-atlas`,
									start: phase.start,
									end: phase.end,
									title: `${pick(contest.short_zh, contest.short_en)} · ${t.phase[phase.phase]}`,
									description: pick(phase.note_zh, phase.note_en),
									url: contest.official_url
								}]),
								children: t.addCalendar
							})
						]
					}, `${phase.start}-${phase.phase}-${phase.note_en}`))
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-3 text-xs text-muted",
					children: t.confirm
				})
			] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "text-xl font-semibold",
				children: t.sites
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-3 space-y-2 text-sm leading-relaxed",
				children: sites.map((site) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
					className: "rounded-lg border border-fg/10 bg-surface px-3 py-3",
					children: site
				}, site))
			})] }),
			related.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "text-xl font-semibold",
				children: t.related
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3",
				children: related.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ContestCard, { contest: item }, item.id))
			})] }) : null
		]
	});
}
function Fact({ title, body }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-card border border-fg/10 bg-surface p-4",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("dt", {
			className: "text-xs font-medium tracking-wide text-accent",
			children: title
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dd", {
			className: "mt-2 text-sm leading-relaxed whitespace-pre-line text-fg",
			children: body
		})]
	});
}
//#endregion
export { ContestDetail as component };
