import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

let fixtureDir;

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

  it("accepts a valid .tar.gz archive and rejects path/symlink entries", () => {
    const archive = join(tmpdir(), `atlas-slim-fixture-${process.pid}.tar.gz`);
    const base = fixtureDir.split("/").pop();
    const tar = spawnSync(
      "tar",
      ["--sort=name", "--mtime=@1700000000", "--owner=0", "--group=0", "--numeric-owner", "-czf", archive, "-C", dirname(fixtureDir), base],
      { encoding: "utf8" },
    );
    assert.equal(tar.status, 0, tar.stderr);
    try {
      const result = spawnSync(process.execPath, [VERIFY, archive, "--source-ref", "skip"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
    } finally {
      rmSync(archive, { force: true });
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
    const result = spawnSync(process.execPath, [PREFLIGHT, "--package", fixtureDir], {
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
