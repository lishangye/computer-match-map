import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import { getSql } from "../tests/helpers/db-shim.mjs";
import { dispatchReminders, formatStats, parseArgs } from "./dispatch-reminders.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TODAY = "2026-10-01";

function contestPayload(slug) {
  return {
    id: slug,
    slug,
    name_zh: "提醒测试赛",
    name_en: "Reminder Test Contest",
    short_zh: "提醒赛",
    short_en: "Reminder",
    category: "algorithm",
    audience: "college",
    format: { team: "individual", venue: "online" },
    organizer_zh: "测试主办",
    organizer_en: "Test Organizer",
    summary_zh: "测试摘要",
    summary_en: "Test summary",
    rules_zh: "",
    rules_en: "",
    focus_zh: "",
    focus_en: "",
    awards_zh: "",
    awards_en: "",
    weight_zh: "",
    weight_en: "",
    official_url: "https://example.com/",
    extra_links: [],
    sites_zh: [],
    sites_en: [],
    season: [
      {
        year: 2026,
        phase: "registration",
        start: "2026-09-01",
        end: "2026-10-05",
        note_zh: "测试报名窗口",
        note_en: "Test sign-up window",
      },
    ],
    periodic: false,
    featured: false,
    popularity: 50,
    tags: [],
  };
}

async function insertUser(sql, userId, email) {
  await sql`
    insert into "user" (id, name, email, "emailVerified")
    values (${userId}, ${userId}, ${email}, true)
  `;
}

async function insertContest(sql, slug) {
  const payload = contestPayload(slug);
  await sql`
    insert into contests (id, slug, category, audience, payload, popularity)
    values (${payload.id}, ${payload.slug}, ${payload.category}, ${payload.audience}, ${JSON.stringify(payload)}::jsonb, ${payload.popularity})
  `;
}

async function insertPref(sql, userId, pref) {
  await sql`
    insert into reminder_preferences
      (user_id, enabled, lead_days, favorites_only, email_digest, webhook_url, webhook_channel)
    values
      (${userId}, ${pref.enabled ?? true}, ${pref.leadDays ?? 14}, ${pref.favoritesOnly ?? true},
       ${pref.emailDigest ?? false}, ${pref.webhookUrl ?? null}, ${pref.webhookChannel ?? "generic"})
  `;
}

it("dry-run plans without writing or calling channels, and webhook dispatch is idempotent", async () => {
  const sql = await getSql();
  const contestSlug = "rem-contest-webhook";
  await insertContest(sql, contestSlug);

  const webhookUser = "rem-user-webhook";
  await insertUser(sql, webhookUser, "webhook@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${webhookUser}, ${contestSlug})`;
  await insertPref(sql, webhookUser, {
    webhookUrl: "https://hooks.example.com/atlas?secret=not-printed",
    webhookChannel: "generic",
  });

  const fetches = [];
  const mails = [];
  const fakeFetch = async (url, init) => {
    fetches.push({ url, init });
    return { ok: true, status: 200 };
  };
  const fakeMail = async (mail) => {
    mails.push(mail);
    return { delivered: true, reason: "sent" };
  };

  // 1. Dry run: no request, no mail, no ledger writes.
  const dry = await dispatchReminders({
    sql,
    today: TODAY,
    dryRun: true,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(dry.dryRun, true);
  assert.equal(fetches.length, 0);
  assert.equal(mails.length, 0);
  assert.ok(dry.planned >= 1, `planned=${dry.planned}`);
  assert.ok(dry.plannedMessages >= 1);
  assert.equal(dry.sent, 0);
  const afterDry = await sql`select count(*)::int as n from reminder_deliveries`;
  assert.equal(Number(afterDry[0]?.n ?? 0), 0, "dry-run must not write reminder_deliveries");
  const dryOutput = formatStats(dry);
  assert.match(dryOutput, /mode=dry-run/);
  assert.equal(/https?:\/\/|secret|token/i.test(dryOutput), false, "dry-run output must not leak URLs or secrets");

  // 2. First real dispatch claims and sends once.
  const first = await dispatchReminders({
    sql,
    today: TODAY,
    dryRun: false,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(fetches.length, 1, "one webhook request");
  assert.equal(fetches[0].url, "https://hooks.example.com/atlas?secret=not-printed");
  assert.equal(fetches[0].init.method, "POST");
  const sentBody = JSON.parse(fetches[0].init.body);
  assert.equal(sentBody.event, "contest_atlas.reminders");
  assert.equal(sentBody.reminders[0].slug, contestSlug);
  assert.equal(sentBody.reminders[0].date, "2026-10-05");
  assert.equal(first.sent, 1);
  const rows = await sql`
    select user_id, contest_slug, phase_key, target_date::text as target_date, channel, delivered, error
    from reminder_deliveries
    where user_id = ${webhookUser}
  `;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].contest_slug, contestSlug);
  assert.equal(rows[0].phase_key, "registration");
  assert.equal(rows[0].target_date, "2026-10-05");
  assert.equal(rows[0].channel, "generic");
  assert.equal(rows[0].delivered, true);

  // 3. Re-run is a no-op: the ledger's unique key blocks a duplicate send.
  const second = await dispatchReminders({
    sql,
    today: TODAY,
    dryRun: false,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(fetches.length, 1, "must not send the same deadline twice");
  assert.equal(second.sent, 0);
  assert.ok(second.skippedDuplicates >= 1);
  const rowsAfter = await sql`select count(*)::int as n from reminder_deliveries where user_id = ${webhookUser}`;
  assert.equal(Number(rowsAfter[0]?.n ?? 0), 1);

  // 4. Mail channel is also deduplicated independently of the webhook channel.
  const mailUser = "rem-user-mail";
  await insertUser(sql, mailUser, "mail@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${mailUser}, ${contestSlug})`;
  await insertPref(sql, mailUser, { emailDigest: true });
  const mailFirst = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "mail@example.test");
  // The default reminder language is English.
  assert.match(mails[0].subject, /1 upcoming sign-up and starts/);
  assert.match(mails[0].text, /Reminder Test Contest/);
  assert.equal(mailFirst.sent, 1);
  const mailRows = await sql`
    select channel, delivered from reminder_deliveries where user_id = ${mailUser}
  `;
  assert.deepEqual(mailRows.map((row) => row.channel), ["mail"]);
  assert.equal(mailRows[0].delivered, true);

  const mailSecond = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(mails.length, 1, "mail digest must not repeat");
  assert.equal(mailSecond.sent, 0);
});

it("rejects loopback/private/metadata webhook URLs before claiming or fetching", async () => {
  const sql = await getSql();
  const contestSlug = "rem-contest-ssrf";
  await insertContest(sql, contestSlug);

  const userId = "rem-user-ssrf";
  await insertUser(sql, userId, "ssrf@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${userId}, ${contestSlug})`;
  await insertPref(sql, userId, {
    webhookUrl: "http://127.0.0.1:9000/hook",
    webhookChannel: "generic",
  });

  let fetchCalls = 0;
  const fakeFetch = async () => {
    fetchCalls += 1;
    return { ok: true, status: 200 };
  };

  const loopback = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
  });
  assert.equal(fetchCalls, 0, "loopback must be refused before fetch");
  assert.ok(loopback.rejected >= 1);
  const noRows = await sql`select count(*)::int as n from reminder_deliveries where user_id = ${userId}`;
  assert.equal(Number(noRows[0]?.n ?? 0), 0, "rejected target must not be marked delivered");

  await sql`
    update reminder_preferences
    set webhook_url = ${"https://169.254.169.254/latest/meta-data/"}
    where user_id = ${userId}
  `;
  const metadata = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
  });
  assert.equal(fetchCalls, 0, "cloud metadata must be refused before fetch");
  assert.ok(metadata.rejected >= 1);
  const stillNoRows = await sql`select count(*)::int as n from reminder_deliveries where user_id = ${userId}`;
  assert.equal(Number(stillNoRows[0]?.n ?? 0), 0);
});

it("parseArgs rejects unknown options, positional arguments, missing values, and invalid values", () => {
  assert.throws(() => parseArgs(["--dryrun"]), /Unknown option: --dryrun/);
  assert.throws(() => parseArgs(["unexpected"]), /Unexpected positional argument: unexpected/);
  assert.throws(() => parseArgs(["--today"]), /--today requires a value/);
  assert.throws(() => parseArgs(["--today", "--lang=en"]), /--today requires a value/);
  assert.throws(() => parseArgs(["--lang"]), /--lang requires a value/);
  assert.throws(() => parseArgs(["--site-url"]), /--site-url requires a value/);
  assert.throws(() => parseArgs(["--site-url", "--dry-run"]), /--site-url requires a value/);
  for (const badDate of ["2026-1-1", "2026-02-30", "2026-13-01"]) {
    assert.throws(() => parseArgs([`--today=${badDate}`]), /--today must be a real calendar date/);
    assert.throws(() => parseArgs(["--today", badDate]), /--today must be a real calendar date/);
  }
  assert.throws(() => parseArgs(["--lang=fr"]), /--lang must be one of zh or en/);
  assert.throws(() => parseArgs(["--lang", "fr"]), /--lang must be one of zh or en/);
  assert.throws(() => parseArgs(["--site-url=not-a-url"]), /--site-url must be a valid http\(s\) URL/);
  assert.throws(() => parseArgs(["--site-url=ftp://example.com"]), /--site-url must use http or https/);
  assert.throws(() => parseArgs(["--site-url="]), /--site-url requires a non-empty http\(s\) URL/);
});

it("parseArgs accepts valid options while the CLI rejects invalid flags with exit code 2", () => {
  assert.deepEqual(parseArgs([]), {
    dryRun: false,
    today: undefined,
    lang: "en",
    siteUrl: undefined,
  });
  assert.deepEqual(parseArgs(["--dry-run", "--today=2026-10-01", "--lang=en"]), {
    dryRun: true,
    today: "2026-10-01",
    lang: "en",
    siteUrl: undefined,
  });
  assert.deepEqual(
    parseArgs([
      "--dry-run",
      "--today=2026-12-26",
      "--lang=en",
      "--site-url=https://atlas.ztyrlsy.site",
    ]),
    {
      dryRun: true,
      today: "2026-12-26",
      lang: "en",
      siteUrl: "https://atlas.ztyrlsy.site",
    },
  );
  assert.deepEqual(
    parseArgs(["--today", "2026-12-26", "--lang", "zh", "--site-url", "http://example.test"]),
    {
      dryRun: false,
      today: "2026-12-26",
      lang: "zh",
      siteUrl: "http://example.test",
    },
  );

  const cli = spawnSync(
    process.execPath,
    ["scripts/dispatch-reminders.mjs", "--dry-run", "--today=2026-10-01"],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: "" },
      timeout: 30000,
    },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /mode=dry-run/);
  assert.equal(/https?:\/\//.test(`${cli.stdout}${cli.stderr}`), false, "output must not print a URL");

  const badCli = spawnSync(process.execPath, ["scripts/dispatch-reminders.mjs", "--dryrun"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: "" },
    timeout: 30000,
  });
  assert.equal(badCli.status, 2, badCli.stderr);
  assert.match(badCli.stderr, /Unknown option: --dryrun/);
  assert.match(badCli.stderr, /Usage:/);
  assert.equal(badCli.stdout.trim(), "", "invalid flags must not run dispatch");
});
