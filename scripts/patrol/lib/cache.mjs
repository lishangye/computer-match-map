import { randomBytes } from "node:crypto";
import { promises as fs, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

export const CACHE_SCHEMA_VERSION = 1;
const HOUR_MS = 60 * 60 * 1000;
const STALE_LOCK_MS = 10 * 60 * 1000;

export function emptyState() {
  return {
    schema: CACHE_SCHEMA_VERSION,
    updated_at: null,
    sources: {},
    pending: {},
  };
}

export function defaultCacheDir() {
  const base = process.env.XDG_CACHE_HOME
    ? process.env.XDG_CACHE_HOME
    : join(homedir(), ".cache");
  return join(base, "atlas-incremental-patrol");
}

export function findGitRoot(startDir) {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function isInsideGitRepo(targetDir) {
  const gitRoot = findGitRoot(targetDir);
  if (!gitRoot) return false;
  const rel = relative(gitRoot, resolve(targetDir));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function assertCacheDirOutsideRepo(cacheDir) {
  const resolved = resolve(cacheDir);
  if (isInsideGitRepo(resolved)) {
    const error = new Error(
      `Refusing to use cache directory inside a git worktree: ${resolved}. Pass --cache-dir outside the repository.`,
    );
    error.code = "cache_dir_inside_repo";
    throw error;
  }
  return resolved;
}

export function backoffHoursFor(failures) {
  const count = Math.max(1, Number(failures) || 1);
  return Math.min(72, 24 * 2 ** Math.min(count - 1, 2));
}

export function computeFailureUpdate(entry, result, nowMs) {
  const failures = (Number(entry?.failures) || 0) + 1;
  const stopped = Boolean(result.stop);
  const hours = stopped ? 72 : backoffHoursFor(failures);
  const until = new Date(nowMs + hours * HOUR_MS).toISOString();
  return {
    failures,
    backoff_hours: hours,
    backoff_until: until,
    stopped,
    stopped_until: stopped ? until : null,
    last_error: {
      at: new Date(nowMs).toISOString(),
      reason: result.reason || "unknown_failure",
      status: result.status || 0,
      evidence: result.evidence || null,
    },
  };
}

export function clearFailureUpdate() {
  return {
    failures: 0,
    backoff_until: null,
    stopped: false,
    stopped_until: null,
    last_error: null,
  };
}

/** Drop validators and trusted snapshot when source config/URL/schema changed. */
export function invalidateEntryIfNeeded(entry, source) {
  if (!entry || typeof entry !== "object") return { entry: null, invalidated: false };
  if (entry.configVersion !== source.configVersion) {
    return { entry: null, invalidated: true, reason: "source_config_version_changed" };
  }
  if (!source.dynamicUrl && entry.url !== source.url) {
    return { entry: null, invalidated: true, reason: "source_url_changed" };
  }
  return { entry, invalidated: false };
}

export async function loadState(cacheDir, { fsImpl = fs } = {}) {
  const file = join(cacheDir, "state.json");
  let raw;
  try {
    raw = await fsImpl.readFile(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { state: emptyState(), loaded: false, invalidated: false };
    return { state: emptyState(), loaded: false, invalidated: true, reason: "cache_read_failed" };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: emptyState(), loaded: false, invalidated: true, reason: "cache_corrupt_json" };
  }
  if (
    !parsed ||
    parsed.schema !== CACHE_SCHEMA_VERSION ||
    typeof parsed.sources !== "object" ||
    parsed.sources === null ||
    Array.isArray(parsed.sources)
  ) {
    return {
      state: emptyState(),
      loaded: false,
      invalidated: true,
      reason: "cache_schema_mismatch",
    };
  }
  return {
    state: {
      schema: CACHE_SCHEMA_VERSION,
      updated_at: parsed.updated_at || null,
      sources: parsed.sources,
      pending: parsed.pending && typeof parsed.pending === "object" ? parsed.pending : {},
    },
    loaded: true,
    invalidated: false,
  };
}

/**
 * Atomic write: temp file in the same directory then rename. If writing or
 * renaming fails, the previous state file is untouched.
 */
export async function writeStateAtomic(cacheDir, state, { fsImpl = fs } = {}) {
  await fsImpl.mkdir(cacheDir, { recursive: true, mode: 0o700 });
  const finalPath = join(cacheDir, "state.json");
  const tempPath = join(
    cacheDir,
    `state.json.tmp-${process.pid}-${randomBytes(6).toString("hex")}`,
  );
  const payload = `${JSON.stringify(state, null, 2)}\n`;
  try {
    await fsImpl.writeFile(tempPath, payload, { encoding: "utf8", mode: 0o600 });
    await fsImpl.rename(tempPath, finalPath);
  } catch (error) {
    try {
      await fsImpl.unlink(tempPath);
    } catch {
      // Best-effort cleanup; preserve the original error.
    }
    throw error;
  }
  return finalPath;
}

export async function acquireLock(cacheDir, { nowMs = Date.now(), fsImpl = fs } = {}) {
  await fsImpl.mkdir(cacheDir, { recursive: true, mode: 0o700 });
  const lockPath = join(cacheDir, "state.lock");
  const token = randomBytes(8).toString("hex");
  const body = JSON.stringify({
    token,
    pid: process.pid,
    createdAt: new Date(nowMs).toISOString(),
    createdMs: nowMs,
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await fsImpl.writeFile(lockPath, body, { encoding: "utf8", flag: "wx", mode: 0o600 });
      return {
        ok: true,
        token,
        lockPath,
        async release() {
          try {
            const current = JSON.parse(await fsImpl.readFile(lockPath, "utf8"));
            if (current?.token === token) await fsImpl.unlink(lockPath);
          } catch {
            // Lock already gone or unreadable; nothing safe to remove.
          }
        },
      };
    } catch (error) {
      if (error?.code !== "EEXIST") {
        return { ok: false, reason: "cache_lock_failed", error: error?.message || String(error) };
      }
      let existing = null;
      try {
        existing = JSON.parse(await fsImpl.readFile(lockPath, "utf8"));
      } catch {
        existing = null;
      }
      const age = existing?.createdMs ? nowMs - existing.createdMs : STALE_LOCK_MS;
      if (age < STALE_LOCK_MS) {
        return {
          ok: false,
          reason: "cache_locked",
          lock: existing
            ? { pid: existing.pid, created_at: existing.createdAt }
            : { created_at: null },
        };
      }
      try {
        await fsImpl.unlink(lockPath);
      } catch {
        return { ok: false, reason: "cache_locked", lock: { stale: true } };
      }
    }
  }
  return { ok: false, reason: "cache_locked" };
}
