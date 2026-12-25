import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  consoleExportFeedback,
  consoleListFeedback,
  consolePromoteSubmission,
  consoleUpdateFeedback,
  type ConsoleFeedback,
} from "@/lib/admin/feedback.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";
import { downloadText } from "@/lib/export";
import {
  FEEDBACK_KINDS,
  FEEDBACK_KIND_LABELS,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABELS,
  type FeedbackKind,
  type FeedbackStatus,
} from "@/lib/feedback";

export const Route = createFileRoute("/admin-console/feedback")({
  component: ConsoleFeedbackPage,
});

/**
 * The correction queue.
 *
 * 18 contests and 36 phases are typed by hand from official sites, and until
 * this page existed a reader who spotted a wrong date had nowhere to say so
 * unless they already knew the right answer and emailed the operator privately.
 * The catalog decayed without anyone being able to tell an old date from an
 * abandoned one.
 *
 * The lifecycle rules live in `lib/feedback.ts`; this page only renders them.
 */
function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (message.startsWith("Illegal feedback transition")) return "该状态已终结，不能再改（resolved / rejected 是终态）";
  if (message === "Unknown report") return "这条反馈不存在";
  if (message === "Not a submission") return "这条反馈不是新比赛投稿";
  if (message === "Already resolved") return "这条投稿已经处理过，不能重复转正";
  return message || "Error";
}

const PAYLOAD_LABELS: Record<string, string> = {
  name_zh: "中文名",
  name_en: "English name",
  official_url: "官网",
  category: "分类",
  audience: "受众",
  registration_start: "报名开始",
  registration_end: "报名截止",
  contest_start: "比赛开始",
  contest_end: "比赛结束",
  summary_zh: "简介（中）",
  summary_en: "Summary (EN)",
  source_url: "来源链接",
};

const STATUS_TONE: Record<FeedbackStatus, string> = {
  new: "bg-cyan-500/20 text-cyan-200",
  ack: "bg-white/10 text-slate-300",
  resolved: "bg-emerald-500/20 text-emerald-200",
  rejected: "bg-white/10 text-slate-500",
};

function ConsoleFeedbackPage() {
  const [rows, setRows] = useState<ConsoleFeedback[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<FeedbackStatus | "">("");
  const [kind, setKind] = useState<FeedbackKind | "">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const paging = usePaging(20);

  const reload = (page = paging, nextStatus = status, nextKind = kind) =>
    consoleListFeedback({
      data: {
        limit: page.limit,
        offset: page.offset,
        status: nextStatus || undefined,
        kind: nextKind || undefined,
      },
    })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(errorText(err)));

  useEffect(() => {
    void reload(paging, status, kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging.limit, paging.offset, status, kind]);

  const move = (row: ConsoleFeedback, next: FeedbackStatus) => {
    setBusyId(row.id);
    setError("");
    setNotice("");
    void consoleUpdateFeedback({ data: { id: row.id, status: next, resolution: row.resolution ?? "" } })
      .then(() => reload())
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusyId(null));
  };

  const promote = (row: ConsoleFeedback) => {
    setBusyId(row.id);
    setError("");
    setNotice("");
    void consolePromoteSubmission({ data: { id: row.id } })
      .then((result) => {
        setNotice(`已转正为赛事 ${result.slug}，可在「赛事」页继续编辑。`);
        return reload();
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusyId(null));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">纠错与反馈</h2>
        <p className="mt-1 text-sm text-slate-400">
          读者提交的纠错。标记为「已处理」之前请先对照赛事官网核实——直接点「已处理」而不改数据，
          等于记录了一条「我们认为自己是对的」。
        </p>
      </div>

      {error ? <p role="alert" className="text-sm text-rose-400">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-cyan-300">{notice}</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs text-slate-400">
          状态
          <select
            name="feedbackStatus"
            value={status}
            onChange={(event) => {
              const next = event.target.value as FeedbackStatus | "";
              setStatus(next);
              paging.setOffset(0);
            }}
            className="ml-2 h-10 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm text-slate-100"
          >
            <option value="">全部</option>
            {FEEDBACK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {FEEDBACK_STATUS_LABELS[value].zh}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-400">
          类型
          <select
            name="feedbackKind"
            value={kind}
            onChange={(event) => {
              const next = event.target.value as FeedbackKind | "";
              setKind(next);
              paging.setOffset(0);
            }}
            className="ml-2 h-10 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm text-slate-100"
          >
            <option value="">全部</option>
            {FEEDBACK_KINDS.map((value) => (
              <option key={value} value={value}>
                {FEEDBACK_KIND_LABELS[value].zh}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="h-10 rounded-lg border border-white/15 px-3 text-sm"
          onClick={() => {
            void consoleExportFeedback({
              data: {
                limit: 20_000,
                offset: 0,
                status: status || undefined,
                kind: kind || undefined,
              },
            })
              .then((file) => downloadText(file.filename, file.contentType, file.body))
              .catch((err: unknown) => setError(errorText(err)));
          }}
        >
          导出 CSV
        </button>
      </div>

      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="反馈" />
      <Pager
        total={total}
        limit={paging.limit}
        offset={paging.offset}
        onChange={(next) => {
          paging.setLimit(next.limit);
          paging.setOffset(next.offset);
        }}
      />

      {rows.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-400">
          还没有收到反馈。
        </p>
      ) : null}

      <ul className="space-y-2" data-testid="feedback-list">
        {rows.map((row) => (
          <li
            key={row.id}
            data-testid="feedback-row"
            data-status={row.status}
            className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span className={`rounded px-1.5 py-0.5 ${STATUS_TONE[row.status]}`}>
                {FEEDBACK_STATUS_LABELS[row.status].zh}
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                {FEEDBACK_KIND_LABELS[row.kind].zh}
              </span>
              <span>#{row.id}</span>
              <span>{row.createdAt.slice(0, 19)}</span>
              <span>{row.fromMember ? "登录用户" : "匿名提交"}</span>
              {row.contestSlug ? (
                <a
                  href={`/contest/${row.contestSlug}`}
                  className="text-cyan-300 underline-offset-4 hover:underline"
                >
                  {row.contestName ?? row.contestSlug}
                </a>
              ) : (
                <span>未指定赛事</span>
              )}
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-200">{row.body}</p>
            {row.payload ? (
              <dl className="mt-2 grid gap-1 rounded-lg border border-white/10 bg-black/20 p-3 text-xs sm:grid-cols-2">
                {Object.entries(row.payload).map(([key, value]) => (
                  <div key={key} className="min-w-0">
                    <dt className="text-slate-500">{PAYLOAD_LABELS[key] ?? key}</dt>
                    <dd className="break-words text-slate-200">
                      {typeof value === "string" ? value : JSON.stringify(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {row.contact ? <p className="mt-1 text-xs text-slate-400">联系方式：{row.contact}</p> : null}
            {row.resolution ? (
              <p className="mt-1 text-xs text-slate-400">处理说明：{row.resolution}</p>
            ) : null}
            {row.resolvedAt ? <p className="mt-1 text-xs text-slate-500">结于 {row.resolvedAt.slice(0, 19)}</p> : null}

            <div className="mt-3 flex flex-wrap gap-2">
              {row.kind === "submission" && row.status !== "resolved" && row.status !== "rejected" ? (
                <button
                  type="button"
                  data-testid={`promote-${row.id}`}
                  disabled={busyId === row.id}
                  onClick={() => promote(row)}
                  className="h-9 rounded-lg bg-cyan-500 px-3 text-xs font-medium text-[#0a0e14] disabled:opacity-50"
                >
                  一键转正创建比赛 / Promote to Contest
                </button>
              ) : null}
              {FEEDBACK_STATUSES.filter((next) => next !== row.status).map((next) => (
                <button
                  key={next}
                  type="button"
                  data-testid={`status-${row.id}-${next}`}
                  disabled={busyId === row.id}
                  onClick={() => move(row, next)}
                  className="h-9 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
                >
                  标为{FEEDBACK_STATUS_LABELS[next].zh}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
