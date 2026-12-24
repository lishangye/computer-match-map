/**
 * Bare-Node integration-test shim for `@/lib/db`.
 *
 * The real module relies on Vite's `import.meta.glob` to inline migrations, so
 * it cannot load under `node --test`. This applies the same migrations from the
 * filesystem to an in-memory PGLite instance and exposes the same tiny `getSql`
 * surface, so store tests exercise real SQL + seed behavior without a server.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OID_INT8 = 20;
const OID_DATE = 1082;
const OID_INTERVAL = 1186;
const identity = (v) => v;

let promise;

async function create() {
  const pg = new PGlite({
    parsers: {
      [OID_INT8]: Number,
      [OID_DATE]: identity,
      [OID_INTERVAL]: identity,
    },
  });
  await pg.waitReady;
  await pg.exec(
    "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const files = readdirSync(resolve(ROOT, "migrations"))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of files) {
    const sql = readFileSync(resolve(ROOT, "migrations", name), "utf8");
    await pg.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query("insert into _migrations (name) values ($1)", [name]);
    });
  }
  const run = async (text, params) => (await pg.query(text, params)).rows;
  const sql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run(text, values);
  };
  sql.query = (text, params = []) => run(text, params);
  return sql;
}

export function getSql() {
  promise ??= create().catch((err) => {
    promise = undefined;
    throw err;
  });
  return promise;
}
