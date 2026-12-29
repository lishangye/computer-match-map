#!/usr/bin/env node
// @ts-check
/**
 * Isolated local drill for the slim release tooling:
 *
 *   - temp PostgreSQL 16 cluster on loopback only (never a system service)
 *   - builds old (12b0459a) and new (HEAD) slim packages from git archive/ref
 *   - old package deploy -> seed fictitious data/session/calendar/favorite
 *   - missing DATABASE_URL + migration-failure gates leave current untouched
 *   - new package deploy (0012 -> 0013), idempotent re-migrate, dry-run reminders
 *   - rollback to old (reads new writes; old reads/writes stay 0013-compatible)
 *   - re-deploy new, health-failure auto rollback, failed rollback target restores
 *   - backup/restore verification into an empty scratch database
 *
 * Everything is local, loopback, fictitious and removed at the end (unless
 * ATLAS_DRILL_KEEP=1 preserves the temp directory for inspection).
 *
 * Prerequisite: PostgreSQL 16 server/client binaries, Node 22, git, curl, tar.
 * Use PG_BIN to point at the server binaries directory if not on PATH.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  chownSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(SCRIPT_DIR, "..");
const PG_BIN_ENV = process.env.PG_BIN || "";
const KEEP = process.env.ATLAS_DRILL_KEEP === "1";
const OLD_COMMIT = "12b0459a4f27826a678d4e47eb72c543883adad5";

function log(message) {
  console.log(`[drill] ${message}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(`assertion failed: ${message}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(
      `${command} ${args.join(" ")} failed (exit ${result.status})\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }
  return result;
}

function findPgBin() {
  if (PG_BIN_ENV) return PG_BIN_ENV;
  const config = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" });
  if (config.status === 0 && config.stdout.trim()) return config.stdout.trim();
  for (const major of ["16", "17", "15", "14"]) {
    const candidate = `/usr/lib/postgresql/${major}/bin`;
    if (existsSync(join(candidate, "postgres"))) return candidate;
  }
  throw new Error("PostgreSQL server binaries not found; set PG_BIN");
}

const PG_BIN = findPgBin();
const PG_CMD = (name) => join(PG_BIN, name);
const version = run(PG_CMD("postgres"), ["--version"]).stdout.trim();
assert(/\(PostgreSQL\) 16\./.test(version), `expected PostgreSQL 16, found ${version}`);

const baseEnv = { ...process.env };
delete baseEnv.DATABASE_URL;
const noDbEnv = { ...baseEnv };
delete noDbEnv.DATABASE_URL;

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

const tempRoot = mkdtempSync(join(tmpdir(), "atlas-slim-drill-"));
chmodSync(tempRoot, 0o755);
const pgData = join(tempRoot, "pgdata");
const pgSock = join(tempRoot, "pgsock");
const pgLogDir = join(tempRoot, "pglog");
const pgLog = join(pgLogDir, "postgres.log");
const oldSrc = join(tempRoot, "old-src");
const oldPkg = join(tempRoot, "old-pkg");
const newPkg = join(tempRoot, "new-pkg");
const appRoot = join(tempRoot, "app");
const releases = join(appRoot, "releases");
const current = join(appRoot, "current");
const servicePid = join(tempRoot, "service.pid");
const serviceLog = join(tempRoot, "service.log");
const envFile = join(tempRoot, "drill.env");
const binDir = join(tempRoot, "bin");

let pgStarted = false;
const stubChildren = [];
let pgPort = 0;
let appPort = 0;
let stubPort = 0;
let currentDbUrl = "";
let limitedDbUrl = "";
let scratchDbUrl = "";

function cleanup() {
  for (const child of stubChildren) {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
  try {
    if (existsSync(servicePid)) {
      const pid = Number(readFileSync(servicePid, "utf8").trim());
      if (Number.isFinite(pid) && pid > 0) {
        try {
          process.kill(pid, "SIGTERM");
        } catch {
          // ignore
        }
        for (let i = 0; i < 30; i += 1) {
          try {
            process.kill(pid, 0);
          } catch {
            break;
          }
          spawnSync("sleep", ["0.1"]);
        }
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // ignore
        }
      }
      rmSync(servicePid, { force: true });
    }
  } catch {
    // ignore
  }
  if (pgStarted) {
    pgRun("pg_ctl", ["-D", pgData, "-m", "fast", "-w", "stop"], { allowFail: true });
    pgStarted = false;
  }
  if (!KEEP) {
    rmSync(tempRoot, { recursive: true, force: true });
  } else {
    log(`kept temp dir: ${tempRoot}`);
  }
}

function pgRun(binName, args, options = {}) {
  if (process.getuid?.() === 0) {
    return run("runuser", ["-u", "postgres", "--", PG_CMD(binName), ...args], options);
  }
  return run(PG_CMD(binName), args, options);
}

function setupPostgres() {
  mkdirSync(pgData, { mode: 0o700 });
  mkdirSync(pgSock, { mode: 0o700 });
  mkdirSync(pgLogDir, { mode: 0o700 });
  if (process.getuid?.() === 0) {
    const uid = Number(run("id", ["-u", "postgres"]).stdout.trim());
    const gid = Number(run("id", ["-g", "postgres"]).stdout.trim());
    for (const dir of [pgData, pgSock, pgLogDir]) chownSync(dir, uid, gid);
  }
  pgRun(
    "initdb",
    ["-D", pgData, "-U", "atlas_drill", "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--no-locale"],
    { allowFail: false },
  );
  pgRun("pg_ctl", [
    "-D",
    pgData,
    "-l",
    pgLog,
    "-o",
    `-p ${pgPort} -h 127.0.0.1 -k ${pgSock} -c fsync=off -c synchronous_commit=off`,
    "-w",
    "start",
  ]);
  pgStarted = true;
  run(PG_CMD("createdb"), ["-h", "127.0.0.1", "-p", String(pgPort), "-U", "atlas_drill", "atlas_drill"]);
  run(PG_CMD("createdb"), ["-h", "127.0.0.1", "-p", String(pgPort), "-U", "atlas_drill", "atlas_drill_restore"]);
  const psql = (db, sql) =>
    run(PG_CMD("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(pgPort),
      "-U",
      "atlas_drill",
      "-d",
      db,
      "-v",
      "ON_ERROR_STOP=1",
      "-X",
      "-q",
      "-c",
      sql,
    ]);
  psql("atlas_drill", "create role atlas_drill_limited login");
  psql("atlas_drill", "grant connect on database atlas_drill to atlas_drill_limited");
  psql("atlas_drill", "grant usage on schema public to atlas_drill_limited");

  currentDbUrl = `postgresql://atlas_drill@127.0.0.1:${pgPort}/atlas_drill`;
  limitedDbUrl = `postgresql://atlas_drill_limited@127.0.0.1:${pgPort}/atlas_drill`;
  scratchDbUrl = `postgresql://atlas_drill@127.0.0.1:${pgPort}/atlas_drill_restore`;
}

function writeExecutable(path, content) {
  writeFileSync(path, content, { mode: 0o755 });
  chmodSync(path, 0o755);
}

function setupFakeSystemctl() {
  mkdirSync(binDir, { recursive: true, mode: 0o755 });
  writeExecutable(
    join(binDir, "systemctl"),
    `#!/usr/bin/env bash
set -euo pipefail
# Deliberately do not close fd 9 here: the deploy/rollback helper must close
# the flock descriptor for this wrapper so the long-lived server cannot hold it.
if [ "\${1:-}" = "--user" ]; then shift; fi
action="\${1:-}"
service="\${2:-}"
: "\${DRILL_APP_ROOT:?}"
: "\${DRILL_SERVICE_PID_FILE:?}"
: "\${DRILL_SERVICE_LOG:?}"
: "\${DRILL_ENV_FILE:?}"
stop_server() {
  if [ -f "$DRILL_SERVICE_PID_FILE" ]; then
    pid="$(cat "$DRILL_SERVICE_PID_FILE" 2>/dev/null || true)"
    if [ -n "\${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 50); do
        if ! kill -0 "$pid" 2>/dev/null; then break; fi
        sleep 0.1
      done
      kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$DRILL_SERVICE_PID_FILE"
  fi
}
case "$action" in
  restart)
    stop_server
    set -a
    . "$DRILL_ENV_FILE"
    set +a
    cd "$DRILL_APP_ROOT/current"
    nohup node .output/server/index.mjs >> "$DRILL_SERVICE_LOG" 2>&1 < /dev/null &
    echo $! > "$DRILL_SERVICE_PID_FILE"
    ;;
  stop) stop_server ;;
  *) echo "fake systemctl: unsupported action $action for \${service:-}" >&2; exit 2 ;;
esac
`,
  );
}

function writeEnvFile() {
  const content = `NODE_ENV=production
HOST=127.0.0.1
PORT=${appPort}
DATABASE_URL=${currentDbUrl}
BETTER_AUTH_SECRET=drill-only-not-a-real-secret-000000000000000000000000000000
BETTER_AUTH_URL=http://127.0.0.1:${appPort}
ATLAS_PUBLIC_ORIGIN=http://127.0.0.1:${appPort}
BOOTSTRAP_ADMIN_EMAIL=drill-admin@example.invalid
BOOTSTRAP_ADMIN_PASSWORD=drill-admin-fictitious-password
ATLAS_AGENT_TOKEN=atlas_drill_fictitious_agent_token
VITE_AUTH_ENABLED=true
`;
  writeFileSync(envFile, content, { mode: 0o600 });
  chmodSync(envFile, 0o600);
}

function deployEnv(extra = {}) {
  return {
    ...noDbEnv,
    PATH: `${binDir}:${process.env.PATH ?? ""}`,
    ATLAS_SYSTEMCTL: "systemctl --user",
    DRILL_APP_ROOT: appRoot,
    DRILL_SERVICE_PID_FILE: servicePid,
    DRILL_SERVICE_LOG: serviceLog,
    DRILL_ENV_FILE: envFile,
    ...extra,
  };
}

function deployArgs({ pkg, releaseId, healthUrl, env = envFile, extra = [] }) {
  const args = [
    join(REPO, "deploy", "deploy-release.sh"),
    "--package",
    pkg,
    "--releases-dir",
    releases,
    "--release-id",
    releaseId,
    "--current",
    current,
    "--service",
    "contest-atlas-drill",
    "--health-url",
    healthUrl,
    "--health-attempts",
    "16",
    "--health-interval",
    "0.25",
  ];
  if (env) args.push("--env-file", env);
  return [...args, ...extra];
}

function runDeploy(options) {
  return run("bash", deployArgs(options), {
    env: deployEnv(options.runEnv),
    allowFail: Boolean(options.allowFail),
  });
}

function rollbackArgs({ target, healthUrl, env = envFile }) {
  const args = [
    join(REPO, "deploy", "rollback-release.sh"),
    "--releases-dir",
    releases,
    "--to",
    target,
    "--current",
    current,
    "--service",
    "contest-atlas-drill",
    "--health-url",
    healthUrl,
    "--health-attempts",
    "16",
    "--health-interval",
    "0.25",
  ];
  if (env) args.push("--env-file", env);
  return args;
}

function activeTarget() {
  return realpathSync(current);
}

async function fetchHttp(url, options = {}) {
  let response;
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(url, options);
      break;
    } catch (err) {
      lastError = err;
      // A restart swaps the loopback server; one pooled-connection reset is
      // indistinguishable from a real failure until the retry.
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (!response) throw lastError;
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON response
  }
  return { status: response.status, headers: response.headers, text, json };
}

async function healthOk(base) {
  const res = await fetchHttp(`${base}/api/agent/v1/health`);
  return (
    res.status === 200 &&
    res.json?.ok === true &&
    res.json?.data?.status === "ok" &&
    res.json?.data?.service === "contest-atlas-agent" &&
    res.json?.data?.version === "1"
  );
}

function startHealthStub(goodTarget, alwaysFail = false) {
  const script = join(tempRoot, `stub-${stubChildren.length}.mjs`);
  writeFileSync(
    script,
    `import { createServer } from "node:http";
import { realpathSync } from "node:fs";
const current = process.env.STUB_CURRENT;
const good = process.env.STUB_GOOD;
const alwaysFail = process.env.STUB_ALWAYS_FAIL === "1";
const appPort = process.env.STUB_APP_PORT;
createServer(async (req, res) => {
  if (req.url !== "/health") {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "not-found" }));
    return;
  }
  let target = "";
  try { target = realpathSync(current); } catch {}
  if (alwaysFail || target !== good) {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: { code: "unhealthy", message: "not healthy" } }));
    return;
  }
  try {
    const upstream = await fetch(\`http://127.0.0.1:\${appPort}/api/agent/v1/health\`, {
      signal: AbortSignal.timeout(1500),
    });
    const body = await upstream.text();
    res.writeHead(upstream.status, { "content-type": "application/json" });
    res.end(body);
  } catch {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: { code: "unhealthy", message: "server not ready" } }));
  }
}).listen(Number(process.env.STUB_PORT), "127.0.0.1");
`,
  );
  const child = spawn(process.execPath, [script], {
    env: {
      ...noDbEnv,
      STUB_CURRENT: current,
      STUB_GOOD: realpathSync(goodTarget),
      STUB_ALWAYS_FAIL: alwaysFail ? "1" : "0",
      STUB_PORT: String(stubPort),
      STUB_APP_PORT: String(appPort),
    },
    stdio: "ignore",
  });
  stubChildren.push(child);
  return child;
}

async function waitStub() {
  for (let i = 0; i < 50; i += 1) {
    try {
      await fetchHttp(`http://127.0.0.1:${stubPort}/health`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("health stub did not start");
}

function buildPackages() {
  log("building old (12b0459a) and new (HEAD) slim packages");
  const archive = run("git", ["-C", REPO, "archive", OLD_COMMIT], { encoding: null, maxBuffer: 128 * 1024 * 1024 });
  mkdirSync(oldSrc, { recursive: true });
  const untar = spawnSync("tar", ["-x", "-C", oldSrc], { input: archive.stdout, maxBuffer: 128 * 1024 * 1024 });
  if (untar.status !== 0) throw new Error(`git archive extract failed: ${untar.stderr?.toString()}`);
  symlinkSync(join(REPO, "node_modules"), join(oldSrc, "node_modules"), "dir");

  const builder = join(REPO, "scripts", "build-slim-release.mjs");
  run(
    process.execPath,
    [
      builder,
      "--out",
      oldPkg,
      "--repo",
      REPO,
      "--source-ref",
      OLD_COMMIT,
      "--build-dir",
      oldSrc,
      "--node-modules",
      join(REPO, "node_modules"),
      "--run-build",
    ],
    { env: noDbEnv },
  );
  run(
    process.execPath,
    [builder, "--out", newPkg, "--repo", REPO, "--build-dir", REPO, "--run-build"],
    { env: noDbEnv },
  );
  for (const pkg of [oldPkg, newPkg]) {
    const verified = run(process.execPath, [join(REPO, "scripts", "verify-slim-release.mjs"), pkg, "--repo", REPO], {
      env: noDbEnv,
    });
    log(verified.stdout.trim());
    const manifest = JSON.parse(readFileSync(join(pkg, "release.json"), "utf8"));
    const bytes = manifest.files.reduce((sum, file) => sum + file.size, 0);
    assert(bytes < 40 * 1024 * 1024, `package ${pkg} must be < 40 MiB, got ${bytes}`);
  }
}

async function main() {
  log(`temp root ${tempRoot}`);
  log(version);
  pgPort = await freePort();
  appPort = await freePort();
  stubPort = await freePort();

  setupPostgres();
  setupFakeSystemctl();
  writeEnvFile();
  buildPackages();

  const base = `http://127.0.0.1:${appPort}`;
  const healthUrl = `${base}/api/agent/v1/health`;
  const oldTarget = join(releases, "old");
  const new1Target = join(releases, "new-1");
  const new2Target = join(releases, "new-2");

  const req = createRequire(join(REPO, "package.json"));
  const pg = req("pg");
  const sql = async (dbUrl, text, params = []) => {
    const client = new pg.Client({ connectionString: dbUrl });
    await client.connect();
    try {
      return (await client.query(text, params)).rows;
    } finally {
      await client.end();
    }
  };
  const migrationNames = async () =>
    (await sql(currentDbUrl, "select name from _migrations order by name")).map((row) => row.name);

  // 1. Preflight rejects missing DATABASE_URL before any activation.
  log("checking missing DATABASE_URL gate");
  const noDbDeploy = runDeploy({
    pkg: newPkg,
    releaseId: "no-db",
    healthUrl,
    env: null,
    allowFail: true,
  });
  assert(noDbDeploy.status !== 0, "deploy without DATABASE_URL must fail");
  assert(/DATABASE_URL/.test(noDbDeploy.stdout + noDbDeploy.stderr), "missing DATABASE_URL failure should be explicit");
  assert(!existsSync(current), "no active symlink after failed preflight");
  assert(!existsSync(join(releases, "no-db")), "failed preflight should not create a release dir");
  const silentSkip = run(process.execPath, [join(newPkg, "scripts", "migrate.mjs")], { env: noDbEnv });
  assert(/DATABASE_URL not set/.test(silentSkip.stdout), "migrate.mjs without DATABASE_URL silently skips");
  log("PASS missing DATABASE_URL gate / explicit preflight");

  // 1b. Real-directory / broken-link / outside-releases current must be rejected BEFORE verification or migration.
  log("checking current symlink target validation before migration");
  const tableExists = async () =>
    (await sql(currentDbUrl, "select to_regclass('public._migrations')::text as t"))[0].t !== null;
  mkdirSync(current, { recursive: true });
  writeFileSync(join(current, "legacy-sentinel.txt"), "preserve me\n");
  const realCurrentDeploy = runDeploy({
    pkg: oldPkg,
    releaseId: "real-current",
    healthUrl,
    allowFail: true,
  });
  assert(realCurrentDeploy.status !== 0, "deploy with real-directory current must fail");
  assert(/real directory/i.test(realCurrentDeploy.stdout + realCurrentDeploy.stderr), "real-directory rejection should be explicit");
  assert(
    !/verifying package input|preflighting database|running packaged migrations/i.test(
      realCurrentDeploy.stdout + realCurrentDeploy.stderr,
    ),
    "real-directory rejection must happen before package verification/migration",
  );
  assert(lstatSync(current).isDirectory() && !lstatSync(current).isSymbolicLink(), "real current directory untouched");
  assert(readFileSync(join(current, "legacy-sentinel.txt"), "utf8") === "preserve me\n", "real current content untouched");
  assert(!(await tableExists()), "no migration ran on rejected real current");
  rmSync(current, { recursive: true, force: true });

  symlinkSync(join(releases, "missing-target"), current);
  const brokenCurrentDeploy = runDeploy({
    pkg: oldPkg,
    releaseId: "broken-current",
    healthUrl,
    allowFail: true,
  });
  assert(brokenCurrentDeploy.status !== 0, "deploy with broken current symlink must fail");
  assert(/broken symlink/i.test(brokenCurrentDeploy.stdout + brokenCurrentDeploy.stderr), "broken symlink rejection should be explicit");
  assert(!(await tableExists()), "no migration ran on rejected broken symlink");
  assert(lstatSync(current).isSymbolicLink(), "broken symlink left untouched");
  rmSync(current, { force: true });

  const outsideTarget = join(tempRoot, "outside-old-release");
  mkdirSync(outsideTarget, { recursive: true });
  symlinkSync(outsideTarget, current);
  const outsideCurrentDeploy = runDeploy({
    pkg: oldPkg,
    releaseId: "outside-current",
    healthUrl,
    allowFail: true,
  });
  assert(outsideCurrentDeploy.status !== 0, "deploy with current outside releases dir must fail");
  assert(/outside releases directory/i.test(outsideCurrentDeploy.stdout + outsideCurrentDeploy.stderr), "outside current rejection should be explicit");
  assert(!(await tableExists()), "no migration ran on rejected outside current");
  assert(lstatSync(current).isSymbolicLink(), "outside symlink left untouched");
  rmSync(current, { force: true });
  rmSync(outsideTarget, { recursive: true, force: true });
  log("PASS current real-dir/broken/outside target rejected before any migration");

  // 2. Deploy old package on fresh DB (migrations 0001..0012).
  log("deploying old package 12b0459a");
  const oldDeploy = runDeploy({ pkg: oldPkg, releaseId: "old", healthUrl });
  assert(oldDeploy.status === 0, `old deploy failed: ${oldDeploy.stdout}\n${oldDeploy.stderr}`);
  assert(activeTarget() === oldTarget, "current should point at old release");
  assert(await healthOk(base), "old server health should be ok");
  let migrations = await migrationNames();
  assert(migrations.length === 12 && migrations.includes("0012_auth_security.sql"), "old deploy applied 12 migrations");
  assert(!migrations.includes("0013_reminder_delivery_retries.sql"), "0013 not applied yet");

  // 3. Seed fictitious reader/session/calendar/reminder/contest data through old app.
  log("seeding fictitious data via old app + local DB");
  const signup = await fetchHttp(`${base}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({
      email: "drill-reader@example.invalid",
      password: "drill-fictitious-pass-123",
      name: "Drill Reader",
    }),
  });
  assert(signup.status >= 200 && signup.status < 300, `sign-up failed: ${signup.status} ${signup.text}`);
  const setCookies =
    typeof signup.headers.getSetCookie === "function"
      ? signup.headers.getSetCookie()
      : [signup.headers.get("set-cookie") ?? ""];
  const cookie = setCookies
    .map((value) => value.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
  assert(cookie.includes("session_token"), "sign-up should set a session cookie");
  const session = await fetchHttp(`${base}/api/auth/get-session`, {
    headers: { cookie },
  });
  assert(session.status === 200 && session.json?.user?.email === "drill-reader@example.invalid", "old session read failed");
  const userId = session.json.user.id;
  const userKey = "atlas_drill_fictitious_agent_token";
  const boundToken = "atlas_drill_bound_token_not_real";
  const icsToken = "drill-personal-ics-token-not-real";
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  await sql(
    currentDbUrl,
    `insert into admin_api_tokens (id, name, token_prefix, token_hash, scopes, user_id)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      "drill-token",
      "drill",
      "atlas_drill_bound",
      hash(boundToken),
      "contests:read,contests:write,notices:read,reminders:read,feedback:write",
      userId,
    ],
  );
  await sql(
    currentDbUrl,
    `insert into reminder_preferences
       (user_id, enabled, lead_days, favorites_only, email_digest,
        ics_token_hash, ics_token_prefix, ics_token_created_at, updated_at)
     values ($1, true, 14, true, true, $2, 'drill', now(), now())`,
    [userId, hash(icsToken)],
  );
  const contestPayload = {
    slug: "drill-fictitious-2030",
    name_zh: "演练虚构赛事",
    name_en: "Drill Fictitious Contest",
    category: "algorithm",
    audience: "open",
    format: { team: "individual", venue: "online" },
    organizer_zh: "虚构主办",
    organizer_en: "Fictitious Organizer",
    summary_zh: "仅用于本地隔离演练。",
    summary_en: "Local isolated drill only.",
    official_url: "https://example.invalid/drill",
    season: [
      {
        year: 2030,
        phase: "registration",
        start: "2030-01-02",
        end: "2030-01-10",
        note_zh: "虚构报名窗口",
        note_en: "fictitious registration window",
      },
      {
        year: 2030,
        phase: "contest",
        start: "2030-01-20",
        end: "2030-01-20",
        note_zh: "虚构比赛日",
        note_en: "fictitious contest day",
      },
    ],
    popularity: 10,
  };
  const created = await fetchHttp(`${base}/api/agent/v1/contests`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${userKey}` },
    body: JSON.stringify(contestPayload),
  });
  assert(created.status === 201, `old contest create failed: ${created.status} ${created.text}`);
  const favAdded = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${boundToken}` },
    body: JSON.stringify({ slug: "drill-fictitious-2030" }),
  });
  assert(favAdded.status === 201, `old favorite add failed: ${favAdded.status} ${favAdded.text}`);
  const oldIcs = await fetchHttp(`${base}/api/ics?token=${encodeURIComponent(icsToken)}`);
  assert(oldIcs.status === 200 && /BEGIN:VCALENDAR/.test(oldIcs.text), "old personal calendar read failed");
  const oldFavs = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    headers: { authorization: `Bearer ${boundToken}` },
  });
  assert(oldFavs.json?.data?.items?.includes("drill-fictitious-2030"), "old favorites read failed");
  const oldDry = run(
    process.execPath,
    [join(oldPkg, "scripts", "dispatch-reminders.mjs"), "--dry-run", "--today", "2030-01-05", "--lang", "en"],
    { env: { ...noDbEnv, DATABASE_URL: currentDbUrl } },
  );
  assert(/mode=dry-run/.test(oldDry.stdout) && /planned=[1-9]/.test(oldDry.stdout), "old reminder dry-run should plan");
  assert(!/sent=[1-9]/.test(oldDry.stdout), "dry-run must not send");
  assert((await sql(currentDbUrl, "select count(*)::int as n from reminder_deliveries"))[0].n === 0, "dry-run wrote ledger");
  const baselineCounts = {
    users: (await sql(currentDbUrl, 'select count(*)::int as n from "user"'))[0].n,
    sessions: (await sql(currentDbUrl, 'select count(*)::int as n from "session"'))[0].n,
    contests: (await sql(currentDbUrl, "select count(*)::int as n from contests"))[0].n,
    favorites: (await sql(currentDbUrl, "select count(*)::int as n from favorites"))[0].n,
  };
  log(`PASS old deploy + seed (users=${baselineCounts.users} sessions=${baselineCounts.sessions} contests=${baselineCounts.contests} favorites=${baselineCounts.favorites})`);

  // 4. Migration failure gate: limited role can connect/preflight but cannot alter schema.
  log("checking migration failure gate");
  await sql(currentDbUrl, "grant select on all tables in schema public to atlas_drill_limited");
  const limitedEnv = join(tempRoot, "limited.env");
  writeFileSync(
    limitedEnv,
    readFileSync(envFile, "utf8").replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${limitedDbUrl}`),
    { mode: 0o600 },
  );
  const failedMigrate = runDeploy({
    pkg: newPkg,
    releaseId: "new-migrate-fail",
    healthUrl,
    env: limitedEnv,
    allowFail: true,
  });
  assert(failedMigrate.status !== 0, "deploy with failing migration must fail");
  assert(
    /migration failed|post-migration verification failed/i.test(failedMigrate.stdout + failedMigrate.stderr),
    `migration failure should be reported; status=${failedMigrate.status}; stdout=${failedMigrate.stdout}; stderr=${failedMigrate.stderr}`,
  );
  assert(activeTarget() === oldTarget, "failed migration must leave current on old release");
  assert(await healthOk(base), "old server must remain healthy after failed migration");
  assert((await migrationNames()).length === 12, "failed migration must roll back transaction");
  assert(existsSync(join(releases, "new-migrate-fail")), "failed migration candidate should be kept as inactive evidence");
  log("PASS migration failure blocks activation / current unchanged / evidence kept");

  // 5. Upgrade to new package: 0012 -> 0013 applied once, idempotent repeat.
  log("deploying new package (0012 -> 0013)");
  const newDeploy1 = runDeploy({ pkg: newPkg, releaseId: "new-1", healthUrl });
  assert(newDeploy1.status === 0, `new deploy failed: ${newDeploy1.stdout}\n${newDeploy1.stderr}`);
  assert(activeTarget() === new1Target, "current should point at new-1");
  assert(await healthOk(base), "new server health should be ok");
  migrations = await migrationNames();
  assert(migrations.length === 13 && migrations.includes("0013_reminder_delivery_retries.sql"), "0013 applied");
  const columns = await sql(
    currentDbUrl,
    "select column_name from information_schema.columns where table_name = 'reminder_deliveries' order by ordinal_position",
  );
  assert(columns.some((c) => c.column_name === "claim_token") && columns.some((c) => c.column_name === "claimed_at"), "0013 columns present");
  const afterUpgradeCounts = {
    users: (await sql(currentDbUrl, 'select count(*)::int as n from "user"'))[0].n,
    sessions: (await sql(currentDbUrl, 'select count(*)::int as n from "session"'))[0].n,
    contests: (await sql(currentDbUrl, "select count(*)::int as n from contests"))[0].n,
    favorites: (await sql(currentDbUrl, "select count(*)::int as n from favorites"))[0].n,
  };
  assert(JSON.stringify(afterUpgradeCounts) === JSON.stringify(baselineCounts), "upgrade must preserve existing data counts");
  const sessionAfter = await fetchHttp(`${base}/api/auth/get-session`, { headers: { cookie } });
  assert(sessionAfter.status === 200 && sessionAfter.json?.user?.email === "drill-reader@example.invalid", "old session must work on new server");
  const newIcs = await fetchHttp(`${base}/api/ics?token=${encodeURIComponent(icsToken)}`);
  assert(newIcs.status === 200 && /BEGIN:VCALENDAR/.test(newIcs.text), "personal calendar must work on new server");
  const newFavAdd = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${boundToken}` },
    body: JSON.stringify({ slug: "noi" }),
  });
  assert(newFavAdd.status === 201, `new favorite write failed: ${newFavAdd.status} ${newFavAdd.text}`);
  const newDry = run(
    process.execPath,
    [join(newPkg, "scripts", "dispatch-reminders.mjs"), "--dry-run", "--today", "2030-01-05", "--lang", "en"],
    { env: { ...noDbEnv, DATABASE_URL: currentDbUrl } },
  );
  assert(/mode=dry-run/.test(newDry.stdout) && /planned=[1-9]/.test(newDry.stdout), "new reminder dry-run should plan");
  assert(/sent=0/.test(newDry.stdout) && /failed=0/.test(newDry.stdout), "new dry-run must not send/fail");
  assert((await sql(currentDbUrl, "select count(*)::int as n from reminder_deliveries"))[0].n === 0, "new dry-run wrote ledger");
  const repeatMigrate = run(process.execPath, [join(newPkg, "scripts", "migrate.mjs")], {
    env: { ...noDbEnv, DATABASE_URL: currentDbUrl },
  });
  assert(/up to date/.test(repeatMigrate.stdout), "repeat migrate should be a no-op");
  const oldMigrate = run(process.execPath, [join(oldPkg, "scripts", "migrate.mjs")], {
    env: { ...noDbEnv, DATABASE_URL: currentDbUrl },
  });
  assert(/up to date/.test(oldMigrate.stdout), "old package migrate against 0013 should be a no-op");
  assert((await migrationNames()).length === 13, "migration count unchanged after repeat");
  log("PASS 12->13 migration, repeat no-op, session/calendar/data compatibility, new dry-run");

  // 6. Rollback to old: old must read new data and write against 0013 schema.
  log("rolling back to old package against 0013 schema");
  const rollbackOld = run("bash", rollbackArgs({ target: "old", healthUrl }), { env: deployEnv() });
  assert(rollbackOld.status === 0, `rollback to old failed: ${rollbackOld.stdout}\n${rollbackOld.stderr}`);
  assert(activeTarget() === oldTarget, "current should point back to old");
  assert(await healthOk(base), "old server health after rollback");
  assert((await migrationNames()).length === 13, "rollback must not drop 0013 schema");
  const sessionOld = await fetchHttp(`${base}/api/auth/get-session`, { headers: { cookie } });
  assert(sessionOld.status === 200 && sessionOld.json?.user?.email === "drill-reader@example.invalid", "session must survive rollback");
  const oldFavsAfter = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    headers: { authorization: `Bearer ${boundToken}` },
  });
  assert(
    oldFavsAfter.json?.data?.items?.includes("drill-fictitious-2030") &&
      oldFavsAfter.json?.data?.items?.includes("noi"),
    "old release must read favorites written by new release",
  );
  const oldFavAdd2 = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${boundToken}` },
    body: JSON.stringify({ slug: "csp" }),
  });
  assert(oldFavAdd2.status === 201, `old write after rollback failed: ${oldFavAdd2.status} ${oldFavAdd2.text}`);
  const oldIcs2 = await fetchHttp(`${base}/api/ics?token=${encodeURIComponent(icsToken)}`);
  assert(oldIcs2.status === 200 && /BEGIN:VCALENDAR/.test(oldIcs2.text), "calendar after rollback");
  const oldDry2 = run(
    process.execPath,
    [join(oldPkg, "scripts", "dispatch-reminders.mjs"), "--dry-run", "--today", "2030-01-05", "--lang", "en"],
    { env: { ...noDbEnv, DATABASE_URL: currentDbUrl } },
  );
  assert(/mode=dry-run/.test(oldDry2.stdout) && /planned=[1-9]/.test(oldDry2.stdout), "old dispatcher dry-run compatible with 0013");
  log("PASS old rollback read/write compatibility with 0013");

  // 7. Deploy new again (idempotent switch).
  log("re-deploying new package (old -> new again)");
  const newDeploy2 = runDeploy({ pkg: newPkg, releaseId: "new-2", healthUrl });
  assert(newDeploy2.status === 0, `second new deploy failed: ${newDeploy2.stdout}\n${newDeploy2.stderr}`);
  assert(activeTarget() === new2Target, "current should point at new-2");
  assert(await healthOk(base), "new-2 health ok");
  const newFavs2 = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    headers: { authorization: `Bearer ${boundToken}` },
  });
  assert(newFavs2.json?.data?.items?.includes("csp"), "new-2 must read favorite written by old release");
  const newDry2 = run(
    process.execPath,
    [join(newPkg, "scripts", "dispatch-reminders.mjs"), "--dry-run", "--today", "2030-01-05", "--lang", "en"],
    { env: { ...noDbEnv, DATABASE_URL: currentDbUrl } },
  );
  assert(/mode=dry-run/.test(newDry2.stdout) && /planned=[1-9]/.test(newDry2.stdout), "new-2 dry-run works");
  assert((await sql(currentDbUrl, "select count(*)::int as n from reminder_deliveries"))[0].n === 0, "dry-run remains read-only");
  log("PASS re-deploy new / read data written by old");

  // 8. Health-failure deploy triggers automatic atomic rollback.
  log("checking health-failure auto rollback");
  startHealthStub(new2Target);
  await waitStub();
  const stubHealth = `http://127.0.0.1:${stubPort}/health`;
  const failedHealth = runDeploy({
    pkg: newPkg,
    releaseId: "new-unhealthy",
    healthUrl: stubHealth,
    allowFail: true,
  });
  assert(failedHealth.status !== 0, "deploy with unhealthy check must fail");
  assert(/rollback succeeded/i.test(failedHealth.stdout + failedHealth.stderr), "auto rollback should report success");
  assert(activeTarget() === new2Target, "health failure must restore new-2 symlink");
  assert(existsSync(join(releases, "new-unhealthy")), "unhealthy candidate should remain as inactive evidence");
  assert(await healthOk(base), "restored server must be healthy on real endpoint");
  const sessionRestored = await fetchHttp(`${base}/api/auth/get-session`, { headers: { cookie } });
  assert(sessionRestored.status === 200, "session readable after auto rollback");
  const restoredFavWrite = await fetchHttp(`${base}/api/agent/v1/favorites`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${boundToken}` },
    body: JSON.stringify({ slug: "luogu" }),
  });
  assert(restoredFavWrite.status === 201, "restored release should still write");
  log("PASS health failure auto rollback restores previous release");

  // 9. Rollback failure path: unhealthy rollback target restores active release.
  log("checking rollback failure path");
  const failedRollback = run("bash", rollbackArgs({ target: "new-unhealthy", healthUrl: stubHealth }), {
    env: deployEnv(),
    allowFail: true,
  });
  assert(failedRollback.status !== 0, "unhealthy rollback target must fail");
  assert(/restored previous release/i.test(failedRollback.stdout + failedRollback.stderr), "rollback failure should restore previous");
  assert(activeTarget() === new2Target, "failed rollback must keep original active release");
  assert(await healthOk(base), "server healthy after failed rollback restored active");
  const missingRollback = run("bash", rollbackArgs({ target: "does-not-exist", healthUrl }), {
    env: deployEnv(),
    allowFail: true,
  });
  assert(missingRollback.status !== 0, "rollback to missing target must fail");
  assert(activeTarget() === new2Target, "missing rollback target must not switch");
  log("PASS rollback failure path restores active release / missing target rejected");

  // 10. Backup and restore verification into empty scratch DB.
  log("checking backup + restore into empty scratch database");
  const backupFile = join(tempRoot, "atlas-drill-backup.sql.gz");
  const backup = run(
    process.execPath,
    [join(REPO, "deploy", "pg-backup-verify.mjs"), "--package", newPkg, "--backup-file", backupFile],
    {
      env: {
        ...noDbEnv,
        PG_BIN,
        SOURCE_DATABASE_URL: currentDbUrl,
        SCRATCH_DATABASE_URL: scratchDbUrl,
      },
    },
  );
  assert(/OK: backup=/.test(backup.stdout), "backup verify should succeed");
  assert((statSync(backupFile).mode & 0o777) === 0o600, "backup file must be mode 600");
  assert(statSync(backupFile).size > 0, "backup file must not be empty");
  const sameDbFile = join(tempRoot, "should-not-exist.sql.gz");
  const sameDb = run(
    process.execPath,
    [join(REPO, "deploy", "pg-backup-verify.mjs"), "--package", newPkg, "--backup-file", sameDbFile],
    {
      env: {
        ...noDbEnv,
        PG_BIN,
        SOURCE_DATABASE_URL: currentDbUrl,
        SCRATCH_DATABASE_URL: currentDbUrl,
      },
      allowFail: true,
    },
  );
  assert(sameDb.status !== 0 && /same database/i.test(sameDb.stderr), "backup verify must refuse source==scratch");
  assert(!existsSync(sameDbFile), "refused backup verify must not write a backup");
  log("PASS backup/restore verification + same-database guard");

  log("ALL DRILL CHECKS PASSED");
}

main()
  .catch((err) => {
    console.error(`[drill] FAILED: ${err?.message || err}`);
    if (err?.stack) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(() => {
    cleanup();
  });
