#!/usr/bin/env node
/**
 * Nitro bundles `@electric-sql/pglite` into `_libs/electric-sql__pglite.mjs`,
 * which resolves its runtime assets with `new URL("./pglite.data", import.meta.url)`
 * (and likewise `pglite.wasm` / `initdb.wasm`). Those files live in the package
 * directory, not next to the bundled chunk, so a node-server build without a
 * `DATABASE_URL` crashed on first DB access with ENOENT.
 *
 * Copy the three assets next to any bundled PGLite chunk after `vite build`.
 * No-op when Nitro externalizes PGLite or when there is no build output.
 */
import { copyFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIR = join(ROOT, "node_modules", "@electric-sql", "pglite", "dist");
const ASSETS = ["pglite.data", "pglite.wasm", "initdb.wasm"];

function candidateChunks() {
  const candidates = [
    join(ROOT, ".output", "server", "_libs", "electric-sql__pglite.mjs"),
    join(ROOT, ".vercel", "output", "functions", "__server.func", "_libs", "electric-sql__pglite.mjs"),
  ];
  return candidates.filter((file) => existsSync(file));
}

async function main() {
  const chunks = candidateChunks();
  if (chunks.length === 0) {
    console.log("[pglite-assets] no bundled PGLite chunk found — skipping");
    return;
  }
  const missing = [];
  for (const name of ASSETS) {
    if (!existsSync(join(SOURCE_DIR, name))) missing.push(name);
  }
  if (missing.length > 0) {
    throw new Error(`PGLite assets missing from ${SOURCE_DIR}: ${missing.join(", ")}`);
  }
  for (const chunk of chunks) {
    const targetDir = dirname(chunk);
    for (const name of ASSETS) {
      const target = join(targetDir, name);
      const source = join(SOURCE_DIR, name);
      const same =
        existsSync(target) &&
        (await stat(target)).size === (await stat(source)).size;
      if (!same) await copyFile(source, target);
    }
    console.log(`[pglite-assets] copied ${ASSETS.length} assets beside ${chunk}`);
  }
}

main().catch((err) => {
  console.error("[pglite-assets] failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
