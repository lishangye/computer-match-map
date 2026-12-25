import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SCRIPT = join(ROOT, "deploy", "backup-postgres.sh");
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "atlas-backup-test-"));
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("deploy/backup-postgres.sh", () => {
  it("passes bash -n syntax check", () => {
    const result = spawnSync("bash", ["-n", SCRIPT], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  });

  it("--dry-run prints the plan, creates no files and exits 0", async () => {
    const backupDir = join(dir, "dry-run-backups");
    const result = spawnSync("bash", [SCRIPT, "--dry-run"], {
      encoding: "utf8",
      env: {
        ...process.env,
        BACKUP_DIR: backupDir,
        ATLAS_PG_CONTAINER: "atlas-postgres",
        POSTGRES_USER: "atlas",
        POSTGRES_DB: "atlas",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /dry run/i);
    assert.match(result.stdout, /pg_dump/);
    assert.match(result.stdout, /atlas-\d{4}-\d{2}-\d{2}\.sql\.gz/);
    assert.match(result.stdout, /14 days/);
    // Dry-run must not create the backup directory or a file.
    const missing = spawnSync("test", ["-e", backupDir]);
    assert.notEqual(missing.status, 0);
  });

  it("never hardcodes a password", async () => {
    const source = await readFile(SCRIPT, "utf8");
    assert.equal(/PGPASSWORD\s*=\s*["'][^"']+["']/.test(source), false);
    assert.equal(/POSTGRES_PASSWORD\s*=\s*["'][^"']+["']/.test(source), false);
    assert.ok(source.includes("chmod 600"));
    assert.ok(source.includes("--dry-run"));
    assert.ok(source.includes("gzip"));
  });

  it("rejects unknown options", () => {
    const result = spawnSync("bash", [SCRIPT, "--nope"], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
  });
});
