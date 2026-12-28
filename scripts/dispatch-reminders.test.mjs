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

it("retries failed mail and webhook deliveries, then treats success as terminal", async () => {
  const sql = await getSql();
  const contestSlug = "rem-contest-retry";
  await insertContest(sql, contestSlug);

  const mailUser = "rem-user-retry-mail";
  const webhookUser = "rem-user-retry-webhook";
  await insertUser(sql, mailUser, "retry-mail@example.test");
  await insertUser(sql, webhookUser, "retry-webhook@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${mailUser}, ${contestSlug})`;
  await sql`insert into favorites (user_id, contest_slug) values (${webhookUser}, ${contestSlug})`;
  await insertPref(sql, mailUser, { emailDigest: true });
  await insertPref(sql, webhookUser, {
    webhookUrl: "https://hooks.example.com/retry-webhook",
    webhookChannel: "generic",
  });

  const mailCalls = [];
  const webhookCalls = [];
  let mailShouldFail = true;
  let webhookShouldFail = true;
  const fakeMail = async (mail) => {
    mailCalls.push(mail);
    return mailShouldFail
      ? { delivered: false, reason: "failed" }
      : { delivered: true, reason: "sent" };
  };
  const fakeFetch = async (url) => {
    webhookCalls.push(url);
    return webhookShouldFail ? { ok: false, status: 503 } : { ok: true, status: 200 };
  };

  const failed = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(mailCalls.filter((mail) => mail.to === "retry-mail@example.test").length, 1);
  assert.equal(webhookCalls.filter((url) => url.includes("retry-webhook")).length, 1);
  assert.ok(failed.failed >= 2);

  const failedRows = await sql`
    select user_id, delivered, error, claim_token
    from reminder_deliveries
    where user_id in (${mailUser}, ${webhookUser})
    order by user_id
  `;
  assert.equal(failedRows.length, 2);
  for (const row of failedRows) {
    assert.equal(row.delivered, false);
    assert.ok(row.error);
    assert.equal(row.claim_token, null);
  }
  assert.equal(failedRows.find((row) => row.user_id === mailUser).error, "failed");
  assert.equal(failedRows.find((row) => row.user_id === webhookUser).error, "http_503");

  mailShouldFail = false;
  webhookShouldFail = false;
  const retried = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(mailCalls.filter((mail) => mail.to === "retry-mail@example.test").length, 2);
  assert.equal(webhookCalls.filter((url) => url.includes("retry-webhook")).length, 2);
  assert.ok(retried.sent >= 2);

  const deliveredRows = await sql`
    select user_id, delivered, error, claim_token
    from reminder_deliveries
    where user_id in (${mailUser}, ${webhookUser})
    order by user_id
  `;
  for (const row of deliveredRows) {
    assert.equal(row.delivered, true);
    assert.equal(row.error, null);
    assert.equal(row.claim_token, null);
  }

  const repeat = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: fakeMail,
    siteUrl: "https://atlas.example",
  });
  assert.equal(mailCalls.filter((mail) => mail.to === "retry-mail@example.test").length, 2);
  assert.equal(webhookCalls.filter((url) => url.includes("retry-webhook")).length, 2);
  assert.ok(repeat.skippedDuplicates >= 2);
  const countRows = await sql`
    select count(*)::int as n from reminder_deliveries
    where user_id in (${mailUser}, ${webhookUser})
  `;
  assert.equal(Number(countRows[0]?.n), 2);
});

it("propagates ledger write failures after a successful send without making the claim immediately retryable", async () => {
  const sql = await getSql();
  const cases = [
    {
      channel: "mail",
      contestSlug: "rem-contest-ledger-mail",
      userId: "rem-user-ledger-mail",
      email: "ledger-mail@example.test",
      target: "ledger-mail@example.test",
      pref: { emailDigest: true },
    },
    {
      channel: "webhook",
      contestSlug: "rem-contest-ledger-webhook",
      userId: "rem-user-ledger-webhook",
      email: "ledger-webhook@example.test",
      target: "https://hooks.example.com/ledger-webhook",
      pref: {
        webhookUrl: "https://hooks.example.com/ledger-webhook",
        webhookChannel: "generic",
      },
    },
  ];

  for (const item of cases) {
    await insertContest(sql, item.contestSlug);
    await insertUser(sql, item.userId, item.email);
    await sql`insert into favorites (user_id, contest_slug) values (${item.userId}, ${item.contestSlug})`;
    await insertPref(sql, item.userId, item.pref);

    let outboundCalls = 0;
    const mockSend = async (arg) => {
      const target = item.channel === "mail" ? arg?.to : arg;
      if (target === item.target) outboundCalls += 1;
      return item.channel === "mail"
        ? { delivered: true, reason: "sent" }
        : { ok: true, status: 200 };
    };
    const makeArgs = (sqlImpl) =>
      item.channel === "mail"
        ? {
            sql: sqlImpl,
            today: TODAY,
            siteUrl: "https://atlas.example",
            sendMailImpl: mockSend,
            fetchImpl: async () => ({ ok: true, status: 200 }),
          }
        : {
            sql: sqlImpl,
            today: TODAY,
            siteUrl: "https://atlas.example",
            fetchImpl: mockSend,
            sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
          };

    let failFinish = true;
    const flakySql = async (strings, ...values) => {
      const text = strings.join("?");
      if (failFinish && /update\s+reminder_deliveries\s+set\s+delivered/i.test(text)) {
        failFinish = false;
        throw new Error("ledger-write-failed");
      }
      return sql(strings, ...values);
    };
    flakySql.query = (text, params) => sql.query(text, params);

    await assert.rejects(() => dispatchReminders(makeArgs(flakySql)), /ledger-write-failed/);
    assert.equal(outboundCalls, 1, `${item.channel}: mocked send happened once`);

    const afterFailure = await sql`
      select delivered, error, claim_token
      from reminder_deliveries
      where user_id = ${item.userId}
    `;
    assert.equal(afterFailure.length, 1);
    assert.equal(afterFailure[0].delivered, false);
    assert.equal(afterFailure[0].error, null, `${item.channel}: ledger error must not become a send error`);
    assert.ok(afterFailure[0].claim_token, `${item.channel}: claim remains in flight`);

    const repeat = await dispatchReminders(makeArgs(sql));
    assert.equal(outboundCalls, 1, `${item.channel}: immediate repeat must skip the fresh claim`);
    assert.ok(repeat.skippedDuplicates >= 1);
    const stillInFlight = await sql`
      select delivered, error, claim_token
      from reminder_deliveries
      where user_id = ${item.userId}
    `;
    assert.equal(stillInFlight[0].delivered, false);
    assert.equal(stillInFlight[0].error, null);
    assert.ok(stillInFlight[0].claim_token);

    await sql`
      update reminder_deliveries
      set claimed_at = now() - interval '1 hour'
      where user_id = ${item.userId}
    `;
    const retried = await dispatchReminders(makeArgs(sql));
    assert.equal(outboundCalls, 2, `${item.channel}: expired claim is retried`);
    assert.ok(retried.sent >= 1);
    const done = await sql`
      select delivered, error, claim_token
      from reminder_deliveries
      where user_id = ${item.userId}
    `;
    assert.equal(done[0].delivered, true);
    assert.equal(done[0].error, null);
    assert.equal(done[0].claim_token, null);
  }
});

it("overlapping dispatches do not send the same fresh in-flight claim twice", async () => {
  const sql = await getSql();
  const contestSlug = "rem-contest-overlap";
  const userId = "rem-user-overlap";
  await insertContest(sql, contestSlug);
  await insertUser(sql, userId, "overlap@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${userId}, ${contestSlug})`;
  await insertPref(sql, userId, {
    webhookUrl: "https://hooks.example.com/overlap",
    webhookChannel: "generic",
  });

  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let markStarted;
  const firstStarted = new Promise((resolve) => {
    markStarted = resolve;
  });
  const fetchCalls = [];
  const fakeFetch = async () => {
    fetchCalls.push(1);
    if (fetchCalls.length === 1) {
      markStarted();
      await firstGate;
    }
    return { ok: true, status: 200 };
  };

  const firstRun = dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
    siteUrl: "https://atlas.example",
  });
  await firstStarted;

  const secondRun = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
    siteUrl: "https://atlas.example",
  });
  assert.equal(fetchCalls.length, 1, "second run must not send while the first claim is in flight");
  assert.ok(secondRun.skippedDuplicates >= 1);

  releaseFirst();
  const firstStats = await firstRun;
  assert.equal(fetchCalls.length, 1, "the deadline must be sent exactly once");
  assert.ok(firstStats.sent >= 1);

  const rows = await sql`
    select delivered, error, claim_token from reminder_deliveries where user_id = ${userId}
  `;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].delivered, true);
  assert.equal(rows[0].error, null);
  assert.equal(rows[0].claim_token, null);
});

it("reclaims an expired claim and rejects a stale finish write", async () => {
  const sql = await getSql();
  const contestSlug = "rem-contest-stale";
  const userId = "rem-user-stale";
  await insertContest(sql, contestSlug);
  await insertUser(sql, userId, "stale@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${userId}, ${contestSlug})`;
  await insertPref(sql, userId, {
    webhookUrl: "https://hooks.example.com/stale",
    webhookChannel: "generic",
  });

  let releaseOld;
  const oldGate = new Promise((resolve) => {
    releaseOld = resolve;
  });
  let markOldStarted;
  const oldStarted = new Promise((resolve) => {
    markOldStarted = resolve;
  });
  const fetchCalls = [];
  const fakeFetch = async () => {
    fetchCalls.push(1);
    if (fetchCalls.length === 1) {
      markOldStarted();
      await oldGate;
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    }
    return { ok: true, status: 200 };
  };

  const oldRun = dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
    siteUrl: "https://atlas.example",
  });
  await oldStarted;

  await sql`
    update reminder_deliveries
    set claimed_at = now() - interval '1 hour'
    where user_id = ${userId}
  `;

  const retryStats = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
    siteUrl: "https://atlas.example",
  });
  assert.equal(fetchCalls.length, 2, "expired claim must be reclaimed");
  assert.ok(retryStats.sent >= 1);

  releaseOld();
  await oldRun;

  const rows = await sql`
    select delivered, error, claim_token from reminder_deliveries where user_id = ${userId}
  `;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].delivered, true, "stale failure must not overwrite the newer success");
  assert.equal(rows[0].error, null);
  assert.equal(rows[0].claim_token, null);
});

it("recovers legacy failed rows and stale legacy in-flight rows", async () => {
  const sql = await getSql();
  const contestSlug = "rem-contest-legacy";
  const failedUser = "rem-user-legacy-failed";
  const inFlightUser = "rem-user-legacy-inflight";
  await insertContest(sql, contestSlug);
  await insertUser(sql, failedUser, "legacy-failed@example.test");
  await insertUser(sql, inFlightUser, "legacy-inflight@example.test");
  await sql`insert into favorites (user_id, contest_slug) values (${failedUser}, ${contestSlug})`;
  await sql`insert into favorites (user_id, contest_slug) values (${inFlightUser}, ${contestSlug})`;
  await insertPref(sql, failedUser, {
    webhookUrl: "https://hooks.example.com/legacy-failed",
    webhookChannel: "generic",
  });
  await insertPref(sql, inFlightUser, {
    webhookUrl: "https://hooks.example.com/legacy-inflight",
    webhookChannel: "generic",
  });

  await sql`
    insert into reminder_deliveries
      (user_id, contest_slug, phase_key, target_date, channel, delivered, error)
    values
      (${failedUser}, ${contestSlug}, 'registration', '2026-10-05'::date, 'generic', false, 'timeout')
  `;
  await sql`
    insert into reminder_deliveries
      (user_id, contest_slug, phase_key, target_date, channel, delivered, error, created_at)
    values
      (${inFlightUser}, ${contestSlug}, 'registration', '2026-10-05'::date, 'generic', false, null, now())
  `;

  const fetchCalls = [];
  const fakeFetch = async (url) => {
    fetchCalls.push(url);
    return { ok: true, status: 200 };
  };

  const first = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
    siteUrl: "https://atlas.example",
  });
  assert.ok(first.sent >= 1);
  assert.equal(fetchCalls.filter((url) => url.includes("legacy-failed")).length, 1);
  assert.equal(
    fetchCalls.filter((url) => url.includes("legacy-inflight")).length,
    0,
    "fresh legacy in-flight row must not be reclaimed",
  );
  const failedRows = await sql`
    select delivered, error from reminder_deliveries where user_id = ${failedUser}
  `;
  assert.equal(failedRows[0].delivered, true);
  assert.equal(failedRows[0].error, null);
  const stillInFlight = await sql`
    select delivered, error, claim_token from reminder_deliveries where user_id = ${inFlightUser}
  `;
  assert.equal(stillInFlight[0].delivered, false);
  assert.equal(stillInFlight[0].claim_token, null);

  await sql`
    update reminder_deliveries
    set created_at = now() - interval '1 hour'
    where user_id = ${inFlightUser}
  `;
  const second = await dispatchReminders({
    sql,
    today: TODAY,
    fetchImpl: fakeFetch,
    sendMailImpl: async () => ({ delivered: true, reason: "sent" }),
    siteUrl: "https://atlas.example",
  });
  assert.ok(second.sent >= 1);
  assert.equal(fetchCalls.filter((url) => url.includes("legacy-inflight")).length, 1);
  const recovered = await sql`
    select delivered, error from reminder_deliveries where user_id = ${inFlightUser}
  `;
  assert.equal(recovered[0].delivered, true);
  assert.equal(recovered[0].error, null);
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
