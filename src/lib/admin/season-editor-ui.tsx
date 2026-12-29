/**
 * Row editors for `season` and `extra_links`.
 *
 * Replaces the raw JSON textareas the console used to ship. The failure they
 * had was quiet: a malformed array produced one message — "season JSON 无效" —
 * with no indication of which phase or which character was at fault, and a
 * stray bracket could drop every phase at once while still looking like a
 * successful save. Each row here validates independently and the error names
 * the row and the field, so a bad edit is fixable instead of a guessing game.
 *
 * The encode/decode/validation logic lives in `season-editor.ts`; this file is
 * only the form.
 */
import { PHASE_KEYS } from "@/data/enums";
import {
  emptyLinkRow,
  emptySeasonRow,
  type LinkRow,
  type SeasonRow,
} from "@/lib/admin/season-editor";

const input =
  "h-10 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-2 text-sm text-slate-100";
const head = "text-[11px] uppercase tracking-wide text-slate-500";

function IconButton({
  onClick,
  label,
  disabled,
}: {
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="h-9 w-9 shrink-0 rounded-lg border border-white/15 text-sm text-slate-300 disabled:opacity-30"
    >
      ×
    </button>
  );
}

export function SeasonEditor({
  rows,
  onChange,
}: {
  rows: SeasonRow[];
  onChange: (next: SeasonRow[]) => void;
}) {
  const update = (index: number, patch: Partial<SeasonRow>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className={head}>赛段 season（{rows.length} 段）· 时刻为北京时间，备注不会被当成日期</p>
        <button
          type="button"
          className="h-9 rounded-lg border border-white/15 px-3 text-xs"
          onClick={() => onChange([...rows, emptySeasonRow()])}
        >
          + 添加赛段
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">暂无赛段。常设赛事（如 Codeforces）不需要赛段。</p>
      ) : null}
      {rows.map((row, index) => (
        // `role="group"` + a label is the accessible way to tie a set of
        // related fields together, and it also gives a stable handle for the
        // e2e suite: "the row I just added" is otherwise indistinguishable from
        // the rows already there.
        <div
          key={index}
          role="group"
          aria-label={`赛段 ${index + 1}`}
          className="rounded-lg border border-white/10 bg-black/20 p-3"
        >
          <div className="grid gap-2 sm:grid-cols-[5rem_9rem_9rem_9rem_1fr]">
            <label className="block text-xs text-slate-400">
              年份
              <input
                value={row.year}
                inputMode="numeric"
                onChange={(e) => update(index, { year: e.target.value })}
                className={`${input} mt-1`}
              />
            </label>
            <label className="block text-xs text-slate-400">
              阶段
              <select
                value={row.phase}
                onChange={(e) => update(index, { phase: e.target.value })}
                className={`${input} mt-1`}
              >
                {PHASE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              开始
              <input
                value={row.start}
                placeholder="YYYY-MM-DD"
                onChange={(e) => update(index, { start: e.target.value })}
                className={`${input} mt-1`}
              />
              <input
                value={row.startTime}
                placeholder="HH:mm"
                aria-label={`赛段 ${index + 1} 开始时刻`}
                onChange={(e) => update(index, { startTime: e.target.value })}
                className={`${input} mt-1`}
              />
            </label>
            <label className="block text-xs text-slate-400">
              结束
              <input
                value={row.end}
                placeholder="YYYY-MM-DD"
                onChange={(e) => update(index, { end: e.target.value })}
                className={`${input} mt-1`}
              />
              <input
                value={row.endTime}
                placeholder="HH:mm"
                aria-label={`赛段 ${index + 1} 结束时刻`}
                onChange={(e) => update(index, { endTime: e.target.value })}
                className={`${input} mt-1`}
              />
            </label>
            <div className="flex items-end gap-1">
              <button
                type="button"
                className="h-10 w-9 rounded-lg border border-white/15 text-xs"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                aria-label="上移"
              >
                ↑
              </button>
              <button
                type="button"
                className="h-10 w-9 rounded-lg border border-white/15 text-xs"
                onClick={() => move(index, 1)}
                disabled={index === rows.length - 1}
                aria-label="下移"
              >
                ↓
              </button>
              <IconButton
                label={`删除第 ${index + 1} 段`}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              />
            </div>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <label className="block text-xs text-slate-400">
              来源编号（可选）
              <input
                value={row.eventId ?? ""}
                placeholder="例如 ahc077"
                aria-label={`赛段 ${index + 1} 来源编号`}
                onChange={(e) => update(index, { eventId: e.target.value })}
                className={`${input} mt-1`}
              />
            </label>
            <label className="block text-xs text-slate-400">
              阶段备注（中）
              <input
                value={row.noteZh}
                onChange={(e) => update(index, { noteZh: e.target.value })}
                className={`${input} mt-1`}
              />
            </label>
            <label className="block text-xs text-slate-400">
              Phase note (EN)
              <input
                value={row.noteEn}
                onChange={(e) => update(index, { noteEn: e.target.value })}
                className={`${input} mt-1`}
              />
            </label>
          </div>
        </div>
      ))}
    </div>
  );
}

export function LinkEditor({
  rows,
  onChange,
}: {
  rows: LinkRow[];
  onChange: (next: LinkRow[]) => void;
}) {
  const update = (index: number, patch: Partial<LinkRow>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className={head}>补充链接 extra_links（{rows.length} 条）</p>
        <button
          type="button"
          className="h-9 rounded-lg border border-white/15 px-3 text-xs"
          onClick={() => onChange([...rows, emptyLinkRow()])}
        >
          + 添加链接
        </button>
      </div>
      {rows.map((row, index) => (
        <div
          key={index}
          role="group"
          aria-label={`链接 ${index + 1}`}
          className="flex flex-wrap items-end gap-2 rounded-lg border border-white/10 bg-black/20 p-3"
        >
          <label className="block min-w-[8rem] flex-1 text-xs text-slate-400">
            名称（中）
            <input
              value={row.labelZh}
              onChange={(e) => update(index, { labelZh: e.target.value })}
              className={`${input} mt-1`}
            />
          </label>
          <label className="block min-w-[8rem] flex-1 text-xs text-slate-400">
            Label (EN)
            <input
              value={row.labelEn}
              onChange={(e) => update(index, { labelEn: e.target.value })}
              className={`${input} mt-1`}
            />
          </label>
          <label className="block min-w-[12rem] flex-[2] text-xs text-slate-400">
            网址（http/https）
            <input
              value={row.href}
              placeholder="https://…"
              onChange={(e) => update(index, { href: e.target.value })}
              className={`${input} mt-1`}
            />
          </label>
          <IconButton
            label={`删除第 ${index + 1} 条链接`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          />
        </div>
      ))}
    </div>
  );
}
