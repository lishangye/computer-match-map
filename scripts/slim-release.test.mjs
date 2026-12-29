import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { after, before, describe, it } from "node:test";
import {
  MANIFEST_NAME,
  assertNoSensitiveContent,
  collectRuntimeGitFiles,
  copyTreeStrict,
  findLocalImportSpecifiers,
  resolvePgClosure,
  sha256,
  walkTree,
} from "./slim-release-lib.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const LIB = join(ROOT, "scripts", "slim-release-lib.mjs");
const VERIFY = join(ROOT, "scripts", "verify-slim-release.mjs");
const BUILD = join(ROOT, "scripts", "build-slim-release.mjs");
const PREFLIGHT = join(ROOT, "deploy", "db-preflight.mjs");
const COMMON = join(ROOT, "deploy", "lib-release-common.sh");
const DEPLOY = join(ROOT, "deploy", "deploy-release.sh");
const ROLLBACK = join(ROOT, "deploy", "rollback-release.sh");

let fixtureDir;

function writeExecutable(path, content) {
  writeFileSync(path, content, { mode: 0o755 });
  chmodSync(path, 0o755);
}

function makeFakeBin(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-fake-bin-"));
  writeExecutable(join(dir, "systemctl"), "#!/usr/bin/env bash\nexit 0\n");
  for (const [name, content] of Object.entries(extra)) writeExecutable(join(dir, name), content);
  return dir;
}

function makeTarGz(entries) {
  const blocks = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.content ?? "");
    const header = Buffer.alloc(512);
    header.write(entry.name, 0, 100, "utf8");
    header.write("0000644\0", 100, 8, "utf8");
    header.write("0000000\0", 108, 8, "utf8");
    header.write("0000000\0", 116, 8, "utf8");
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, 12, "utf8");
    header.write(`${Math.floor(1700000000).toString(8).padStart(11, "0")}\0`, 136, 12, "utf8");
    header.fill(0x20, 148, 156);
    header.write(entry.type ?? "0", 156, 1, "utf8");
    if (entry.linkname) header.write(entry.linkname, 157, 100, "utf8");
    header.write("ustar\0", 257, 6, "utf8");
    header.write("00", 263, 2, "utf8");
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "utf8");
    blocks.push(header);
    if (data.length > 0) {
      blocks.push(data);
      const padding = (512 - (data.length % 512)) % 512;
      if (padding > 0) blocks.push(Buffer.alloc(padding));
    }
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

function shellCommon(script, env = {}) {
  return spawnSync(
    "bash",
    ["-c", `set -euo pipefail\n. ${JSON.stringify(COMMON)}\nRELEASE_PREFIX=test\n${script}`],
    { cwd: ROOT, env: { ...process.env, ...env }, encoding: "utf8" },
  );
}

function buildFixture() {
  const dir = mkdtempSync(join(tmpdir(), "atlas-slim-release-test-"));
  const pkgRaw = readFileSync(join(ROOT, "package.json"));
  const lockRaw = readFileSync(join(ROOT, "package-lock.json"));
  const lock = JSON.parse(lockRaw.toString("utf8"));
  const closure = resolvePgClosure(lock);
  for (const dep of closure) {
    copyTreeStrict(join(ROOT, dep.path), join(dir, dep.path));
  }
  const put = (path, content, mode = 0o644) => {
    const dest = join(dir, path);
    mkdirSync(dirname(dest), { recursive: true, mode: 0o755 });
    writeFileSync(dest, content, { mode });
    chmodSync(dest, mode);
  };
  put("package.json", pkgRaw);
  put("package-lock.json", lockRaw);
  put(".output/server/index.mjs", "// synthetic fixture\n");
  const nitroVersion = lock.packages["node_modules/nitro"]?.version ?? "test";
  put(
    ".output/nitro.json",
    `${JSON.stringify({ preset: "node-server", framework: { version: nitroVersion } }, null, 2)}\n`,
  );
  put("scripts/migrate.mjs", "export {};\n");
  put("scripts/migration-plan.mjs", "export {};\n");
  put("scripts/dispatch-reminders.mjs", "export {};\n");
  put("migrations/0001_fixture.sql", "select 1;\n");
  put("src/lib/example.ts", "export const example = 1;\n");

  const filesList = walkTree(dir)
    .map((item) => {
      const data = readFileSync(item.absolute);
      return { path: item.path, size: data.length, sha256: sha256(data) };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  const manifest = {
    schemaVersion: 1,
    name: "contest-atlas",
    packageVersion: null,
    commit: "0123456789abcdef0123456789abcdef01234567",
    shortCommit: "0123456",
    sourceDateEpoch: 1700000000,
    engines: { node: "22.x" },
    nitro: { preset: "node-server", version: nitroVersion },
    build: { databaseAccess: "none", outputNormalization: [] },
    dependencies: closure,
    files: filesList,
  };
  writeFileSync(join(dir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 });
  return dir;
}

function verifyFixture(...extraArgs) {
  return spawnSync(process.execPath, [VERIFY, fixtureDir, "--source-ref", "skip", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("slim release library", () => {
  it("resolves the locked pg closure dynamically from package-lock.json", () => {
    const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
    const closure = resolvePgClosure(lock);
    assert.equal(closure.length, 14);
    assert.deepEqual(
      closure.map((dep) => dep.name),
      [
        "pg",
        "pg-cloudflare",
        "pg-connection-string",
        "pg-int8",
        "pg-pool",
        "pg-protocol",
        "pg-types",
        "pgpass",
        "postgres-array",
        "postgres-bytea",
        "postgres-date",
        "postgres-interval",
        "split2",
        "xtend",
      ],
    );
    const pg = closure.find((dep) => dep.name === "pg");
    assert.equal(pg.version, lock.packages["node_modules/pg"].version);
    assert.equal(pg.integrity, lock.packages["node_modules/pg"].integrity);
    // A different root dependency set only traverses what the lock declares.
    const synthetic = {
      packages: {
        "": { dependencies: { pg: "^1.0.0" } },
        "node_modules/pg": { version: "1.0.0", dependencies: { a: "1" } },
        "node_modules/a": { version: "1.0.0" },
        "node_modules/unrelated": { version: "9.9.9" },
      },
    };
    assert.deepEqual(
      resolvePgClosure(synthetic).map((dep) => dep.name).sort(),
      ["a", "pg"],
    );
  });

  it("computes the runtime git file closure and excludes tests/docs", () => {
    const files = collectRuntimeGitFiles(ROOT, "HEAD");
    for (const expected of [
      "scripts/migrate.mjs",
      "scripts/migration-plan.mjs",
      "scripts/dispatch-reminders.mjs",
      "src/data/contests.ts",
      "src/lib/contest.ts",
      "src/lib/reminders.ts",
      "src/lib/reminder-channels.ts",
      "src/lib/agent/webhook-url.ts",
      "src/lib/auth/mailer.ts",
      "migrations/0013_reminder_delivery_retries.sql",
      "package.json",
      "package-lock.json",
    ]) {
      assert.ok(files.includes(expected), `expected runtime file ${expected}`);
    }
    assert.equal(files.some((file) => file.includes(".test.")), false);
    assert.equal(files.some((file) => file.startsWith("tests/")), false);
    assert.equal(files.some((file) => file.startsWith("docs/")), false);
    assert.equal(files.some((file) => file.startsWith("node_modules/")), false);
  });

  it("finds relative and alias local imports only", () => {
    const specs = findLocalImportSpecifiers(`
      import { a } from "./a.ts";
      import type { T } from "@/data/types";
      import fs from "node:fs";
      export * from "../b.mjs";
      const x = import("./lazy.ts");
    `);
    assert.deepEqual(specs.sort(), ["../b.mjs", "./a.ts", "./lazy.ts", "@/data/types"]);
  });

  it("rejects sensitive paths and content", () => {
    assert.throws(() => assertNoSensitiveContent(".env", "A=1"), /sensitive/);
    assert.throws(() => assertNoSensitiveContent("config/server.pem", "x"), /sensitive/);
    assert.throws(
      () => assertNoSensitiveContent("notes.txt", "-----BEGIN PRIVATE KEY-----\nabc"),
      /sensitive content/,
    );
    assert.doesNotThrow(() => assertNoSensitiveContent("src/lib/example.ts", "export const x = 1;\n"));
  });
});

describe("slim release verifier", () => {
  before(() => {
    fixtureDir = buildFixture();
  });
  after(() => {
    if (fixtureDir) rmSync(fixtureDir, { recursive: true, force: true });
  });

  it("accepts a valid package with manifest, hashes, closure and size", () => {
    const result = verifyFixture();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /OK: .* 14 pg packages/);
  });

  it("detects content tampering, extra files, missing files and symlinks", () => {
    const entry = join(fixtureDir, ".output/server/index.mjs");
    const original = readFileSync(entry);
    try {
      writeFileSync(entry, "// tampered\n");
      const tampered = verifyFixture();
      assert.notEqual(tampered.status, 0);
      assert.match(tampered.stderr, /mismatch/);
    } finally {
      writeFileSync(entry, original);
    }

    const extraPath = join(fixtureDir, "extra.txt");
    writeFileSync(extraPath, "extra\n");
    try {
      const extra = verifyFixture();
      assert.notEqual(extra.status, 0);
      assert.match(extra.stderr, /unlisted file/);
    } finally {
      rmSync(extraPath, { force: true });
    }

    const symlinkPath = join(fixtureDir, "linked");
    symlinkSync("/etc/hostname", symlinkPath);
    try {
      const linked = verifyFixture();
      assert.notEqual(linked.status, 0);
      assert.match(linked.stderr, /symlink is not allowed/);
    } finally {
      rmSync(symlinkPath, { force: true });
    }

    const envPath = join(fixtureDir, ".env");
    writeFileSync(envPath, "SECRET=not-real\n");
    try {
      const sensitive = verifyFixture();
      assert.notEqual(sensitive.status, 0);
      assert.match(sensitive.stderr, /sensitive path/);
    } finally {
      rmSync(envPath, { force: true });
    }
  });

  it("enforces the uncompressed size limit", () => {
    const result = verifyFixture("--max-bytes", "100");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /above limit/);
  });

  it("reports manifest dependency drift from package-lock.json", () => {
    const manifestPath = join(fixtureDir, MANIFEST_NAME);
    const original = readFileSync(manifestPath, "utf8");
    const manifest = JSON.parse(original);
    manifest.dependencies[0].version = "0.0.0-drift";
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    try {
      const result = verifyFixture();
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /dependency closure\/versions do not match/);
    } finally {
      writeFileSync(manifestPath, original);
    }
  });

  it("accepts a valid .tar.gz archive and rejects invalid archive structures", () => {
    const dir = mkdtempSync(join(tmpdir(), "atlas-archive-tests-"));
    try {
      const archive = join(dir, "valid.tar.gz");
      const base = fixtureDir.split("/").pop();
      const tar = spawnSync(
        "tar",
        ["--sort=name", "--mtime=@1700000000", "--owner=0", "--group=0", "--numeric-owner", "-czf", archive, "-C", dirname(fixtureDir), base],
        { encoding: "utf8" },
      );
      assert.equal(tar.status, 0, tar.stderr);
      const valid = spawnSync(process.execPath, [VERIFY, archive, "--source-ref", "skip"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(valid.status, 0, valid.stderr);

      const twoRoots = join(dir, "two-roots.tar.gz");
      mkdirSync(join(dir, "a"));
      mkdirSync(join(dir, "b"));
      writeFileSync(join(dir, "a", "f.txt"), "a\n");
      writeFileSync(join(dir, "b", "f.txt"), "b\n");
      assert.equal(
        spawnSync("tar", ["-czf", twoRoots, "-C", dir, "a", "b"], { encoding: "utf8" }).status,
        0,
      );
      const multi = spawnSync(process.execPath, [VERIFY, twoRoots, "--source-ref", "skip"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.notEqual(multi.status, 0);
      assert.match(multi.stderr, /exactly one top-level/);

      const symlinkRoot = join(dir, "symlink-src");
      mkdirSync(join(symlinkRoot, "root"), { recursive: true });
      symlinkSync("/etc/hostname", join(symlinkRoot, "root", "escape"));
      const symlinkArchive = join(dir, "symlink.tar.gz");
      assert.equal(
        spawnSync("tar", ["-czf", symlinkArchive, "-C", symlinkRoot, "root"], { encoding: "utf8" }).status,
        0,
      );
      const symlinkResult = spawnSync(process.execPath, [VERIFY, symlinkArchive, "--source-ref", "skip"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.notEqual(symlinkResult.status, 0);
      assert.match(symlinkResult.stderr, /non-regular\/non-directory|symlink/i);

      const traversalArchive = join(dir, "traversal.tar.gz");
      writeFileSync(
        traversalArchive,
        makeTarGz([
          { name: "root/", type: "5" },
          { name: "../escape.txt", content: "escape\n" },
        ]),
      );
      const traversal = spawnSync(process.execPath, [VERIFY, traversalArchive, "--source-ref", "skip"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.notEqual(traversal.status, 0);
      assert.match(traversal.stderr, /unsafe path/);

      const fifoArchive = join(dir, "fifo.tar.gz");
      writeFileSync(
        fifoArchive,
        makeTarGz([
          { name: "root/", type: "5" },
          { name: "root/pipe", type: "6" },
        ]),
      );
      const fifo = spawnSync(process.execPath, [VERIFY, fifoArchive, "--source-ref", "skip"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.notEqual(fifo.status, 0);
      assert.match(fifo.stderr, /non-regular\/non-directory/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("release deployment safety checks", () => {
  let safetyFixture;
  before(() => {
    safetyFixture = buildFixture();
  });
  after(() => {
    if (safetyFixture) rmSync(safetyFixture, { recursive: true, force: true });
  });

  it("reads only whitelisted env keys without executing shell syntax", () => {
    const dir = mkdtempSync(join(tmpdir(), "atlas-env-parse-"));
    try {
      const envFile = join(dir, "app.env");
      const marker = join(dir, "pwned-marker");
      writeFileSync(
        envFile,
        [
          "# comment line",
          "; another comment",
          'DATABASE_URL="postgresql://drill:not-real@127.0.0.1:1/db?sslmode=disable"',
          "PORT='23456'",
          "BETTER_AUTH_SECRET=must-not-export",
          `EVIL=$(touch ${marker})`,
          `OTHER=\`touch ${marker}\``,
        ].join("\n") + "\n",
      );
      const parsed = shellCommon(
        `ENV_FILE=${JSON.stringify(envFile)}\nrelease_load_env_file\nprintf 'DB=%s\\nPORT=%s\\nOTHER=%s\\n' "$DATABASE_URL" "$PORT" "$(printenv BETTER_AUTH_SECRET || true)"`,
        { DATABASE_URL: "", PORT: "", BETTER_AUTH_SECRET: "" },
      );
      assert.equal(parsed.status, 0, parsed.stderr);
      assert.match(parsed.stdout, /DB=postgresql:\/\/drill:not-real@127\.0\.0\.1:1\/db\?sslmode=disable/);
      assert.match(parsed.stdout, /PORT=23456/);
      assert.match(parsed.stdout, /OTHER=\n?$/);
      assert.equal(existsSync(marker), false, "EnvironmentFile must never execute command substitution");

      const override = shellCommon(
        `ENV_FILE=${JSON.stringify(envFile)}\nrelease_load_env_file\nprintf '%s' "$DATABASE_URL"`,
        { DATABASE_URL: "postgresql://caller@127.0.0.1:2/db" },
      );
      assert.equal(override.status, 0, override.stderr);
      assert.equal(override.stdout, "postgresql://caller@127.0.0.1:2/db");

      const literal = shellCommon(
        `ENV_FILE=${JSON.stringify(envFile)}\nrelease_load_env_file\nprintf '%s' "$DATABASE_URL"`,
        { DATABASE_URL: "", PORT: "" },
      );
      assert.equal(literal.status, 0, literal.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects real-directory, broken, outside and nested current targets", () => {
    const dir = mkdtempSync(join(tmpdir(), "atlas-current-check-"));
    try {
      const releases = join(dir, "releases");
      const current = join(dir, "current");
      mkdirSync(join(releases, "old"), { recursive: true });
      mkdirSync(join(releases, "nested", "child"), { recursive: true });
      const outside = join(dir, "outside");
      mkdirSync(outside);
      const validate = (allowAbsent = "0") =>
        shellCommon(
          `release_validate_current_link ${JSON.stringify(current)} ${JSON.stringify(releases)} ${allowAbsent}`,
        );
      const reset = () => rmSync(current, { recursive: true, force: true });

      assert.match(validate("0").stderr, /no active release symlink/);
      assert.equal(validate("1").status, 0);

      mkdirSync(current);
      const real = validate("0");
      assert.notEqual(real.status, 0);
      assert.match(real.stderr, /real directory/);
      reset();

      symlinkSync(join(releases, "missing"), current);
      const broken = validate("0");
      assert.notEqual(broken.status, 0);
      assert.match(broken.stderr, /broken symlink/);
      reset();

      symlinkSync(outside, current);
      const outsideResult = validate("0");
      assert.notEqual(outsideResult.status, 0);
      assert.match(outsideResult.stderr, /outside releases directory/);
      reset();

      symlinkSync(join(releases, "nested", "child"), current);
      const nested = validate("0");
      assert.notEqual(nested.status, 0);
      assert.match(nested.stderr, /directly to a release directory/);
      reset();

      symlinkSync(releases, current);
      const root = validate("0");
      assert.notEqual(root.status, 0);
      assert.match(root.stderr, /releases root itself/);
      reset();

      symlinkSync(join(releases, "old"), current);
      assert.equal(validate("0").status, 0);

      const targetCheck = (target) =>
        spawnSync(
          "bash",
          [
            "-c",
            `set -euo pipefail\n. ${JSON.stringify(COMMON)}\nRELEASE_PREFIX=test\nrelease_validate_target_dir "$1" "$2"`,
            "x",
            target,
            releases,
          ],
          { cwd: ROOT, encoding: "utf8" },
        );
      assert.match(targetCheck(outside).stderr, /must be inside/);
      assert.match(targetCheck(join(releases, "nested", "child")).stderr, /direct child/);
      assert.match(targetCheck(releases).stderr, /releases root itself/);
      assert.equal(targetCheck(join(releases, "old")).status, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocks deploy and rollback when root free space is below 5 GiB", () => {
    const bin = makeFakeBin({
      df: `#!/usr/bin/env bash
case " $* " in
  *" -BG "*) printf 'Filesystem 1G-blocks Used Avail Capacity Mounted on\\n/dev/fake 100G 96G 4G 96%% /\\n' ;;
  *" -B1 "*) printf 'Filesystem 1B-blocks Used Avail Capacity Mounted on\\n/dev/fake 100000000000 96000000000 4294967296 96%% /\\n' ;;
  *) exit 1 ;;
esac
`,
    });
    const work = mkdtempSync(join(tmpdir(), "atlas-disk-gate-"));
    try {
      const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
      delete env.DATABASE_URL;
      const deploy = spawnSync(
        "bash",
        [
          DEPLOY,
          "--package",
          safetyFixture,
          "--releases-dir",
          join(work, "releases"),
          "--release-id",
          "x",
          "--current",
          join(work, "current"),
          "--service",
          "svc",
          "--health-url",
          "http://127.0.0.1:1/health",
        ],
        { cwd: ROOT, env, encoding: "utf8" },
      );
      assert.notEqual(deploy.status, 0);
      assert.match(deploy.stderr, /insufficient disk space/);
      assert.equal(existsSync(join(work, "releases")), false);
      assert.doesNotMatch(deploy.stdout + deploy.stderr, /verifying package input|preflighting database|running packaged migrations/);

      const rollback = spawnSync(
        "bash",
        [
          ROLLBACK,
          "--releases-dir",
          join(work, "releases"),
          "--to",
          "old",
          "--current",
          join(work, "current"),
          "--service",
          "svc",
          "--health-url",
          "http://127.0.0.1:1/health",
        ],
        { cwd: ROOT, env, encoding: "utf8" },
      );
      assert.notEqual(rollback.status, 0);
      assert.match(rollback.stderr, /insufficient disk space/);
      assert.doesNotMatch(rollback.stdout + rollback.stderr, /verifying rollback target|preflighting database/);
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("serializes deploy and rollback with the shared release lock", () => {
    const highDf = `#!/usr/bin/env bash
case " $* " in
  *" -BG "*) printf 'Filesystem 1G-blocks Used Avail Capacity Mounted on\\n/dev/fake 100G 50G 50G 50%% /\\n' ;;
  *" -B1 "*) printf 'Filesystem 1B-blocks Used Avail Capacity Mounted on\\n/dev/fake 100000000000 50000000000 50000000000 50%% /\\n' ;;
  *) exit 1 ;;
esac
`;
    const bin = makeFakeBin({ df: highDf });
    const work = mkdtempSync(join(tmpdir(), "atlas-lock-"));
    const releases = join(work, "releases");
    mkdirSync(releases);
    const lockFile = join(releases, ".release.lock");
    const holder = spawn("flock", ["-n", lockFile, "bash", "-c", "sleep 30"], {
      detached: true,
      stdio: "ignore",
    });
    try {
      let held = false;
      for (let i = 0; i < 60; i += 1) {
        if (spawnSync("flock", ["-n", lockFile, "true"]).status !== 0) {
          held = true;
          break;
        }
        spawnSync("sleep", ["0.05"]);
      }
      assert.equal(held, true, "lock holder should acquire the release lock");
      const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
      delete env.DATABASE_URL;
      const deploy = spawnSync(
        "bash",
        [
          DEPLOY,
          "--package",
          safetyFixture,
          "--releases-dir",
          releases,
          "--release-id",
          "x",
          "--current",
          join(work, "current"),
          "--service",
          "svc",
          "--health-url",
          "http://127.0.0.1:1/health",
        ],
        { cwd: ROOT, env, encoding: "utf8" },
      );
      assert.notEqual(deploy.status, 0);
      assert.match(deploy.stderr, /another deploy\/rollback is already running/);
      assert.doesNotMatch(deploy.stdout + deploy.stderr, /verifying package input|preflighting database|running packaged migrations/);

      const rollback = spawnSync(
        "bash",
        [
          ROLLBACK,
          "--releases-dir",
          releases,
          "--to",
          "old",
          "--current",
          join(work, "current"),
          "--service",
          "svc",
          "--health-url",
          "http://127.0.0.1:1/health",
        ],
        { cwd: ROOT, env, encoding: "utf8" },
      );
      assert.notEqual(rollback.status, 0);
      assert.match(rollback.stderr, /another deploy\/rollback is already running/);
      assert.doesNotMatch(rollback.stdout + rollback.stderr, /verifying rollback target|preflighting database/);
    } finally {
      try {
        process.kill(-holder.pid, "SIGKILL");
      } catch {
        // ignore
      }
      rmSync(bin, { recursive: true, force: true });
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("closes the release lock fd for service restart/stop children", () => {
    const bin = makeFakeBin({
      systemctl: `#!/usr/bin/env bash
# Deliberately keep all inherited fds and start a long-lived child, like a
# service wrapper that launches the app in the background.
( sleep 30 ) >/dev/null 2>&1 &
echo $! > "$FAKE_SYSTEMCTL_CHILD_PID"
exit 0
`,
    });
    const work = mkdtempSync(join(tmpdir(), "atlas-lock-fd-"));
    const releases = join(work, "releases");
    mkdirSync(releases);
    const lockFile = join(releases, ".release.lock");
    try {
      for (const action of ["restart", "stop"]) {
        const pidFile = join(work, `${action}.pid`);
        const script = `
set -euo pipefail
. ${JSON.stringify(COMMON)}
RELEASE_PREFIX=test
release_acquire_lock ${JSON.stringify(releases)}
RELEASE_SYSTEMCTL_CMD=(systemctl)
SERVICE=svc
release_${action}_service
if flock -n ${JSON.stringify(lockFile)} true; then
  echo parent-lock-released
else
  echo parent-lock-held
fi
`;
        const result = spawnSync("bash", ["-c", script], {
          cwd: ROOT,
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            FAKE_SYSTEMCTL_CHILD_PID: pidFile,
          },
          encoding: "utf8",
        });
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /parent-lock-held/);
        const childPid = Number(readFileSync(pidFile, "utf8").trim());
        assert.ok(childPid > 0);
        try {
          assert.equal(
            existsSync(`/proc/${childPid}/fd/9`),
            false,
            `${action} child must not inherit the release lock fd`,
          );
          const afterExit = spawnSync("flock", ["-n", lockFile, "true"], { encoding: "utf8" });
          assert.equal(afterExit.status, 0, "lock must be released after the parent script exits");
        } finally {
          try {
            process.kill(childPid, "SIGKILL");
          } catch {
            // ignore
          }
        }
      }
    } finally {
      rmSync(bin, { recursive: true, force: true });
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("requires the real health route envelope, not just status:ok anywhere", async () => {
    const port = await new Promise((resolvePort, reject) => {
      const probe = createNetServer();
      probe.once("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const address = probe.address();
        const chosen = typeof address === "object" && address ? address.port : 0;
        probe.close((err) => (err ? reject(err) : resolvePort(chosen)));
      });
    });
    const serverCode = `
const http = require("node:http");
const port = Number(process.argv[1]);
http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url === "/good") {
    res.end(JSON.stringify({
      ok: true,
      data: { status: "ok", service: "contest-atlas-agent", version: "1", endpoints: [] },
    }));
  } else {
    res.end(JSON.stringify({ status: "ok" }));
  }
}).listen(port, "127.0.0.1");
`;
    const child = spawn(process.execPath, ["-e", serverCode, String(port)], { stdio: "ignore" });
    try {
      let ready = false;
      for (let i = 0; i < 50; i += 1) {
        try {
          await fetch(`http://127.0.0.1:${port}/good`);
          ready = true;
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      assert.equal(ready, true, "health test server should start");
      const check = (path) =>
        shellCommon(
          `HEALTH_URL="http://127.0.0.1:${port}/${path}"\nHEALTH_ATTEMPTS=1\nHEALTH_INTERVAL=0\nrelease_wait_healthy`,
        );
      const wrong = check("wrong");
      assert.notEqual(wrong.status, 0, "wrong-shape 200 health response must fail");
      const good = check("good");
      assert.equal(good.status, 0, good.stderr);
    } finally {
      child.kill("SIGKILL");
      await new Promise((resolveExit) => child.once("exit", resolveExit));
    }
  });
});

describe("release shell/preflight tooling smoke checks", () => {
  it("bash syntax checks pass for deploy helpers", () => {
    for (const file of [
      "deploy/lib-release-common.sh",
      "deploy/deploy-release.sh",
      "deploy/rollback-release.sh",
      "deploy/backup-postgres.sh",
    ]) {
      const result = spawnSync("bash", ["-n", join(ROOT, file)], { encoding: "utf8" });
      assert.equal(result.status, 0, `${file}: ${result.stderr}`);
    }
  });

  it("deploy preflight fails explicitly when DATABASE_URL is unset", () => {
    const env = { ...process.env };
    delete env.DATABASE_URL;
    const result = spawnSync(process.execPath, [PREFLIGHT, "--package", join(ROOT, "scripts")], {
      cwd: ROOT,
      env,
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DATABASE_URL is empty\/unset/);
  });

  it("builder refuses DATABASE_URL in the environment unless --run-build strips it", () => {
    const out = join(tmpdir(), `atlas-builder-guard-${process.pid}`);
    rmSync(out, { recursive: true, force: true });
    const result = spawnSync(process.execPath, [BUILD, "--out", out], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: "postgresql://not-real.invalid/not_real" },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DATABASE_URL is set/);
    assert.notEqual(spawnSync("test", ["-e", out]).status, 0);
  });

  it("library exports are loadable and canonical paths exist", () => {
    assert.equal(spawnSync(process.execPath, ["--check", LIB]).status, 0);
    assert.equal(spawnSync(process.execPath, ["--check", BUILD]).status, 0);
    assert.equal(spawnSync(process.execPath, ["--check", VERIFY]).status, 0);
  });
});
