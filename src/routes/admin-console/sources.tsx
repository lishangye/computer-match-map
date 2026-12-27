import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  consoleDeleteSource,
  consoleListSources,
  consoleSaveSource,
  consoleSourceHealth,
  consoleSyncSources,
  type ConsoleSource,
  type ContestSourceHealth,
} from "@/lib/admin/sources.functions";
import { SOURCE_KINDS, type SourceKind, type SourceState } from "@/lib/sources";
import { sourceKindLabel } from "@/lib/sources";
import { formatDay } from "@/lib/contest";
import { useI18n } from "@/lib/i18n";

/**
 * Source management.
 *
 * One editor, reachable two ways: from the console nav for a sweep across every
 * contest, and from a contest's own page with `?slug=`. A second editor embedded
 * in the contest form would be a second copy of the same rules — and the two would
 * drift, which is how "mark as checked" ends up meaning two different things.
 *
 * Filters live in the URL. This is the screen an operator comes back to while
 * working through a list, and losing the filter to a refresh is what makes people
 * start keeping notes in a text file instead.
 *
 * Not paginated: the whole registry is one query with the filters in SQL, and at
 * this size a pager would only hide rows behind a control that has to be
 * maintained. If it ever outgrows one screen, `consoleListSources` is already the
 * place to add limit/offset.
 */
export const Route = createFileRoute("/admin-console/sources")({
  // Explicitly optional: inferred, TypeScript makes all four required, and a link
  // that only wants `?slug=` would then have to spell out three undefineds.
  validateSearch: (search: Record<string, unknown>): {
    slug?: string;
    state?: string;
    kind?: string;
    q?: string;
  } => ({
    slug: typeof search.slug === "string" ? search.slug : undefined,
    state: typeof search.state === "string" ? search.state : undefined,
    kind: typeof search.kind === "string" ? search.kind : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
  }),
  component: ConsoleSources,
});

const STATES: ReadonlyArray<SourceState | ""> = ["", "unchecked", "stale", "fresh", "broken"];

type FormState = {
  id?: number;
  contestSlug: string;
  kind: SourceKind;
  labelZh: string;
  labelEn: string;
  href: string;
  noteZh: string;
  noteEn: string;
  sortOrder: string;
  broken: boolean;
  checked: boolean;
};

const emptyForm = (contestSlug: string): FormState => ({
  contestSlug,
  kind: "official",
  labelZh: "",
  labelEn: "",
  href: "",
  noteZh: "",
  noteEn: "",
  sortOrder: "0",
  broken: false,
  checked: false,
});

function errorText(err: unknown, t: ReturnType<typeof useI18n>["t"]): string {
  const message = err instanceof Error ? err.message : "";
  if (message === "Forbidden") return t.sourceErrorForbidden;
  if (message.includes("只支持 http")) return t.sourceErrorHttpOnly;
  if (message.includes("链接格式")) return t.sourceErrorBadUrl;
  if (message.includes("赛事不存在")) return t.sourceErrorContestNotFound;
  if (message.includes("赛事标识")) return t.sourceErrorBadSlug;
  return message || t.actionFailed;
}

function ConsoleSources() {
  const { t, lang } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [rows, setRows] = useState<ConsoleSource[]>([]);
  const [health, setHealth] = useState<ContestSourceHealth[]>([]);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [form, setForm] = useState<FormState>(() => emptyForm(search.slug ?? ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncNote, setSyncNote] = useState("");

  const filter = useMemo(
    () => ({ slug: search.slug, state: search.state, kind: search.kind, q: search.q }),
    [search.slug, search.state, search.kind, search.q],
  );

  const reload = () =>
    Promise.all([
      consoleListSources({ data: filter }).catch((err: unknown) => {
        setError(errorText(err, t));
        return [] as ConsoleSource[];
      }),
      consoleSourceHealth().catch(() => [] as ContestSourceHealth[]),
    ]).then(([sources, coverage]) => {
      setRows(sources);
      setHealth(coverage);
    });

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.slug, filter.state, filter.kind, filter.q]);

  // Keep the add-form pointed at whatever contest is being filtered to, so the
  // common case ("I am working on NOIP") never needs the dropdown at all.
  useEffect(() => {
    setForm((current) => (current.contestSlug ? current : emptyForm(search.slug ?? "")));
  }, [search.slug]);

  useEffect(() => {
    // Slug choices come from the health query rather than a second server call.
    setSlugs(health.map((entry) => entry.slug));
  }, [health]);

  const setFilter = (patch: Partial<typeof filter>) => {
    void navigate({ search: (prev) => ({ ...prev, ...patch }) });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    void consoleSaveSource({
      data: {
        id: form.id,
        contestSlug: form.contestSlug,
        kind: form.kind,
        labelZh: form.labelZh,
        labelEn: form.labelEn,
        href: form.href,
        noteZh: form.noteZh,
        noteEn: form.noteEn,
        sortOrder: Number(form.sortOrder) || 0,
        broken: form.broken,
        // One-shot. Saving a label is not evidence that anybody opened the page,
        // so the box is never sticky: once you tick it and save, it clears.
        checked: form.checked,
      },
    })
      .then(() => {
        setForm(emptyForm(form.contestSlug));
        return reload();
      })
      .catch((err: unknown) => setError(errorText(err, t)))
      .finally(() => setBusy(false));
  };

  const quick = (source: ConsoleSource, patch: { broken?: boolean; checked?: boolean }) => {
    setError("");
    void consoleSaveSource({
      data: {
        id: source.id,
        contestSlug: source.contestSlug,
        kind: source.kind as SourceKind,
        labelZh: source.labelZh,
        labelEn: source.labelEn,
        href: source.href,
        noteZh: source.noteZh,
        noteEn: source.noteEn,
        sortOrder: source.sortOrder,
        broken: patch.broken ?? source.broken,
        checked: patch.checked === true,
      },
    })
      .then(() => reload())
      .catch((err: unknown) => setError(errorText(err, t)));
  };

  const needsAttention = health.filter(
    (entry) =>
      entry.lacksFirstParty ||
      entry.coverage.broken > 0 ||
      entry.coverage.unchecked > 0 ||
      entry.coverage.stale > 0,
  );
  const visible = search.slug ? health.filter((entry) => entry.slug === search.slug) : needsAttention;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">{t.sourcesAdminTitle}</h2>
        <p className="mt-1 text-sm text-slate-400">{t.sourcesAdminBody}</p>
        <p className="mt-1 text-sm text-slate-500">{t.sourceRemoveHint}</p>
      </div>

      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {syncNote ? <p className="text-sm text-emerald-300">{syncNote}</p> : null}

      <div className="flex min-w-0 max-w-full flex-wrap items-end gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <label className="block min-w-0 max-w-full text-xs text-slate-400">
          {t.sourceFilterContest}
          <select
            value={search.slug ?? ""}
            onChange={(e) => setFilter({ slug: e.target.value || undefined })}
            className="mt-1 h-11 w-full min-w-0 max-w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          >
            <option value="">{t.sourceAllWithCount.replace("{n}", String(health.length))}</option>
            {health.map((entry) => (
              <option key={entry.slug} value={entry.slug}>
                {lang === "en" ? entry.nameEn : entry.nameZh}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-0 max-w-full text-xs text-slate-400">
          {t.sourceFilterState}
          <select
            value={search.state ?? ""}
            onChange={(e) => setFilter({ state: e.target.value || undefined })}
            className="mt-1 h-11 w-full min-w-0 max-w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          >
            {STATES.map((state) => (
              <option key={state} value={state}>
                {state ? stateLabel(state, t) : t.all}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-0 max-w-full text-xs text-slate-400">
          {t.sourceFilterKind}
          <select
            value={search.kind ?? ""}
            onChange={(e) => setFilter({ kind: e.target.value || undefined })}
            className="mt-1 h-11 w-full min-w-0 max-w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          >
            <option value="">{t.all}</option>
            {SOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {sourceKindLabel(kind, t)}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-0 max-w-full flex-1 basis-48 text-xs text-slate-400">
          {t.search}
          <input
            value={search.q ?? ""}
            onChange={(e) => setFilter({ q: e.target.value || undefined })}
            placeholder={t.sourceSearchPlaceholder}
            className="mt-1 h-11 w-full min-w-0 max-w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <button
          type="button"
          className="h-11 rounded-lg border border-white/15 px-4 text-sm"
          onClick={() => {
            setSyncNote("");
            void consoleSyncSources({ data: undefined })
              .then((result) => {
                setSyncNote(t.sourceSyncResult.replace("{n}", String(result.contests)));
                return reload();
              })
              .catch((err: unknown) => setError(errorText(err, t)));
          }}
        >
          {t.sourceSync}
        </button>
      </div>

      <section aria-label={t.sourceHealthTitle}>
        <h3 className="text-lg font-semibold">
          {search.slug ? t.sourceCoverageForContest : t.sourceHealthTitle}
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          {search.slug ? t.sourceHealthBody : `${t.sourceHealthBody} (${visible.length})`}
        </p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((entry) => (
            <li
              key={entry.slug}
              className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
              data-source-health={entry.slug}
            >
              <button
                type="button"
                className="text-left text-sm font-medium hover:text-cyan-300"
                onClick={() => setFilter({ slug: entry.slug })}
              >
                {lang === "en" ? entry.nameEn : entry.nameZh}
              </button>
              <p className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                {entry.coverage.total === 0 ? (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">
                    {t.sourceNoSources}
                  </span>
                ) : (
                  <>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                      {t.sourceFirstParty} {entry.coverage.firstParty} · {t.sourceThirdParty}{" "}
                      {entry.coverage.thirdParty}
                    </span>
                    {entry.coverage.unchecked > 0 ? (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                        {t.sourceUnchecked} {entry.coverage.unchecked}
                      </span>
                    ) : null}
                    {entry.coverage.stale > 0 ? (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                        {t.sourceStale} {entry.coverage.stale}
                      </span>
                    ) : null}
                    {entry.coverage.broken > 0 ? (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">
                        {t.sourceBroken} {entry.coverage.broken}
                      </span>
                    ) : null}
                  </>
                )}
                {entry.lacksFirstParty ? (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">
                    {t.sourceNeedsFirstParty}
                  </span>
                ) : null}
              </p>
            </li>
          ))}
          {visible.length === 0 ? (
            <li className="text-sm text-slate-500">{search.slug ? t.sourceNoSources : t.sourceHealthEmpty}</li>
          ) : null}
        </ul>
      </section>

      <form
        onSubmit={onSubmit}
        data-testid="source-form"
        className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2"
      >
        <label className="block text-xs text-slate-400">
          {t.sourceFilterContest}
          <select
            value={form.contestSlug}
            onChange={(e) => setForm({ ...form, contestSlug: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          >
            <option value="">{t.sourceSelectContest}</option>
            {slugs.map((slug) => (
              <option key={slug} value={slug}>
                {health.find((entry) => entry.slug === slug)?.[lang === "en" ? "nameEn" : "nameZh"] ?? slug}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-slate-400">
          {t.sourceKind}
          <select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as SourceKind })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          >
            {SOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {sourceKindLabel(kind, t)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-slate-400 sm:col-span-2">
          {t.sourceUrl}
          <input
            value={form.href}
            onChange={(e) => setForm({ ...form, href: e.target.value })}
            placeholder="https://"
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <label className="block text-xs text-slate-400">
          {t.sourceLabelZh}
          <input
            value={form.labelZh}
            onChange={(e) => setForm({ ...form, labelZh: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <label className="block text-xs text-slate-400">
          {t.sourceLabelEn}
          <input
            value={form.labelEn}
            onChange={(e) => setForm({ ...form, labelEn: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <label className="block text-xs text-slate-400">
          {t.sourceNoteZh}
          <input
            value={form.noteZh}
            onChange={(e) => setForm({ ...form, noteZh: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <label className="block text-xs text-slate-400">
          {t.sourceNoteEn}
          <input
            value={form.noteEn}
            onChange={(e) => setForm({ ...form, noteEn: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <label className="block text-xs text-slate-400">
          {t.sourceSortOrder}
          <input
            type="number"
            value={form.sortOrder}
            onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
            className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
          />
        </label>
        <div className="flex flex-col justify-end gap-2">
          <label className="flex items-start gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              data-testid="source-checked"
              checked={form.checked}
              onChange={(e) => setForm({ ...form, checked: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            {t.sourceMarkChecked}
          </label>
          <label className="flex items-start gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={form.broken}
              onChange={(e) => setForm({ ...form, broken: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            {t.sourceMarkBroken}
          </label>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60"
          >
            {busy ? t.saving : form.id ? t.saveChanges : t.sourceAdd}
          </button>
          {form.id ? (
            <button
              type="button"
              className="h-11 rounded-lg border border-white/15 px-4 text-sm"
              onClick={() => setForm(emptyForm(search.slug ?? form.contestSlug))}
            >
              {t.cancelEdit}
            </button>
          ) : null}
        </div>
      </form>

      <p className="text-sm text-slate-500">{t.sourceTotal.replace("{n}", String(rows.length))}</p>
      <ul className="space-y-2">
        {rows.map((source) => (
          <li
            key={source.id}
            data-testid={`source-${source.id}`}
            data-source-state={source.state}
            className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {(lang === "en" ? source.labelEn || source.labelZh : source.labelZh || source.labelEn) || source.href}
                </p>
                <a
                  href={source.href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="break-all text-xs text-slate-400 underline underline-offset-4 hover:text-cyan-300"
                >
                  {source.href}
                </a>
                <p className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                    {sourceKindLabel(source.kind, t)}
                  </span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                    {source.firstParty ? t.sourceFirstParty : t.sourceThirdParty}
                  </span>
                  <span
                    className={
                      source.state === "broken"
                        ? "rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200"
                        : source.state === "stale"
                          ? "rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200"
                          : "rounded bg-white/10 px-1.5 py-0.5 text-slate-300"
                    }
                    data-testid={`source-state-${source.id}`}
                  >
                    {source.checkedAt
                      ? `${stateLabel(source.state, t)} · ${t.sourceCheckedOn} ${formatDay(source.checkedAt, lang)}`
                      : stateLabel(source.state, t)}
                  </span>
                  <span className="rounded bg-white/5 px-1.5 py-0.5 text-slate-400">
                    {lang === "en" ? source.contestNameEn : source.contestNameZh}
                  </span>
                </p>
                {source.noteZh || source.noteEn ? (
                  <p className="mt-1 text-xs text-slate-400">
                    {lang === "zh" ? source.noteZh || source.noteEn : source.noteEn || source.noteZh}
                  </p>
                ) : null}
              </div>
              <div className="flex w-full min-w-0 flex-wrap gap-2 sm:w-auto sm:shrink-0">
                <button
                  type="button"
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() =>
                    setForm({
                      id: source.id,
                      contestSlug: source.contestSlug,
                      kind: source.kind as SourceKind,
                      labelZh: source.labelZh,
                      labelEn: source.labelEn,
                      href: source.href,
                      noteZh: source.noteZh,
                      noteEn: source.noteEn,
                      sortOrder: String(source.sortOrder),
                      broken: source.broken,
                      checked: false,
                    })
                  }
                >
                  {t.edit}
                </button>
                <button
                  type="button"
                  data-testid={`source-check-${source.id}`}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() => quick(source, { checked: true })}
                >
                  {t.sourceMarkCheckedAction}
                </button>
                <button
                  type="button"
                  aria-pressed={source.broken}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() => quick(source, { broken: !source.broken })}
                >
                  {source.broken ? t.sourceClearBrokenAction : t.sourceMarkBrokenAction}
                </button>
                <button
                  type="button"
                  className="h-10 rounded-lg border border-rose-500/40 px-3 text-sm text-rose-200"
                  onClick={() => {
                    if (!window.confirm(`${t.sourceRemoveConfirm.replace("{n}", source.href)}\n\n${t.sourceRemoveHint}`)) return;
                    void consoleDeleteSource({ data: { id: source.id } })
                      .then(() => reload())
                      .catch((err: unknown) => setError(errorText(err, t)));
                  }}
                >
                  {t.sourceRemove}
                </button>
              </div>
            </div>
          </li>
        ))}
        {rows.length === 0 ? <li className="text-sm text-slate-500">{t.sourceEmpty}</li> : null}
      </ul>
    </div>
  );
}

function stateLabel(state: SourceState, t: ReturnType<typeof useI18n>["t"]): string {
  if (state === "broken") return t.sourceBroken;
  if (state === "unchecked") return t.sourceUnchecked;
  if (state === "stale") return t.sourceStale;
  return t.sourceChecked;
}
