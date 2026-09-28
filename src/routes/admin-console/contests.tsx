import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  consoleListContests,
  consoleUpsertContestOverride,
  type ConsoleContest,
} from "@/lib/admin/console.functions";

export const Route = createFileRoute("/admin-console/contests")({
  component: ConsoleContests,
});

function ConsoleContests() {
  const [rows, setRows] = useState<ConsoleContest[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const reload = () =>
    consoleListContests()
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload();
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">赛事数据管理</h2>
        <p className="mt-1 text-sm text-slate-400">
          正文仍在 <code className="rounded bg-black/30 px-1">src/data/contests.ts</code>
          ；此处可隐藏展示、附加运营备注，并查看收藏热度。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.slug} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {row.shortZh} / {row.shortEn}{" "}
                  <span className="text-xs text-slate-500">{row.category}</span>
                  {row.hidden ? (
                    <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] uppercase text-rose-200">
                      hidden
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-slate-500">
                  {row.slug} · favorites {row.favoriteCount}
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
                  disabled={busy === row.slug}
                  className="h-10 rounded-lg border border-white/15 px-3 text-sm disabled:opacity-40"
                  onClick={() => {
                    const noteZh =
                      (document.getElementById(`note-zh-${row.slug}`) as HTMLInputElement | null)
                        ?.value ?? "";
                    const noteEn =
                      (document.getElementById(`note-en-${row.slug}`) as HTMLInputElement | null)
                        ?.value ?? "";
                    setBusy(row.slug);
                    void consoleUpsertContestOverride({
                      data: { slug: row.slug, hidden: !row.hidden, noteZh, noteEn },
                    })
                      .then(() => reload())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
                      .finally(() => setBusy(null));
                  }}
                >
                  {row.hidden ? "取消隐藏" : "前台隐藏"}
                </button>
                <button
                  type="button"
                  disabled={busy === row.slug}
                  className="h-10 rounded-lg border border-cyan-500/40 px-3 text-sm text-cyan-200 disabled:opacity-40"
                  onClick={() => {
                    const noteZh =
                      (document.getElementById(`note-zh-${row.slug}`) as HTMLInputElement | null)
                        ?.value ?? "";
                    const noteEn =
                      (document.getElementById(`note-en-${row.slug}`) as HTMLInputElement | null)
                        ?.value ?? "";
                    setBusy(row.slug);
                    void consoleUpsertContestOverride({
                      data: { slug: row.slug, hidden: row.hidden, noteZh, noteEn },
                    })
                      .then(() => reload())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"))
                      .finally(() => setBusy(null));
                  }}
                >
                  保存备注
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
