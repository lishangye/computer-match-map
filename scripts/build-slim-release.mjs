#!/usr/bin/env node
// @ts-check
/**
 * Build a reproducible standalone release directory for Contest Atlas.
 *
 *   node scripts/build-slim-release.mjs --out /tmp/contest-atlas-release \
 *     [--archive /tmp/contest-atlas-release.tar.gz] [--run-build]
 *
 * Included in the package:
 *   - the complete Nitro node-server `.output/` (all bundled pg/PGLite assets)
 *   - the `pg` runtime dependency closure resolved dynamically from the
 *     original package-lock.json (14 packages in the current lockfile)
 *   - scripts/{migrate,migration-plan,dispatch-reminders}.mjs and their local
 *     src/ import closure
 *   - top-level migrations/*.sql
 *   - package.json, package-lock.json
 *   - release.json (manifest with hashes, versions, commit, dependency list)
 *
 * No database connection is made here. With --run-build the original
 * `npm run build` runs with DATABASE_URL removed from the child environment, so
 * `db:migrate` skips (the package is migrated explicitly at deploy time).
 */
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MAX_BYTES,
  MANIFEST_NAME,
  PACKAGE_NAME,
  collectRuntimeGitFiles,
  copyTreeStrict,
  gitCommit,
  gitFileMode,
  gitShowBuffer,
  assertNoSensitiveContent,
  resolvePgClosure,
  sha256,
  walkTree,
} from "./slim-release-lib.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = resolve(SCRIPT_DIR, "..");

function usage() {
  return [
    "Usage: node scripts/build-slim-release.mjs --out <dir> [options]",
    "",
    "Options:",
    "  --out <dir>            New release directory (must not already contain files)",
    "  --archive <file>       Also create a deterministic .tar.gz next to the package",
    "  --source-ref <ref>     Git commit/ref for runtime files (default: HEAD)",
    "  --repo <dir>           Git repository (default: this repository)",
    "  --build-dir <dir>      Directory containing .output (default: repository root)",
    "  --node-modules <dir>   Installed node_modules matching package-lock (default: repo/node_modules)",
    "  --run-build            Run the original build in --build-dir with DATABASE_URL removed",
    "  --max-bytes <n>        Uncompressed size limit (default: 41943040 = 40 MiB)",
    "  --allow-dirty          Allow a dirty tracked tree when building HEAD",
    "  -h, --help             Show this help",
  ].join("\n");
}

function fail(message) {
  console.error(`[build-slim] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = {
    out: null,
    archive: null,
    sourceRef: "HEAD",
    repo: DEFAULT_REPO,
    buildDir: null,
    nodeModules: null,
    runBuild: false,
    maxBytes: DEFAULT_MAX_BYTES,
    allowDirty: false,
  };
  const value = (i, name) => {
    const v = argv[i + 1];
    if (v === undefined || v === "" || v.startsWith("-")) throw new Error(`${name} requires a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(usage());
      process.exit(0);
    } else if (arg === "--out") opts.out = value(i++, arg);
    else if (arg === "--archive") opts.archive = value(i++, arg);
    else if (arg === "--source-ref") opts.sourceRef = value(i++, arg);
    else if (arg === "--repo") opts.repo = resolve(value(i++, arg));
    else if (arg === "--build-dir") opts.buildDir = resolve(value(i++, arg));
    else if (arg === "--node-modules") opts.nodeModules = resolve(value(i++, arg));
    else if (arg === "--run-build") opts.runBuild = true;
    else if (arg === "--max-bytes") {
      const raw = value(i++, arg);
      if (!/^[0-9]+$/.test(raw) || Number(raw) <= 0) throw new Error("--max-bytes must be a positive integer");
      opts.maxBytes = Number(raw);
    } else if (arg === "--allow-dirty") opts.allowDirty = true;
    else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    else throw new Error(`Unexpected positional argument: ${arg}`);
  }
  if (!opts.out) throw new Error("--out is required");
  opts.out = resolve(opts.out);
  opts.buildDir = opts.buildDir ?? opts.repo;
  opts.nodeModules = opts.nodeModules ?? join(opts.repo, "node_modules");
  if (opts.archive) opts.archive = resolve(opts.archive);
  return opts;
}

function runOriginalBuild(buildDir) {
  const env = { ...process.env };
  // Never let a build step connect to a real database: db:migrate skips when
  // DATABASE_URL is unset/empty (the PGLite fallback migrates at runtime).
  delete env.DATABASE_URL;
  env.NITRO_PRESET = "node-server";
  env.VITE_AUTH_ENABLED = env.VITE_AUTH_ENABLED || "true";
  const result = spawnSync("npm", ["run", "build"], {
    cwd: buildDir,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error(`original build failed with exit ${result.status}`);
}

function copyArchive(outDir, archivePath, epoch) {
  return new Promise((resolvePromise, reject) => {
    const parent = dirname(outDir);
    const base = outDir.slice(parent.length + 1);
    const tmp = `${archivePath}.tmp-${process.pid}`;
    const tar = spawn(
      "tar",
      [
        "--sort=name",
        `--mtime=@${epoch}`,
        "--owner=0",
        "--group=0",
        "--numeric-owner",
        "--format=gnu",
        "-cf",
        "-",
        "-C",
        parent,
        base,
      ],
      { env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, stdio: ["ignore", "pipe", "pipe"] },
    );
    const gzip = spawn("gzip", ["-n", "-9"], { stdio: ["pipe", "pipe", "pipe"] });
    const chunks = [];
    let stderr = "";
    tar.stderr.on("data", (chunk) => (stderr += chunk));
    gzip.stderr.on("data", (chunk) => (stderr += chunk));
    tar.on("error", reject);
    gzip.on("error", reject);
    tar.stdout.pipe(gzip.stdin);
    gzip.stdout.on("data", (chunk) => chunks.push(chunk));
    let exits = 0;
    const done = () => {
      exits += 1;
      if (exits < 2) return;
      if (tar.exitCode !== 0 || gzip.exitCode !== 0) {
        reject(new Error(`deterministic archive failed: ${stderr.trim()}`));
        return;
      }
      writeFileSync(tmp, Buffer.concat(chunks), { mode: 0o644 });
      renameSync(tmp, archivePath);
      const digest = sha256(readFileSync(archivePath));
      writeFileSync(`${archivePath}.sha256`, `${digest}  ${archivePath.split("/").pop()}\n`, { mode: 0o644 });
      resolvePromise(digest);
    };
    tar.on("close", done);
    gzip.on("close", done);
  });
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[build-slim] ${err.message}`);
    console.error(usage());
    process.exit(2);
  }

  if (process.env.DATABASE_URL?.trim() && !opts.runBuild) {
    fail(
      "DATABASE_URL is set; refusing to assume the build was database-free. " +
        "Run with `env -u DATABASE_URL` (or use --run-build, which removes it for the build).",
    );
  }

  const out = opts.out;
  if (existsSync(out)) {
    const existing = lstatSync(out);
    if (!existing.isDirectory() || readdirSync(out).length > 0) {
      fail(`--out must not already exist or must be empty: ${out}`);
    }
  }
  if (opts.archive && (existsSync(opts.archive) || existsSync(`${opts.archive}.sha256`))) {
    fail(`archive or checksum already exists (refusing to overwrite): ${opts.archive}`);
  }
  if (opts.archive && (opts.archive === out || opts.archive.startsWith(`${out}/`))) {
    fail("--archive must be outside the release directory");
  }

  const commit = gitCommit(opts.repo, opts.sourceRef);
  const head = gitCommit(opts.repo, "HEAD");
  if (commit === head && !opts.allowDirty) {
    const dirty = spawnSync("git", ["-C", opts.repo, "status", "--porcelain", "--untracked-files=no"], {
      encoding: "utf8",
    });
    if (dirty.status !== 0) fail("git status failed");
    if (dirty.stdout.trim()) {
      fail("tracked files are dirty; commit first so .output and manifest match the recorded source ref");
    }
  }

  if (opts.runBuild) runOriginalBuild(opts.buildDir);

  const outputDir = join(opts.buildDir, ".output");
  const serverEntry = join(outputDir, "server", "index.mjs");
  const nitroPath = join(outputDir, "nitro.json");
  if (!existsSync(serverEntry)) fail(`missing ${serverEntry}; run the node-server build first`);
  if (!existsSync(nitroPath)) fail(`missing ${nitroPath}; run the node-server build first`);
  let nitro;
  try {
    nitro = JSON.parse(readFileSync(nitroPath, "utf8"));
  } catch (err) {
    fail(`cannot parse .output/nitro.json: ${err.message}`);
  }
  if (nitro.preset !== "node-server") {
    fail(`expected NITRO_PRESET=node-server output, found preset=${JSON.stringify(nitro.preset)}`);
  }

  const pkgBuffer = gitShowBuffer(opts.repo, commit, "package.json");
  const lockBuffer = gitShowBuffer(opts.repo, commit, "package-lock.json");
  if (!pkgBuffer || !lockBuffer) fail(`package.json/package-lock.json missing at ${commit}`);
  const pkg = JSON.parse(pkgBuffer.toString("utf8"));
  const lock = JSON.parse(lockBuffer.toString("utf8"));
  if (pkg.name !== PACKAGE_NAME) fail(`unexpected package name: ${JSON.stringify(pkg.name)}`);

  const closure = resolvePgClosure(lock);
  const installedPath = (pkgPath) => join(opts.nodeModules, pkgPath.replace(/^node_modules\//, ""));
  for (const dep of closure) {
    const sourceDir = installedPath(dep.path);
    const depPkgPath = join(sourceDir, "package.json");
    if (!existsSync(depPkgPath)) {
      fail(`installed dependency missing: ${dep.path} (run npm ci first)`);
    }
    let installed;
    try {
      installed = JSON.parse(readFileSync(depPkgPath, "utf8"));
    } catch {
      fail(`cannot parse ${depPkgPath}`);
    }
    if (installed.version !== dep.version) {
      fail(
        `${dep.path} version mismatch: installed ${installed.version}, lockfile ${dep.version}; run npm ci`,
      );
    }
  }

  const epochResult = spawnSync("git", ["-C", opts.repo, "show", "-s", "--format=%ct", commit], {
    encoding: "utf8",
  });
  const sourceDateEpoch = Number(epochResult.stdout.trim());
  if (!Number.isFinite(sourceDateEpoch) || sourceDateEpoch <= 0) fail("cannot read commit timestamp");

  const parent = dirname(out);
  mkdirSync(parent, { recursive: true });
  const staging = `${out}.tmp-${process.pid}`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { mode: 0o755 });
  chmodSync(staging, 0o755);

  try {
    // Keep every bundled file under .output, including pg and PGLite WASM/data.
    copyTreeStrict(outputDir, join(staging, ".output"));

    // Normalize Nitro's wall-clock build date to the commit timestamp so two
    // builds of the same commit produce the same package contents.
    const stagedNitroPath = join(staging, ".output", "nitro.json");
    const stagedNitro = JSON.parse(readFileSync(stagedNitroPath, "utf8"));
    if (typeof stagedNitro.date === "string") {
      stagedNitro.date = new Date(sourceDateEpoch * 1000).toISOString();
      writeFileSync(stagedNitroPath, `${JSON.stringify(stagedNitro, null, 2)}\n`, { mode: 0o644 });
      chmodSync(stagedNitroPath, 0o644);
    }

    // pg runtime closure only; no upper-level node_modules.
    for (const dep of closure) {
      copyTreeStrict(installedPath(dep.path), join(staging, dep.path));
    }

    // Runtime scripts, their local source closure, migrations, package metadata.
    const gitFiles = collectRuntimeGitFiles(opts.repo, commit);
    for (const relPath of gitFiles) {
      const data = gitShowBuffer(opts.repo, commit, relPath);
      if (!data) fail(`missing runtime file at ${commit}: ${relPath}`);
      assertNoSensitiveContent(relPath, data);
      const dest = join(staging, relPath);
      mkdirSync(dirname(dest), { recursive: true, mode: 0o755 });
      writeFileSync(dest, data, { mode: gitFileMode(opts.repo, commit, relPath) });
      chmodSync(dest, gitFileMode(opts.repo, commit, relPath));
    }

    // Reject sensitive names/content across the complete staged tree.
    const stagedFiles = walkTree(staging);
    for (const item of stagedFiles) {
      if (item.kind !== "file") fail(`non-regular file in package: ${item.path}`);
      assertNoSensitiveContent(item.path, readFileSync(item.absolute));
    }

    const manifest = {
      schemaVersion: 1,
      name: pkg.name,
      packageVersion: pkg.version ?? null,
      commit,
      shortCommit: commit.slice(0, 7),
      sourceDateEpoch,
      engines: pkg.engines ?? {},
      nitro: {
        preset: nitro.preset,
        version: nitro.framework?.version ?? nitro.versions?.nitro ?? null,
      },
      build: {
        databaseAccess: "none",
        outputNormalization: ["nitro.json.date=commit-time"],
      },
      dependencies: closure.map(({ path, name, version, resolved, integrity, optional }) => ({
        path,
        name,
        version,
        resolved,
        integrity,
        optional,
      })),
      files: stagedFiles
        .map((item) => ({
          path: item.path,
          size: item.size,
          sha256: sha256(readFileSync(item.absolute)),
        }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    };
    const manifestData = `${JSON.stringify(manifest, null, 2)}\n`;
    assertNoSensitiveContent(MANIFEST_NAME, manifestData);
    writeFileSync(join(staging, MANIFEST_NAME), manifestData, { mode: 0o644 });
    chmodSync(join(staging, MANIFEST_NAME), 0o644);

    const finalBytes = walkTree(staging).reduce((sum, item) => sum + item.size, 0);
    if (finalBytes > opts.maxBytes) {
      fail(
        `uncompressed package is ${finalBytes} bytes, above limit ${opts.maxBytes} bytes; ` +
          `refusing to publish an oversized release`,
      );
    }

    if (existsSync(out)) rmSync(out, { recursive: true, force: true });
    renameSync(staging, out);

    console.log(
      `[build-slim] built ${out} (${manifest.files.length} files, ${finalBytes} bytes, ` +
        `${closure.length} pg packages, commit ${manifest.shortCommit})`,
    );

    if (opts.archive) {
      const digest = await copyArchive(out, opts.archive, sourceDateEpoch);
      console.log(`[build-slim] archive ${opts.archive} sha256=${digest}`);
    }
  } catch (err) {
    rmSync(staging, { recursive: true, force: true });
    throw err;
  }
}

main().catch((err) => {
  fail(err?.message || String(err));
});
