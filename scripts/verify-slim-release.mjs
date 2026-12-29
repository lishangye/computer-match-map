#!/usr/bin/env node
// @ts-check
/**
 * Verify a slim release directory or .tar.gz archive:
 *   - manifest schema, file list, sizes and SHA-256 hashes (no extra/missing files)
 *   - uncompressed size limit (default < 40 MiB)
 *   - pg dependency closure matches original package-lock.json and installed
 *     node_modules package versions
 *   - no symlinks, no sensitive files/content, no upper-level node_modules
 *   - runtime package files match the recorded git source commit (when git has
 *     that commit; skip with --source-ref skip on hosts without git)
 *
 *   node scripts/verify-slim-release.mjs <package-dir-or.tar.gz>
 *     [--max-bytes 41943040] [--source-ref auto|skip|<git-ref>] [--repo <dir>]
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MAX_BYTES,
  MANIFEST_NAME,
  assertNoSensitiveContent,
  collectRuntimeGitFiles,
  gitCommit,
  gitShowBuffer,
  resolvePgClosure,
  sha256,
  walkTree,
} from "./slim-release-lib.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = resolve(SCRIPT_DIR, "..");
const SOURCE_PREFIXES = ["scripts/", "src/", "migrations/"];

function usage() {
  return [
    "Usage: node scripts/verify-slim-release.mjs <package-dir-or.tar.gz> [options]",
    "",
    "Options:",
    "  --max-bytes <n>       Uncompressed size limit (default: 41943040 = 40 MiB)",
    "  --source-ref <ref>    Compare runtime files to git ref; 'auto' uses manifest commit,",
    "                        'skip' disables the source check (default: auto)",
    "  --repo <dir>          Git repository to read source objects from (default: this repository)",
    "  -h, --help            Show this help",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = {
    packagePath: null,
    maxBytes: DEFAULT_MAX_BYTES,
    sourceRef: "auto",
    repo: DEFAULT_REPO,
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
    } else if (arg === "--max-bytes") {
      const raw = value(i++, arg);
      if (!/^[0-9]+$/.test(raw) || Number(raw) <= 0) throw new Error("--max-bytes must be a positive integer");
      opts.maxBytes = Number(raw);
    } else if (arg === "--source-ref") opts.sourceRef = value(i++, arg);
    else if (arg === "--repo") opts.repo = resolve(value(i++, arg));
    else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    else if (opts.packagePath) throw new Error(`Unexpected positional argument: ${arg}`);
    else opts.packagePath = resolve(arg);
  }
  if (!opts.packagePath) throw new Error("package directory or .tar.gz path is required");
  return opts;
}

function fail(message) {
  throw new Error(message);
}

function extractArchive(archivePath) {
  const listing = spawnSync("tar", ["-tzf", archivePath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (listing.status !== 0) fail(`cannot read archive: ${listing.stderr.trim()}`);
  const entries = listing.stdout.split("\n").filter(Boolean);
  if (entries.length === 0) fail("archive is empty");
  for (const entry of entries) {
    if (entry.startsWith("/") || entry.includes("\\") || entry.split("/").includes("..")) {
      fail(`unsafe path in archive: ${entry}`);
    }
  }
  const verbose = spawnSync("tar", ["-tvzf", archivePath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (verbose.status !== 0) fail(`cannot inspect archive types: ${verbose.stderr.trim()}`);
  for (const line of verbose.stdout.split("\n").filter(Boolean)) {
    const type = line[0];
    if (type !== "-" && type !== "d") {
      fail(`archive contains a non-regular/non-directory entry (${type}): ${line}`);
    }
  }
  const top = [...new Set(entries.map((e) => e.split("/")[0]))];
  if (top.length !== 1) {
    fail(`archive must contain exactly one top-level release directory (found ${top.length})`);
  }
  const temp = mkdtempSync(join(tmpdir(), "atlas-release-verify-"));
  try {
    const unpacked = spawnSync(
      "tar",
      ["-xzf", archivePath, "-C", temp, "--no-same-owner", "--no-same-permissions"],
      { encoding: "utf8" },
    );
    if (unpacked.status !== 0) fail(`archive extraction failed: ${unpacked.stderr.trim()}`);
    const root = join(temp, top[0]);
    if (!existsSync(root) || !lstatSync(root).isDirectory()) {
      fail("archive must contain exactly one top-level release directory");
    }
    return { root, temp };
  } catch (err) {
    rmSync(temp, { recursive: true, force: true });
    throw err;
  }
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    fail(`cannot parse ${label}: ${err.message}`);
  }
}

function verifyPackage(root, opts) {
  const rootReal = realpathSync(root);
  const rootStat = lstatSync(root);
  if (!rootStat.isDirectory()) fail("release package must be a directory");

  const manifestPath = join(root, MANIFEST_NAME);
  if (!existsSync(manifestPath) || lstatSync(manifestPath).isSymbolicLink()) {
    fail(`missing manifest ${MANIFEST_NAME}`);
  }
  const manifest = readJson(manifestPath, MANIFEST_NAME);
  if (manifest?.schemaVersion !== 1) fail(`unsupported manifest schemaVersion: ${JSON.stringify(manifest?.schemaVersion)}`);
  if (manifest.name !== "contest-atlas") fail(`unexpected manifest name: ${JSON.stringify(manifest.name)}`);
  if (typeof manifest.commit !== "string" || !/^[0-9a-f]{40}$/.test(manifest.commit)) {
    fail("manifest commit must be a 40-character lowercase git SHA");
  }
  if (typeof manifest.sourceDateEpoch !== "number" || manifest.sourceDateEpoch <= 0) {
    fail("manifest sourceDateEpoch is missing/invalid");
  }
  if (!manifest.nitro || manifest.nitro.preset !== "node-server") {
    fail(`manifest nitro preset must be node-server, got ${JSON.stringify(manifest.nitro?.preset)}`);
  }
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.dependencies)) {
    fail("manifest files/dependencies must be arrays");
  }

  const tree = walkTree(root);
  let totalBytes = 0;
  const actual = new Map();
  for (const item of tree) {
    if (item.kind === "symlink") fail(`symlink is not allowed in release: ${item.path}`);
    if (item.kind !== "file") fail(`special file is not allowed in release: ${item.path}`);
    const data = readFileSync(item.absolute);
    assertNoSensitiveContent(item.path, data);
    if (item.path === MANIFEST_NAME) continue;
    if (actual.has(item.path)) fail(`duplicate file path: ${item.path}`);
    actual.set(item.path, { size: item.size, sha256: sha256(data) });
    totalBytes += item.size;
  }
  if (existsSync(manifestPath)) totalBytes += lstatSync(manifestPath).size;

  const declared = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== "string" || typeof entry.sha256 !== "string" || typeof entry.size !== "number") {
      fail("manifest contains an invalid files entry");
    }
    if (entry.path === MANIFEST_NAME || entry.path.startsWith("/") || entry.path.split("/").includes("..")) {
      fail(`invalid manifest file path: ${entry.path}`);
    }
    if (declared.has(entry.path)) fail(`duplicate manifest file entry: ${entry.path}`);
    declared.set(entry.path, entry);
  }
  for (const [path, meta] of actual) {
    const expected = declared.get(path);
    if (!expected) fail(`unlisted file in package: ${path}`);
    if (expected.size !== meta.size) fail(`size mismatch for ${path}`);
    if (expected.sha256 !== meta.sha256) fail(`sha256 mismatch for ${path}`);
  }
  for (const path of declared.keys()) {
    if (!actual.has(path)) fail(`file listed in manifest is missing: ${path}`);
  }
  if (totalBytes > opts.maxBytes) {
    fail(`uncompressed package is ${totalBytes} bytes, above limit ${opts.maxBytes} bytes`);
  }

  // Required runtime entry points + metadata.
  for (const required of [
    ".output/server/index.mjs",
    ".output/nitro.json",
    "scripts/migrate.mjs",
    "scripts/migration-plan.mjs",
    "scripts/dispatch-reminders.mjs",
    "package.json",
    "package-lock.json",
  ]) {
    if (!actual.has(required)) fail(`required runtime file missing: ${required}`);
  }
  if (!actual.has("node_modules/pg/package.json")) fail("release has no local node_modules/pg (upper-level node_modules dependency)");

  const pkg = readJson(join(root, "package.json"), "package.json");
  const lock = readJson(join(root, "package-lock.json"), "package-lock.json");
  if (pkg.name !== manifest.name) fail(`package.json name ${pkg.name} != manifest ${manifest.name}`);
  if ((pkg.version ?? null) !== manifest.packageVersion) fail("package version does not match manifest");

  const nitro = readJson(join(root, ".output", "nitro.json"), ".output/nitro.json");
  if (nitro.preset !== manifest.nitro.preset) fail("nitro.json preset does not match manifest");
  const nitroVersion = nitro.framework?.version ?? nitro.versions?.nitro ?? null;
  if (nitroVersion !== manifest.nitro.version) fail("nitro.json version does not match manifest");

  // Dynamic pg closure from the original lock must equal the manifest and the
  // packaged node_modules package versions.
  const expectedClosure = resolvePgClosure(lock);
  const normalizeDeps = (list) =>
    list
      .map((dep) => ({
        path: dep.path,
        name: dep.name,
        version: dep.version,
        resolved: dep.resolved ?? "",
        integrity: dep.integrity ?? "",
        optional: Boolean(dep.optional),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  const manifestDeps = normalizeDeps(manifest.dependencies);
  const lockDeps = normalizeDeps(expectedClosure);
  if (JSON.stringify(manifestDeps) !== JSON.stringify(lockDeps)) {
    fail("manifest dependency closure/versions do not match package-lock.json");
  }
  for (const dep of manifestDeps) {
    const depPkg = readJson(join(root, dep.path, "package.json"), `${dep.path}/package.json`);
    if (depPkg.name !== dep.name) fail(`${dep.path} package.json name mismatch`);
    if (depPkg.version !== dep.version) fail(`${dep.path} version ${depPkg.version} != locked ${dep.version}`);
  }
  for (const path of actual.keys()) {
    if (path !== "node_modules" && !path.startsWith("node_modules/")) continue;
    const owner = manifestDeps.find((dep) => path === dep.path || path.startsWith(`${dep.path}/`));
    if (!owner) fail(`unexpected file under node_modules: ${path}`);
  }

  // Runtime resolution must stay inside the package even when a parent
  // node_modules exists on the host.
  const resolveResult = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import { createRequire } from 'node:module'; console.log(createRequire(process.cwd() + '/package.json').resolve('pg'));",
    ],
    { cwd: root, encoding: "utf8", env: { ...process.env, NODE_PATH: "" } },
  );
  if (resolveResult.status !== 0) fail(`cannot resolve packaged pg: ${resolveResult.stderr.trim()}`);
  const resolvedPg = resolveResult.stdout.trim();
  const pgReal = realpathSync(resolvedPg);
  if (!pgReal.startsWith(`${rootReal}${sep}node_modules${sep}pg${sep}`)) {
    fail(`pg resolved outside package node_modules: ${resolvedPg}`);
  }

  let sourceStatus = "skipped";
  if (opts.sourceRef !== "skip") {
    let ref = opts.sourceRef;
    if (ref === "auto") ref = manifest.commit;
    let commit = null;
    try {
      commit = gitCommit(opts.repo, ref);
    } catch {
      if (opts.sourceRef === "auto") {
        sourceStatus = "skipped (git commit not available on this host)";
      } else {
        fail(`cannot resolve --source-ref ${ref} in ${opts.repo}`);
      }
    }
    if (commit) {
      if (commit !== manifest.commit) {
        fail(`source ref ${ref} resolves to ${commit}, but manifest records ${manifest.commit}`);
      }
      const expectedGitFiles = collectRuntimeGitFiles(opts.repo, commit);
      const expectedSet = new Set(expectedGitFiles);
      const packagedGitFiles = [...actual.keys()].filter(
        (path) =>
          SOURCE_PREFIXES.some((prefix) => path.startsWith(prefix)) ||
          path === "package.json" ||
          path === "package-lock.json",
      );
      for (const path of packagedGitFiles) {
        if (!expectedSet.has(path)) fail(`packaged source file is not part of runtime closure at ${commit}: ${path}`);
      }
      for (const path of expectedGitFiles) {
        if (!actual.has(path)) fail(`runtime source file missing from package: ${path}`);
        const source = gitShowBuffer(opts.repo, commit, path);
        if (!source) fail(`git source missing at ${commit}: ${path}`);
        const packaged = readFileSync(join(root, path));
        if (sha256(source) !== sha256(packaged)) {
          fail(`packaged file differs from source ${commit}:${path}`);
        }
      }
      sourceStatus = `verified against ${commit}`;
    }
  }

  return {
    files: actual.size + 1,
    bytes: totalBytes,
    deps: manifestDeps.length,
    commit: manifest.commit,
    sourceStatus,
  };
}

try {
  const opts = parseArgs(process.argv.slice(2));
  if (!existsSync(opts.packagePath)) throw new Error(`package not found: ${opts.packagePath}`);
  let extracted = null;
  try {
    let root = opts.packagePath;
    if (lstatSync(root).isFile()) {
      extracted = extractArchive(root);
      root = extracted.root;
    }
    const result = verifyPackage(root, opts);
    console.log(
      `[verify-slim] OK: ${result.files} files, ${result.bytes} bytes (${(result.bytes / 1024 / 1024).toFixed(2)} MiB), ` +
        `${result.deps} pg packages, commit ${result.commit.slice(0, 7)}, source ${result.sourceStatus}`,
    );
  } finally {
    if (extracted) rmSync(extracted.temp, { recursive: true, force: true });
  }
} catch (err) {
  console.error(`[verify-slim] FAILED: ${err?.message || err}`);
  process.exit(1);
}
