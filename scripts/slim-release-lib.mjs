// @ts-check
/**
 * Shared helpers for the standalone slim release builder / verifier and its
 * tests. No database or network access happens here: the release tooling is
 * pure filesystem + git metadata work.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";

export const MANIFEST_NAME = "release.json";
export const DEFAULT_MAX_BYTES = 40 * 1024 * 1024;
export const PACKAGE_NAME = "contest-atlas";
export const RUNTIME_SCRIPTS = ["scripts/migrate.mjs", "scripts/dispatch-reminders.mjs"];

/** @param {string | Buffer} data */
export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/** @param {string} file */
export function sha256File(file) {
  return sha256(readFileSync(file));
}

/** @param {number} mode */
export function normalizedFileMode(mode) {
  return mode & 0o111 ? 0o755 : 0o644;
}

/** @param {string} pkgPath */
export function packageNameFromPath(pkgPath) {
  const idx = pkgPath.lastIndexOf("node_modules/");
  return idx >= 0 ? pkgPath.slice(idx + "node_modules/".length) : pkgPath;
}

/**
 * Resolve a dependency from a package path using Node's nearest-parent rule
 * against the lockfile's `packages` map.
 * @param {Record<string, any>} packages
 * @param {string} from
 * @param {string} name
 */
function resolveLockDependency(packages, from, name) {
  let base = from;
  for (;;) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (Object.prototype.hasOwnProperty.call(packages, candidate)) return candidate;
    if (!base) return null;
    const marker = base.lastIndexOf("/node_modules/");
    if (marker >= 0) base = base.slice(0, marker);
    else base = "";
  }
}

/**
 * Compute the runtime dependency closure for `pg` directly from a lockfile v3
 * `package-lock.json`. Returns entries in deterministic package-path order.
 * @param {any} lock
 * @param {string} [rootPackageName]
 */
export function resolvePgClosure(lock, rootPackageName = "pg") {
  const packages = lock?.packages;
  if (!packages || typeof packages !== "object") {
    throw new Error("package-lock.json has no 'packages' map (lockfileVersion 3 required)");
  }
  const root = packages[""] ?? {};
  const declared = {
    ...(root.dependencies ?? {}),
    ...(root.optionalDependencies ?? {}),
  };
  if (!Object.prototype.hasOwnProperty.call(declared, rootPackageName)) {
    throw new Error(`package-lock.json root package does not declare ${rootPackageName}`);
  }
  const start = resolveLockDependency(packages, "", rootPackageName);
  if (!start) throw new Error(`package-lock.json has no entry for ${rootPackageName}`);

  /** @type {Set<string>} */
  const seen = new Set();
  const stack = [start];
  while (stack.length > 0) {
    const pkgPath = stack.pop();
    if (!pkgPath || seen.has(pkgPath)) continue;
    const entry = packages[pkgPath];
    if (!entry) continue;
    seen.add(pkgPath);
    const deps = {
      ...(entry.dependencies ?? {}),
      ...(entry.optionalDependencies ?? {}),
    };
    for (const depName of Object.keys(deps)) {
      const resolved = resolveLockDependency(packages, pkgPath, depName);
      if (resolved) stack.push(resolved);
    }
  }

  return [...seen]
    .map((pkgPath) => {
      const entry = packages[pkgPath];
      return {
        name: packageNameFromPath(pkgPath),
        path: pkgPath,
        version: String(entry.version ?? ""),
        resolved: String(entry.resolved ?? ""),
        integrity: String(entry.integrity ?? ""),
        optional: Boolean(entry.optional),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** @param {string} path @returns {boolean} */
export function isSensitivePath(path) {
  const parts = path.split("/");
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === ".git" || lower === ".ssh" || lower === ".aws" || lower === ".gnupg") return true;
    if (lower === ".env" || lower.startsWith(".env.")) return true;
    if (lower === ".npmrc" || lower === ".pgpass" || lower === ".netrc") return true;
    if (lower === "id_rsa" || lower === "id_ed25519" || lower === "credentials") return true;
    if (lower.endsWith(".pem") || lower.endsWith(".key") || lower.endsWith(".p12") || lower.endsWith(".pfx")) {
      return true;
    }
  }
  return false;
}

const SENSITIVE_CONTENT_PATTERNS = [
  { label: "private key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { label: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
];

/** @param {string} path @param {Buffer|string} data */
export function assertNoSensitiveContent(path, data) {
  if (isSensitivePath(path)) throw new Error(`sensitive path is not allowed in release: ${path}`);
  const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
  if (text.includes("\u0000")) return;
  for (const { label, re } of SENSITIVE_CONTENT_PATTERNS) {
    if (re.test(text)) throw new Error(`sensitive content (${label}) is not allowed in release: ${path}`);
  }
}

/** @param {string} path @returns {boolean} */
export function isProbablyBinary(buffer) {
  return buffer.includes(0);
}

/** @param {string} repo @param {string[]} args */
function git(repo, args) {
  return spawnSync("git", ["-C", repo, ...args], {
    encoding: null,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** @param {string} repo @param {string} ref */
export function gitCommit(repo, ref) {
  const result = git(repo, ["rev-parse", "--verify", `${ref}^{commit}`]);
  if (result.status !== 0) {
    throw new Error(`git cannot resolve commit ${JSON.stringify(ref)} in ${repo}`);
  }
  return result.stdout.toString("utf8").trim();
}

/** @param {string} repo @param {string} ref @param {string} path */
export function gitShowBuffer(repo, ref, path) {
  const result = git(repo, ["show", `${ref}:${path}`]);
  if (result.status !== 0) return null;
  return result.stdout;
}

/** @param {string} repo @param {string} ref @param {string} path */
export function gitFileExists(repo, ref, path) {
  if (!path || path.startsWith("/") || path.split("/").includes("..")) return false;
  const result = git(repo, ["cat-file", "-e", `${ref}:${path}`]);
  return result.status === 0;
}

/** @param {string} repo @param {string} ref */
export function gitListTree(repo, ref) {
  const result = git(repo, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", ref]);
  if (result.status !== 0) {
    throw new Error(`git ls-tree failed for ${ref}: ${result.stderr?.toString("utf8") ?? ""}`);
  }
  return result.stdout
    .toString("utf8")
    .split("\u0000")
    .filter(Boolean)
    .sort();
}

/** @param {string} repo @param {string} ref @param {string} path */
export function gitFileMode(repo, ref, path) {
  const result = git(repo, ["ls-tree", "-z", ref, "--", path]);
  if (result.status !== 0) return 0o644;
  const entry = result.stdout.toString("utf8").split("\u0000")[0] ?? "";
  const mode = entry.split(" ")[0] ?? "";
  return mode === "100755" ? 0o755 : 0o644;
}

/**
 * Extract local import/export/dynamic-import specifiers from JS/TS source.
 * Only relative and `@/` aliases are returned; bare packages are runtime deps.
 * @param {string} source
 */
export function findLocalImportSpecifiers(source) {
  const specs = new Set();
  const patterns = [
    /(?:^|\n)\s*import\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g,
    /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\{[\s\S]*?\})\s+from\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    for (const match of source.matchAll(re)) {
      const spec = match[1];
      if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("@/")) specs.add(spec);
    }
  }
  return [...specs];
}

/**
 * Resolve a local specifier from `fromPath` to a repo-relative path that exists
 * at `ref`.
 * @param {string} repo
 * @param {string} ref
 * @param {string} fromPath
 * @param {string} specifier
 */
export function resolveLocalImport(repo, ref, fromPath, specifier) {
  let base;
  if (specifier.startsWith("@/")) {
    base = posix.normalize(`src/${specifier.slice(2)}`);
  } else {
    base = posix.normalize(posix.join(posix.dirname(fromPath), specifier));
  }
  if (base.startsWith("../") || base.startsWith("/") || base === "..") return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mjs`,
    `${base}.js`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ];
  for (const candidate of candidates) {
    if (gitFileExists(repo, ref, candidate)) return candidate;
  }
  return null;
}

/**
 * The exact set of repository files needed by the standalone runtime:
 * migrate + migration-plan, dispatch-reminders and its local source closure,
 * top-level migrations, package.json and package-lock.json.
 * @param {string} repo
 * @param {string} ref
 */
export function collectRuntimeGitFiles(repo, ref) {
  const queue = [...RUNTIME_SCRIPTS];
  /** @type {Set<string>} */
  const seen = new Set();

  while (queue.length > 0) {
    const file = queue.shift();
    if (!file || seen.has(file)) continue;
    const content = gitShowBuffer(repo, ref, file);
    if (!content) throw new Error(`required runtime file missing from ${ref}: ${file}`);
    seen.add(file);
    if (!/\.(?:mjs|js|ts|tsx)$/.test(file)) continue;
    const text = content.toString("utf8");
    for (const spec of findLocalImportSpecifiers(text)) {
      const resolved = resolveLocalImport(repo, ref, file, spec);
      if (!resolved) {
        throw new Error(`cannot resolve local import ${JSON.stringify(spec)} from ${file} at ${ref}`);
      }
      if (!seen.has(resolved)) queue.push(resolved);
    }
  }

  const tree = gitListTree(repo, ref);
  const migrations = tree.filter((path) => /^migrations\/[^/]+\.sql$/.test(path));
  if (migrations.length === 0) throw new Error(`no top-level migrations/*.sql found at ${ref}`);
  for (const path of migrations) seen.add(path);
  for (const path of ["package.json", "package-lock.json"]) seen.add(path);

  return [...seen].sort();
}

/**
 * Walk a directory and return regular files and symlinks without following
 * links. Sorted by POSIX relative path.
 * @param {string} root
 */
export function walkTree(root) {
  /** @type {Array<{ path: string, absolute: string, kind: "file"|"symlink"|"other", size: number, mode: number }>} */
  const out = [];
  const visit = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = join(dir, entry.name);
      const rel = relative(root, absolute).split(sep).join("/");
      const info = lstatSync(absolute);
      if (info.isSymbolicLink()) {
        out.push({ path: rel, absolute, kind: "symlink", size: 0, mode: info.mode });
      } else if (info.isDirectory()) {
        visit(absolute);
      } else if (info.isFile()) {
        out.push({ path: rel, absolute, kind: "file", size: info.size, mode: info.mode });
      } else {
        out.push({ path: rel, absolute, kind: "other", size: 0, mode: info.mode });
      }
    }
  };
  visit(root);
  return out;
}

/** @param {string} dir */
export function treeSize(dir) {
  return walkTree(dir).reduce((sum, item) => sum + item.size, 0);
}

/**
 * Copy a directory tree without following symlinks and with deterministic,
 * world-readable modes (files 0644, executables 0755, dirs 0755). Rejects any
 * symlink or special file.
 * @param {string} source
 * @param {string} destination
 * @param {{ skip?: (relPath: string) => boolean }} [options]
 */
export function copyTreeStrict(source, destination, options = {}) {
  mkdirSync(destination, { recursive: true, mode: 0o755 });
  chmodSync(destination, 0o755);
  const visit = (srcDir, dstDir) => {
    const entries = readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const src = join(srcDir, entry.name);
      const dst = join(dstDir, entry.name);
      const rel = relative(source, src).split(sep).join("/");
      if (options.skip?.(rel)) continue;
      const info = lstatSync(src);
      if (info.isSymbolicLink()) {
        throw new Error(`symlink is not allowed in release input: ${rel}`);
      }
      if (info.isDirectory()) {
        mkdirSync(dst, { mode: 0o755 });
        chmodSync(dst, 0o755);
        visit(src, dst);
      } else if (info.isFile()) {
        copyFileSync(src, dst);
        chmodSync(dst, normalizedFileMode(info.mode));
      } else {
        throw new Error(`unsupported special file in release input: ${rel}`);
      }
    }
  };
  visit(source, destination);
}
