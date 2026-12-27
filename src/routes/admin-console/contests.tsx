import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  consoleBatchUpdateContests,
  consoleCreateContest,
  consoleDeleteContest,
  consoleGetContest,
  consoleListContestsFull,
  consoleRankedContests,
  consoleUpdateContest,
  consoleUpsertContestOverride,
  consoleVerifyContest,
  type ConsoleContest,
  type ConsoleRankedContest,
} from "@/lib/admin/console.functions";
import { MAX_BATCH_SIZE, planBulk } from "@/lib/admin/bulk";
import {
  linkToRows,
  rowsToLinks,
  rowsToSeason,
  seasonToRows,
  type LinkRow,
  type SeasonRow,
} from "@/lib/admin/season-editor";
import { LinkEditor, SeasonEditor } from "@/lib/admin/season-editor-ui";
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
  seasonRows: SeasonRow[];
  linkRows: LinkRow[];
  popularity: string;
  prize_usd: string;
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
  seasonRows: [],
  linkRows: [],
  popularity: "50",
  prize_usd: "",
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
    seasonRows: seasonToRows(c.season),
    linkRows: linkToRows(c.extra_links),
    popularity: String(c.popularity ?? 50),
    prize_usd: c.prize_usd !== undefined ? String(c.prize_usd) : "",
    featured: Boolean(c.featured),
    periodic: Boolean(c.periodic),
    hidden: Boolean(c.hidden),
    note_zh: c.note_zh ?? "",
    note_en: c.note_en ?? "",
  };
}

/**
 * Build the save payload.
 *
 * `season` and `extra_links` are validated here rather than on the server so the
 * message can name the offending row and field. The server still validates
 * independently — this is a better error message, not the only check.
 */
function toPayload(form: FormState) {
  const slug = form.slug.trim().toLowerCase();
  const prizeRaw = form.prize_usd.trim();
  let prize_usd: number | null = null;
  if (prizeRaw) {
    const prize = Number(prizeRaw);
    if (!Number.isFinite(prize) || prize <= 0) {
      throw new Error("现金奖池（USD）必须是正数；留空表示清除。");
    }
    prize_usd = Math.round(prize);
  }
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
    season: rowsToSeason(form.seasonRows),
    extra_links: rowsToLinks(form.linkRows),
    popularity: Number(form.popularity) || 0,
    prize_usd,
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
  "mt-1 min-h-24 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 py-2 text-sm text-slate-100";

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return "操作失败，请稍后重试";
}

function ConsoleContests() {
  const [rows, setRows] = useState<ConsoleContest[]>([]);
  const [ranked, setRanked] = useState<ConsoleRankedContest[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [selected, setSelected] = useState<string[]>([]);
  const [showRank, setShowRank] = useState(false);
  const [batch, setBatch] = useState<{ hidden: "" | boolean; featured: "" | boolean; popularity: string }>(
    { hidden: "", featured: "", popularity: "" },
  );

  const reload = (search = q) =>
    Promise.all([
      consoleListContestsFull({ data: { q: search } }).then(setRows),
      consoleRankedContests().then(setRanked),
    ]).catch((err: unknown) => setError(errorText(err)));

  useEffect(() => {
    void reload("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredHint = useMemo(() => `共 ${rows.length} 场`, [rows.length]);

  const openCreate = () => {
    setForm(emptyForm());
    setEditingSlug(null);
    setMode("create");
    setError("");
    setNotice("");
  };

  const openEdit = (slug: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    void consoleGetContest({ data: slug })
      .then((contest) => {
        setForm(fromContest(contest));
        setEditingSlug(contest.slug);
        setMode("edit");
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    let payload: ReturnType<typeof toPayload>;
    try {
      payload = toPayload(form);
    } catch (err) {
      setError(errorText(err));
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
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  const onDelete = (slug: string) => {
    if (!window.confirm(`确认删除赛事 ${slug}？此操作不可恢复。`)) return;
    setBusy(true);
    void consoleDeleteContest({ data: slug })
      .then(() => reload())
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  const toggleSelect = (slug: string) =>
    setSelected((current) =>
      current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug],
    );

  const onBatch = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    // Send the *raw* request, not the validated plan. The server fn's own
    // validator is `planBulk`, and `planBulk`'s output has a different shape
    // (`{slugs, change}`) than its input (`{slugs, hidden, …}`) — feeding the
    // result back in makes the server see no changes and refuse, while the
    // client has already shown a selection.
    const raw = {
      slugs: selected,
      hidden: batch.hidden === "" ? undefined : batch.hidden,
      featured: batch.featured === "" ? undefined : batch.featured,
      popularity: batch.popularity === "" ? undefined : batch.popularity,
    };
    // Validated here too, purely for the immediate message. The server is the
    // authority; this is not a second rule set.
    try {
      planBulk(raw);
    } catch (err) {
      setError(errorText(err));
      return;
    }
    setBusy(true);
    void consoleBatchUpdateContests({ data: raw })
      .then((result) => {
        const missing = result.missing.length ? `；${result.missing.length} 场不存在已跳过` : "";
        setNotice(`已更新 ${result.changed.length} 场${missing}`);
        setSelected([]);
        return reload();
      })
      .catch((err: unknown) => setError(errorText(err)))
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
              setNotice("");
            }}
          >
            返回列表
          </button>
        </div>
        {error ? <p className="text-sm text-rose-400">{error}</p> : null}
        {notice ? <p className="text-sm text-cyan-300">{notice}</p> : null}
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
              ["prize_usd", "现金奖池 USD（留空清除）"],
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
              {["oi", "algorithm", "ctf", "systems", "dev", "online", "ai"].map((c) => (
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
          <div className="sm:col-span-2">
            <SeasonEditor
              rows={form.seasonRows}
              onChange={(seasonRows) => setForm({ ...form, seasonRows })}
            />
          </div>
          <div className="sm:col-span-2">
            <LinkEditor rows={form.linkRows} onChange={(linkRows) => setForm({ ...form, linkRows })} />
            {/* The links above are the catalog list. The source registry is where they get
                classified, dated and marked broken. Saving a contest registers any new link
                there, so the two cannot drift apart silently. */}
            <p className="mt-2 text-xs text-slate-500">
              保存后这里的链接会自动登记到源头清单。分类、核对日期、标记失效请到
              <Link
                to="/admin-console/sources"
                search={{ slug: form.slug }}
                className="ml-1 text-cyan-300 underline underline-offset-4"
              >
                信息源头
              </Link>
              。
            </p>
          </div>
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
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowRank((current) => !current)}
            className="h-10 rounded-lg border border-white/15 px-3 text-sm"
          >
            {showRank ? "收起热度排序预览" : "热度排序预览"}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="h-10 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14]"
          >
            新建
          </button>
        </div>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {notice ? <p className="text-sm text-cyan-300">{notice}</p> : null}

      {showRank ? (
        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <h3 className="text-sm font-medium">热度排序预览</h3>
          <p className="mt-1 text-xs text-slate-400">
            前台「最热」排序以及 start / deadline / 搜索结果并列打破时都按 <code>popularity</code> 降序。
            这是<strong>手工填写</strong>的数字，<strong>不是</strong>由收藏数算出来的——两者没有任何联动。
          </p>
          <ol className="mt-3 space-y-1 text-sm">
            {ranked.map((item) => (
              <li key={item.slug} className="flex flex-wrap items-baseline gap-2">
                <span className="w-8 shrink-0 text-right tabular-nums text-slate-500">{item.rank}</span>
                <span className="font-medium">{item.name}</span>
                <span className="text-xs text-slate-500">{item.slug}</span>
                <span className="text-xs text-cyan-300">hot {item.popularity}</span>
                <span className="text-xs text-slate-500">收藏 {item.favoriteCount}</span>
                {item.tied ? <span className="text-[10px] text-amber-300/80">热度并列</span> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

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
        <button
          type="button"
          className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
          disabled={rows.length === 0}
          onClick={() =>
            setSelected(selected.length === rows.length ? [] : rows.map((row) => row.slug))
          }
        >
          {selected.length === rows.length && rows.length > 0 ? "取消全选" : "全选本页"}
        </button>
      </div>

      {selected.length > 0 ? (
        <form
          onSubmit={onBatch}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.06] p-4"
        >
          <p className="text-sm text-cyan-100">已选 {selected.length} 场</p>
          <label className="block text-xs text-slate-400">
            隐藏
            <select
              name="batchHidden"
              value={batch.hidden === "" ? "" : String(batch.hidden)}
              onChange={(e) =>
                setBatch({
                  ...batch,
                  hidden: e.target.value === "" ? "" : e.target.value === "true",
                })
              }
              className={fieldClass}
            >
              <option value="">不修改</option>
              <option value="true">全部隐藏</option>
              <option value="false">全部取消隐藏</option>
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            精选
            <select
              name="batchFeatured"
              value={batch.featured === "" ? "" : String(batch.featured)}
              onChange={(e) =>
                setBatch({
                  ...batch,
                  featured: e.target.value === "" ? "" : e.target.value === "true",
                })
              }
              className={fieldClass}
            >
              <option value="">不修改</option>
              <option value="true">设为精选</option>
              <option value="false">取消精选</option>
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            热度（留空不修改）
            <input
              value={batch.popularity}
              inputMode="numeric"
              onChange={(e) => setBatch({ ...batch, popularity: e.target.value })}
              className={fieldClass}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60"
          >
            {busy ? "应用中…" : `应用到 ${selected.length} 场`}
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-white/15 px-3 text-sm"
            onClick={() => setSelected([])}
          >
            取消选择
          </button>
          <p className="w-full text-[11px] text-slate-500">
            单次最多 {MAX_BATCH_SIZE} 场。不填任何一项会被拒绝——空操作看起来像成功，实际上什么都没做。
          </p>
        </form>
      ) : null}

      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.slug} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <label className="flex min-w-0 flex-1 items-start gap-3">
                <input
                  type="checkbox"
                  checked={selected.includes(row.slug)}
                  onChange={() => toggleSelect(row.slug)}
                  className="mt-1.5"
                  aria-label={`选择 ${row.slug}`}
                />
                <span className="min-w-0">
                  <span className="block font-medium">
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
                  </span>
                  <span className="block text-xs text-slate-500">
                    {row.slug} · 收藏 {row.favoriteCount} · 热度 {row.popularity}
                    {row.updatedAt ? ` · 更新于 ${row.updatedAt.slice(0, 10)}` : ""}
                    {row.verifiedAt ? ` · 已核对 ${row.verifiedAt.slice(0, 10)}` : " · 未核对"}
                  </span>
                  <span className="mt-2 grid gap-2 sm:grid-cols-2">
                    <input
                      defaultValue={row.noteZh}
                      placeholder="运营备注（中）"
                      className="h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
                      id={`note-zh-${row.slug}`}
                    />
                    <input
                      defaultValue={row.noteEn}
                      placeholder="Ops note (EN)"
                      className="h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
                      id={`note-en-${row.slug}`}
                    />
                  </span>
                </span>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                  onClick={() => openEdit(row.slug)}
                >
                  编辑
                </button>
                {/*
                  Verification is a SEPARATE stamp from "updated". Re-checking a
                  contest and confirming nothing changed does not write the row,
                  so without this button a carefully verified record and one
                  nobody ever opened are indistinguishable to a reader.
                */}
                <button
                  type="button"
                  data-testid={`verify-${row.slug}`}
                  aria-pressed={Boolean(row.verifiedAt)}
                  disabled={busy}
                  className={
                    row.verifiedAt
                      ? "h-10 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-sm text-emerald-200 disabled:opacity-40"
                      : "h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                  }
                  onClick={() => {
                    setBusy(true);
                    void consoleVerifyContest({ data: { slug: row.slug, verified: !row.verifiedAt } })
                      .then(() => reload())
                      .catch((err: unknown) => setError(errorText(err)))
                      .finally(() => setBusy(false));
                  }}
                >
                  {row.verifiedAt ? `已核对 ${row.verifiedAt.slice(0, 10)}` : "标记为已核对"}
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
                      .catch((err: unknown) => setError(errorText(err)))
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
