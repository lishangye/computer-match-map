import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  consoleCreateContest,
  consoleDeleteContest,
  consoleGetContest,
  consoleListContestsFull,
  consoleUpdateContest,
  consoleUpsertContestOverride,
  type ConsoleContest,
} from "@/lib/admin/console.functions";
import type { Audience, Category, Contest, TeamFormat, VenueFormat } from "@/data/types";

export const Route = createFileRoute("/admin-console/contests")({
  component: ConsoleContests,
});

type FormState = {
  id: string;
  slug: string;
  name_zh: string;
  name_en: string;
  short_zh: string;
  short_en: string;
  category: Category;
  audience: Audience;
  team: TeamFormat;
  venue: VenueFormat;
  organizer_zh: string;
  organizer_en: string;
  summary_zh: string;
  summary_en: string;
  rules_zh: string;
  rules_en: string;
  focus_zh: string;
  focus_en: string;
  awards_zh: string;
  awards_en: string;
  weight_zh: string;
  weight_en: string;
  official_url: string;
  tags: string;
  sites_zh: string;
  sites_en: string;
  seasonJson: string;
  extraLinksJson: string;
  popularity: string;
  featured: boolean;
  periodic: boolean;
  hidden: boolean;
  note_zh: string;
  note_en: string;
};

const emptyForm = (): FormState => ({
  id: "",
  slug: "",
  name_zh: "",
  name_en: "",
  short_zh: "",
  short_en: "",
  category: "online",
  audience: "open",
  team: "individual",
  venue: "online",
  organizer_zh: "",
  organizer_en: "",
  summary_zh: "",
  summary_en: "",
  rules_zh: "",
  rules_en: "",
  focus_zh: "",
  focus_en: "",
  awards_zh: "",
  awards_en: "",
  weight_zh: "",
  weight_en: "",
  official_url: "",
  tags: "",
  sites_zh: "",
  sites_en: "",
  seasonJson: "[]",
  extraLinksJson: "[]",
  popularity: "50",
  featured: false,
  periodic: false,
  hidden: false,
  note_zh: "",
  note_en: "",
});

function fromContest(c: Contest & { hidden?: boolean; note_zh?: string; note_en?: string }): FormState {
  return {
    id: c.id,
    slug: c.slug,
    name_zh: c.name_zh,
    name_en: c.name_en,
    short_zh: c.short_zh,
    short_en: c.short_en,
    category: c.category,
    audience: c.audience,
    team: c.format.team,
    venue: c.format.venue,
    organizer_zh: c.organizer_zh,
    organizer_en: c.organizer_en,
    summary_zh: c.summary_zh,
    summary_en: c.summary_en,
    rules_zh: c.rules_zh,
    rules_en: c.rules_en,
    focus_zh: c.focus_zh,
    focus_en: c.focus_en,
    awards_zh: c.awards_zh,
    awards_en: c.awards_en,
    weight_zh: c.weight_zh,
    weight_en: c.weight_en,
    official_url: c.official_url,
    tags: (c.tags ?? []).join(", "),
    sites_zh: (c.sites_zh ?? []).join("\n"),
    sites_en: (c.sites_en ?? []).join("\n"),
    seasonJson: JSON.stringify(c.season ?? [], null, 2),
    extraLinksJson: JSON.stringify(c.extra_links ?? [], null, 2),
    popularity: String(c.popularity ?? 50),
    featured: Boolean(c.featured),
    periodic: Boolean(c.periodic),
    hidden: Boolean(c.hidden),
    note_zh: c.note_zh ?? "",
    note_en: c.note_en ?? "",
  };
}

function toPayload(form: FormState) {
  let season: unknown = [];
  let extra_links: unknown = [];
  try {
    season = JSON.parse(form.seasonJson || "[]");
  } catch {
    throw new Error("season JSON 无效");
  }
  try {
    extra_links = JSON.parse(form.extraLinksJson || "[]");
  } catch {
    throw new Error("extra_links JSON 无效");
  }
  if (!Array.isArray(season)) throw new Error("season 必须是数组");
  if (!Array.isArray(extra_links)) throw new Error("extra_links 必须是数组");
  const slug = form.slug.trim().toLowerCase();
  return {
    id: form.id.trim() || slug,
    slug,
    name_zh: form.name_zh.trim(),
    name_en: form.name_en.trim(),
    short_zh: form.short_zh.trim() || form.name_zh.trim(),
    short_en: form.short_en.trim() || form.name_en.trim(),
    category: form.category,
    audience: form.audience,
    format: { team: form.team, venue: form.venue },
    organizer_zh: form.organizer_zh,
    organizer_en: form.organizer_en,
    summary_zh: form.summary_zh,
    summary_en: form.summary_en,
    rules_zh: form.rules_zh,
    rules_en: form.rules_en,
    focus_zh: form.focus_zh,
    focus_en: form.focus_en,
    awards_zh: form.awards_zh,
    awards_en: form.awards_en,
    weight_zh: form.weight_zh,
    weight_en: form.weight_en,
    official_url: form.official_url.trim(),
    tags: form.tags,
    sites_zh: form.sites_zh,
    sites_en: form.sites_en,
    season,
    extra_links,
    popularity: Number(form.popularity) || 0,
    featured: form.featured,
    periodic: form.periodic,
    hidden: form.hidden,
    note_zh: form.note_zh,
    note_en: form.note_en,
  };
}

const fieldClass =
  "mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm text-slate-100";
const areaClass =
  "mt-1 min-h-24 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 py-2 text-sm text-slate-100 font-mono";

function ConsoleContests() {
  const [rows, setRows] = useState<ConsoleContest[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const reload = () =>
    consoleListContestsFull({ data: { q } })
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredHint = useMemo(() => `${rows.length} contests`, [rows.length]);

  const openCreate = () => {
    setForm(emptyForm());
    setEditingSlug(null);
    setMode("create");
    setError("");
  };

  const openEdit = (slug: string) => {
    setBusy(true);
    setError("");
    void consoleGetContest({ data: slug })
      .then((contest) => {
        setForm(fromContest(contest));
        setEditingSlug(contest.slug);
        setMode("edit");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
      .finally(() => setBusy(false));
  };

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    let payload: ReturnType<typeof toPayload>;
    try {
      payload = toPayload(form);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
      setBusy(false);
      return;
    }
    const req =
      mode === "create"
        ? consoleCreateContest({ data: payload })
        : consoleUpdateContest({ data: { slug: editingSlug || payload.slug, patch: payload } });
    void req
      .then(() => {
        setMode("list");
        setEditingSlug(null);
        return reload();
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
      .finally(() => setBusy(false));
  };

  const onDelete = (slug: string) => {
    if (!window.confirm(`确认删除赛事 ${slug}？此操作不可恢复。`)) return;
    setBusy(true);
    void consoleDeleteContest({ data: slug })
      .then(() => reload())
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
      .finally(() => setBusy(false));
  };

  if (mode === "create" || mode === "edit") {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold">{mode === "create" ? "新建赛事" : `编辑 ${editingSlug}`}</h2>
            <p className="mt-1 text-sm text-slate-400">完整 CRUD · slug 格式 a-z0-9 与连字符</p>
          </div>
          <button
            type="button"
            className="h-10 rounded-lg border border-white/15 px-3 text-sm"
            onClick={() => {
              setMode("list");
              setError("");
            }}
          >
            返回列表
          </button>
        </div>
        {error ? <p className="text-sm text-rose-400">{error}</p> : null}
        <form onSubmit={onSave} className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2">
          {(
            [
              ["slug", "slug *"],
              ["id", "id (默认=slug)"],
              ["name_zh", "名称（中）*"],
              ["name_en", "Name (EN) *"],
              ["short_zh", "简称（中）"],
              ["short_en", "Short (EN)"],
              ["official_url", "官方 URL"],
              ["popularity", "热度 0-100"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block text-xs text-slate-400">
              {label}
              <input
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className={fieldClass}
                required={key === "slug" || key === "name_zh" || key === "name_en"}
              />
            </label>
          ))}
          <label className="block text-xs text-slate-400">
            category
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as Category })}
              className={fieldClass}
            >
              {["oi", "algorithm", "ctf", "systems", "dev", "online"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            audience
            <select
              value={form.audience}
              onChange={(e) => setForm({ ...form, audience: e.target.value as Audience })}
              className={fieldClass}
            >
              {["middle", "college", "open"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            team
            <select
              value={form.team}
              onChange={(e) => setForm({ ...form, team: e.target.value as TeamFormat })}
              className={fieldClass}
            >
              {["individual", "team", "both"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            venue
            <select
              value={form.venue}
              onChange={(e) => setForm({ ...form, venue: e.target.value as VenueFormat })}
              className={fieldClass}
            >
              {["online", "onsite", "hybrid"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["organizer_zh", "主办（中）"],
              ["organizer_en", "Organizer (EN)"],
              ["summary_zh", "简介（中）", true],
              ["summary_en", "Summary (EN)", true],
              ["rules_zh", "规则（中）", true],
              ["rules_en", "Rules (EN)", true],
              ["focus_zh", "考察（中）", true],
              ["focus_en", "Focus (EN)", true],
              ["awards_zh", "奖项（中）", true],
              ["awards_en", "Awards (EN)", true],
              ["weight_zh", "含金量（中）", true],
              ["weight_en", "Weight (EN)", true],
              ["tags", "标签（逗号分隔）"],
              ["sites_zh", "赛点（中，换行）", true],
              ["sites_en", "Sites (EN, newline)", true],
              ["seasonJson", "season JSON 数组", true],
              ["extraLinksJson", "extra_links JSON 数组", true],
              ["note_zh", "运营备注（中）"],
              ["note_en", "Ops note (EN)"],
            ] as const
          ).map(([key, label, area]) => (
            <label key={key} className={`block text-xs text-slate-400 ${area ? "sm:col-span-2" : ""}`}>
              {label}
              {area ? (
                <textarea
                  value={form[key as keyof FormState] as string}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  className={areaClass}
                />
              ) : (
                <input
                  value={form[key as keyof FormState] as string}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  className={fieldClass}
                />
              )}
            </label>
          ))}
          <div className="flex flex-wrap gap-4 sm:col-span-2 text-sm">
            {(
              [
                ["featured", "精选 featured"],
                ["periodic", "常年 periodic"],
                ["hidden", "隐藏 hidden"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60 sm:col-span-2"
          >
            {busy ? "保存中…" : "保存"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">赛事数据管理</h2>
          <p className="mt-1 text-sm text-slate-400">
            完整 CRUD（数据库）。静态 <code className="rounded bg-black/30 px-1">src/data/contests.ts</code>{" "}
            仅作种子。{filteredHint}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-10 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14]"
        >
          新建
        </button>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索 slug / 名称 / 标签…"
          className="h-10 min-w-[16rem] flex-1 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
        />
        <button
          type="button"
          className="h-10 rounded-lg border border-white/15 px-3 text-sm"
          onClick={() => void reload()}
        >
          搜索 / 刷新
        </button>
      </div>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.slug} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {row.shortZh} / {row.shortEn}{" "}
                  <span className="text-xs text-slate-500">{row.category}</span>
                  {row.featured ? (
                    <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] uppercase text-amber-100">
                      featured
                    </span>
                  ) : null}
                  {row.hidden ? (
                    <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] uppercase text-rose-200">
                      hidden
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-slate-500">
                  {row.slug} · favorites {row.favoriteCount} · hot {row.popularity}
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <input
                    defaultValue={row.noteZh}
                    placeholder="运营备注（中）"
                    className="h-10 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
                    id={`note-zh-${row.slug}`}
                  />
                  <input
                    defaultValue={row.noteEn}
                    placeholder="Ops note (EN)"
                    className="h-10 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
                    id={`note-en-${row.slug}`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                  onClick={() => openEdit(row.slug)}
                >
                  编辑
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                  onClick={() => {
                    const noteZh =
                      (document.getElementById(`note-zh-${row.slug}`) as HTMLInputElement | null)?.value ??
                      "";
                    const noteEn =
                      (document.getElementById(`note-en-${row.slug}`) as HTMLInputElement | null)?.value ??
                      "";
                    setBusy(true);
                    void consoleUpsertContestOverride({
                      data: { slug: row.slug, hidden: !row.hidden, noteZh, noteEn },
                    })
                      .then(() => reload())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
                      .finally(() => setBusy(false));
                  }}
                >
                  {row.hidden ? "取消隐藏" : "隐藏"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="h-10 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200 disabled:opacity-40"
                  onClick={() => onDelete(row.slug)}
                >
                  删除
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
