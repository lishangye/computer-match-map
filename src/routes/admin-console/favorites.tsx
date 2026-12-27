import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { consoleListFavorites, type ConsoleFavoriteRow } from "@/lib/admin/console.functions";
import { PageMeta, Pager } from "@/lib/admin/ui";
import { usePaging } from "@/lib/admin/paging-ui";

export const Route = createFileRoute("/admin-console/favorites")({
  component: ConsoleFavorites,
});

/**
 * Favorites, grouped per user.
 *
 * The console previously surfaced favorites only as a per-contest total on the
 * contest list, and the dashboard's "收藏 Favorites" card linked there — so the
 * one piece of user-initiated data the site collects could not be inspected at
 * all. You could see that 3 people favorited `noip` and not who, or when, or
 * what else they favorited.
 */
function ConsoleFavorites() {
  const [rows, setRows] = useState<ConsoleFavoriteRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const paging = usePaging(20);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    setError("");
    void consoleListFavorites({ data: { limit: paging.limit, offset: paging.offset, q: query } })
      .then((result) => {
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "操作失败，请稍后重试"));
  }, [paging.limit, paging.offset, query]);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    paging.reset();
    setQuery(q.trim());
  };

  const bookmarkedTotal = rows.reduce((sum, row) => sum + row.count, 0);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">用户收藏</h2>
        <p className="mt-1 text-sm text-slate-400">
          谁收藏了哪些赛事，按用户聚合。收藏是本站唯一由用户主动产生的数据。
        </p>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <form onSubmit={onSearch} className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="按姓名或邮箱搜索用户…"
          className="h-10 min-w-[16rem] flex-1 rounded-lg border border-white/15 bg-[#0a0e14] px-3 text-sm"
        />
        <button type="submit" className="h-10 rounded-lg border border-white/15 px-3 text-sm">
          搜索
        </button>
        {query ? (
          <button
            type="button"
            className="h-10 rounded-lg border border-white/15 px-3 text-sm"
            onClick={() => {
              setQ("");
              paging.reset();
              setQuery("");
            }}
          >
            清除
          </button>
        ) : null}
      </form>
      <PageMeta shown={rows.length} total={total} offset={paging.offset} label="收藏用户" />
      <p className="text-xs text-slate-500">本页共 {bookmarkedTotal} 条收藏记录。</p>
      <Pager
        total={total}
        limit={paging.limit}
        offset={paging.offset}
        onChange={(next) => {
          paging.setLimit(next.limit);
          paging.setOffset(next.offset);
        }}
      />
      {rows.length === 0 ? <p className="text-sm text-slate-500">还没有用户收藏任何赛事。</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => {
          const open = expanded === row.userId;
          const preview = row.slugs.slice(0, 6);
          return (
            <li key={row.userId} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {row.userName}
                    <span className="ml-2 text-sm text-slate-400">{row.userEmail}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {row.count} 场 · 最近 {row.latestAt.slice(0, 19)}
                  </p>
                  <p className="mt-1 break-all text-xs text-slate-400">
                    {open ? row.slugs.join("、") : preview.join("、")}
                    {!open && row.slugs.length > preview.length
                      ? ` …等 ${row.slugs.length} 场`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="h-10 shrink-0 rounded-lg border border-white/15 px-3 text-sm"
                  onClick={() => setExpanded(open ? null : row.userId)}
                >
                  {open ? "收起" : "展开"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">
        用户的赛事备注（<code className="rounded bg-black/30 px-1">contest_notes</code>
        ）按设计不向管理员开放，那是用户写给自己的私人内容。
      </p>
    </div>
  );
}
