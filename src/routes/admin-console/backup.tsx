import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { consoleExportAudits, consoleExportBackup } from "@/lib/admin/console.functions";
import { Panel } from "@/lib/admin/ui";
import { downloadText } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/backup")({
  component: ConsoleBackup,
});

/**
 * The operator's escape hatch.
 *
 * Everything on the public site is otherwise only reachable one record at a
 * time through the console, and there is no way to take a copy. A mistake —
 * a bulk edit with the wrong checkbox, a bad import — is corrected by retyping
 * from memory. This page produces one file with the whole catalog.
 */
function ConsoleBackup() {
  const [busy, setBusy] = useState<"" | "backup" | "audits">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const onBackup = () => {
    setBusy("backup");
    setNote("");
    setError("");
    void consoleExportBackup()
      .then((result) => {
        downloadText(result.filename, result.contentType, result.body);
        setNote(`已导出 ${result.total} 条记录（赛事 + 公告）到 ${result.filename}`);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"))
      .finally(() => setBusy(""));
  };

  const onAudits = () => {
    setBusy("audits");
    setNote("");
    setError("");
    void consoleExportAudits({ data: {} })
      .then((result) => {
        downloadText(result.filename, result.contentType, result.body);
        setNote(
          result.truncated > 0
            ? `已导出 ${result.written} 条审计日志；另有 ${result.truncated} 条超过上限未包含。`
            : `已导出全部 ${result.written} 条审计日志。`,
        );
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"))
      .finally(() => setBusy(""));
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">备份与导出</h2>
        <p className="mt-1 text-sm text-slate-400">
          把后台能编辑的内容一次性取出来。没有这一步，误删或误改只能靠重打。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {note ? <p className="text-sm text-cyan-300">{note}</p> : null}

      <Panel title="站点内容（JSON）">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <p className="text-sm text-slate-300">
            全部赛事的完整字段（含赛段、外链、隐藏状态与运营备注）与全部中英双语公告。
          </p>
          <button
            type="button"
            disabled={busy !== ""}
            className="mt-3 h-11 rounded-lg bg-cyan-500 px-4 text-sm font-medium text-[#0a0e14] disabled:opacity-60"
            onClick={onBackup}
          >
            {busy === "backup" ? "生成中…" : "下载站点内容 JSON"}
          </button>
        </div>
      </Panel>

      <Panel title="审计日志（CSV）">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <p className="text-sm text-slate-300">
            全部审计日志（此处不套用筛选；要按条件导出请用日志页的导出按钮）。带 UTF-8 BOM，Excel 直接打开不乱码。
          </p>
          <button
            type="button"
            disabled={busy !== ""}
            className="mt-3 h-11 rounded-lg border border-white/15 px-4 text-sm disabled:opacity-40"
            onClick={onAudits}
          >
            {busy === "audits" ? "生成中…" : "下载全量审计 CSV"}
          </button>
        </div>
      </Panel>

      {/*
        Stating the omissions is part of the feature. A backup page that exports
        "everything" and silently leaves out account data would be worse than
        one that says what it does not contain — an operator restoring from this
        file has to know what they still need elsewhere.
      */}
      <Panel title="不会包含在导出里">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-400">
          <li>用户账号（姓名、邮箱）</li>
          <li>密码哈希</li>
          <li>登录会话与 IP</li>
          <li>API 令牌与 webhook 投递记录</li>
          <li>审计日志（用上面的 CSV 单独导出）</li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">
          这些数据留在数据库里。导出的文件会离开后台，拿一份包含密码哈希和会话的文件等于把整个站点的登录能力复制出去。
        </p>
      </Panel>
    </div>
  );
}
