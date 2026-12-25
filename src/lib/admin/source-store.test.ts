import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, it } from "node:test";

/**
 * Integration coverage for editing source-registry rows.
 *
 * Runs against the in-memory PGLite seed with the same filesystem migration
 * shim as `contests-store.public.test.ts`, so the real SQL update path is
 * exercised. The regression this guards: editing an existing source's URL used
 * to insert a second row and leave the old href behind.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/db") {
      return { url: new URL(`file://${resolve(ROOT, "tests/helpers/db-shim.mjs")}`).href, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const base = resolve(ROOT, "src", specifier.slice(2));
      for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
        if (existsSync(candidate)) {
          return { url: new URL(`file://${candidate}`).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Store = typeof import("./source-store.server.ts");
type Sources = typeof import("../sources.ts");
let sql: Sql;
let store: Store;
let sources: Sources;

type SourceRow = {
  id: number;
  contest_slug: string;
  kind: string;
  label_zh: string;
  label_en: string;
  href: string;
  broken: boolean;
  note_zh: string;
  note_en: string;
  sort_order: number;
  checked_at: string | null;
};

async function rowById(id: number): Promise<SourceRow> {
  const rows = await sql<SourceRow>`
    select id, contest_slug, kind, label_zh, label_en, href, broken, note_zh, note_en,
           sort_order, checked_at::text as checked_at
    from contest_sources where id = ${id}
  `;
  return rows[0]!;
}

async function rowsFor(slug: string): Promise<SourceRow[]> {
  return sql<SourceRow>`
    select id, contest_slug, kind, label_zh, label_en, href, broken, note_zh, note_en,
           sort_order, checked_at::text as checked_at
    from contest_sources where contest_slug = ${slug} order by sort_order, id
  `;
}

before(async () => {
  store = await import("./source-store.server.ts");
  sources = await import("../sources.ts");
  const { getSql } = await import("@/lib/db");
  sql = await getSql();
  const contests = await import("../contests-store.server.ts");
  await contests.ensureSeeded();
});

describe("saveSourceRow", () => {
  it("updates an existing row by id without creating a duplicate", async () => {
    const [row] = await rowsFor("noip");
    assert.ok(row, "seed should have a source for noip");
    const before = (await rowsFor("noip")).length;

    const saved = await store.saveSourceRow({
      id: row.id,
      contestSlug: "noip",
      kind: "official",
      labelZh: "官方入口",
      labelEn: "Official entry",
      href: row.href,
      broken: false,
      checked: false,
      noteZh: "",
      noteEn: "",
      sortOrder: row.sort_order,
    });

    assert.equal(saved.id, row.id);
    const after = await rowsFor("noip");
    assert.equal(after.length, before);
    const updated = await rowById(row.id);
    assert.equal(updated.label_zh, "官方入口");
    assert.equal(updated.label_en, "Official entry");
  });

  it("changing an existing row's href keeps its id and removes the old href", async () => {
    const [row] = await rowsFor("noip");
    const before = (await rowsFor("noip")).length;
    const newHref = "https://noi.cn/source-edit-href-change";

    const saved = await store.saveSourceRow({
      id: row.id,
      contestSlug: "noip",
      kind: "official",
      labelZh: "官方入口",
      labelEn: "Official entry",
      href: newHref,
      broken: false,
      checked: false,
      noteZh: "",
      noteEn: "",
      sortOrder: row.sort_order,
    });

    assert.equal(saved.id, row.id);
    const after = await rowsFor("noip");
    assert.equal(after.length, before, "edit must not insert a second row");
    assert.equal(after.some((item) => item.href === row.href), false, "old href must be gone");
    assert.equal((await rowById(row.id)).href, newHref);
  });

  it("refuses to edit one row onto another row's href", async () => {
    const extra = await store.saveSourceRow({
      contestSlug: "noip",
      kind: "schedule",
      labelZh: "另一条",
      labelEn: "Another",
      href: "https://noi.cn/source-edit-conflict-other",
      broken: false,
      checked: false,
      noteZh: "",
      noteEn: "",
      sortOrder: 98,
    });
    const rows = await rowsFor("noip");
    const first = rows.find((item) => item.id !== extra.id)!;
    const second = await rowById(extra.id);
    const before = rows.length;

    await assert.rejects(
      () =>
        store.saveSourceRow({
          id: first.id,
          contestSlug: "noip",
          kind: "official",
          labelZh: "冲突",
          labelEn: "Conflict",
          href: second.href,
          broken: false,
          checked: false,
          noteZh: "",
          noteEn: "",
          sortOrder: 0,
        }),
      (err: unknown) => err instanceof sources.SourceInputError && err.field === "href",
    );
    assert.equal((await rowsFor("noip")).length, before);
    assert.equal((await rowById(first.id)).href, first.href);
  });

  it("a deliberate check stamps checked_at and a later label save preserves it", async () => {
    const href = "https://noi.cn/source-edit-checked-stamp";
    const created = await store.saveSourceRow({
      contestSlug: "noip",
      kind: "official",
      labelZh: "新链接",
      labelEn: "New link",
      href,
      broken: false,
      checked: true,
      noteZh: "",
      noteEn: "",
      sortOrder: 99,
    });
    const checked = await rowById(created.id);
    assert.ok(checked.checked_at, "checking should stamp checked_at");

    await store.saveSourceRow({
      id: created.id,
      contestSlug: "noip",
      kind: "official",
      labelZh: "改标签",
      labelEn: "Renamed",
      href,
      broken: true,
      checked: false,
      noteZh: "",
      noteEn: "",
      sortOrder: 99,
    });
    const after = await rowById(created.id);
    assert.equal(after.label_zh, "改标签");
    assert.equal(after.broken, true);
    assert.equal(after.checked_at, checked.checked_at, "saving a label must not re-date or clear the check");
  });

  it("rejects an edit whose id no longer exists", async () => {
    await assert.rejects(
      () =>
        store.saveSourceRow({
          id: 9_999_999,
          contestSlug: "noip",
          kind: "official",
          labelZh: "",
          labelEn: "",
          href: "https://noi.cn/source-edit-missing",
          broken: false,
          checked: false,
          noteZh: "",
          noteEn: "",
          sortOrder: 0,
        }),
      (err: unknown) => err instanceof sources.SourceInputError && err.field === "id",
    );
  });
});
