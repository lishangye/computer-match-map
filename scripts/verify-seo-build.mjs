#!/usr/bin/env node
/**
 * Verify the approved Search Console verification meta survives production
 * bundling. SSR HTML is generated at request time, so the marker lives in the
 * server bundle as the meta tag's name/content strings (and/or in a prebuilt
 * document). We scan the configured build output directories and require at
 * least one file to contain both the tag name and the exact token.
 *
 * This is a build-artefact guard, not a substitute for the E2E checks that
 * fetch `/` and `/?lang=zh` and assert the rendered <meta> exactly once.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const VERIFY_NAME = "google-site-verification";
const VERIFY_TOKEN = "485HL1yNWUFaMB10KULZ2o8w4y8jVtviQRqeGZ4LeiY";
const OUTPUT_DIRS = [".output", ".vercel", ".nitro", "dist"];
const MAX_FILE_BYTES = 8 * 1024 * 1024;

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, out);
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

const presentDirs = [];
for (const name of OUTPUT_DIRS) {
  const path = join(ROOT, name);
  if (await exists(path)) presentDirs.push(path);
}
if (presentDirs.length === 0) {
  console.error("No build output found. Run `npm run build` before `npm run seo:verify-build`.");
  process.exit(1);
}

const matches = [];
let scanned = 0;
for (const dir of presentDirs) {
  for (const file of await walk(dir)) {
    const info = await stat(file).catch(() => null);
    if (!info || info.size > MAX_FILE_BYTES) continue;
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    scanned += 1;
    if (text.includes(VERIFY_NAME) && text.includes(VERIFY_TOKEN)) {
      matches.push(relative(ROOT, file));
    }
  }
}

if (matches.length === 0) {
  console.error(
    `Search Console verification meta not found in build output (${presentDirs
      .map((dir) => relative(ROOT, dir))
      .join(", ")}; scanned ${scanned} files).`,
  );
  process.exit(1);
}

console.log(
  `Search Console verification meta found in ${matches.length} build artefact(s) (scanned ${scanned} files):`,
);
for (const file of matches.slice(0, 8)) console.log(`  ${file}`);
if (matches.length > 8) console.log(`  … ${matches.length - 8} more`);
