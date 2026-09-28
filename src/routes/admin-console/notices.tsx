import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  consoleCreateNotice,
  consoleDeleteNotice,
  consoleListNotices,
  type ConsoleNotice,
} from "@/lib/admin/console.functions";

export const Route = createFileRoute("/admin-console/notices")({
  component: ConsoleNotices,
});

const empty = { titleZh: "", titleEn: "", bodyZh: "", bodyEn: "" };

function ConsoleNotices() {
  const [rows, setRows] = useState<ConsoleNotice[]>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = () =>
    consoleListNotices()
      .then(setRows)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Error"));

  useEffect(() => {
    void reload();
  }, []);

  const onPublish = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    void consoleCreateNotice({ data: form })
      .then(() => {
        setForm(empty);
        return reload();
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "";
        setError(message === "Missing fields" ? "请填完整中英标题与正文" : message || "Error");
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">站点公告</h2>
        <p className="mt-1 text-sm text-slate-400">发布到前台首页的中英双语公告。</p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <form onSubmit={onPublish} className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2">
        {(
          [
            ["titleZh", "标题（中）"],
            ["titleEn", "Title (EN)"],
            ["bodyZh", "正文（中）"],
            ["bodyEn", "Body (EN)"],
          ] as const
        ).map(([key, label]) =>
          key.startsWith("body") ? (
            <label key={key} className="block text-xs text-slate-400">
              {label}
              <textarea
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 min-h-24 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 py-2 text-base text-slate-100"
              />
            </label>
          ) : (
            <label key={key} className="block text-xs text-slate-400">
              {label}
              <input
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-base text-slate-100"
              />
            </label>
          ),
        )}
        <button
          type="submit"
          disabled={busy}
          className="h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60 sm:col-span-2"
        >
          {busy ? "发布中…" : "发布公告"}
        </button>
      </form>
      <ul className="space-y-2">
        {rows.map((notice) => (
          <li key={notice.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{notice.titleZh}</p>
                <p className="text-sm text-slate-400">{notice.titleEn}</p>
                <p className="mt-2 text-sm text-slate-300">{notice.bodyZh}</p>
              </div>
              <button
                type="button"
                className="h-10 shrink-0 rounded-lg border border-white/15 px-3 text-sm"
                onClick={() => {
                  void consoleDeleteNotice({ data: notice.id }).then(() => reload());
                }}
              >
                删除
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
