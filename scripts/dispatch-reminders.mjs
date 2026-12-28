#!/usr/bin/env node
/**
 * Scheduled DDL reminder dispatcher.
 *
 * Run by `contest-atlas-reminders.timer` (or any cron / scheduler):
 *
 *   node scripts/dispatch-reminders.mjs
 *   node scripts/dispatch-reminders.mjs --dry-run
 *
 * What it does, per user with reminders enabled and a configured channel:
 *   1. Reads their saved contests and preferences.
 *   2. Reuses `upcomingReminders` to compute deadlines inside `lead_days`.
 *   3. Claims each (user, contest, phase, target_date, channel) row in
 *      `reminder_deliveries` before sending. Delivered rows are terminal, failed
 *      rows retry on the next run, and a fresh in-flight claim dedupes
 *      repeated/concurrent attempts; only the matching claim token may finish
 *      that row. A crash or unknown provider outcome before the ledger write
 *      leaves an in-flight claim that becomes retryable after its lease expires.
 *      There is no provider-level exactly-once guarantee, so that window can
 *      result in a duplicate delivery.
 *   4. Sends one mail digest and/or one webhook message per user/channel.
 *      Reader-supplied webhook URLs are re-validated with the strict reminder
 *      SSRF rule immediately before every request.
 *
 * `--dry-run` performs reads + planning only: no fetch, no mail, no DB writes.
 * Output is counts only — never tokens, hashes, credentials, or full webhook
 * URLs (a Telegram bot URL contains its bot token in the path).
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { contests as seedContests } from "../src/data/contests.ts";
import { publicContests, todayISO } from "../src/lib/contest.ts";
import { MAX_REMINDERS, upcomingReminders } from "../src/lib/reminders.ts";
import {
  ReminderChannelError,
  buildReminderChannelRequest,
  normalizeWebhookChannel,
  validateReminderWebhook,
} from "../src/lib/reminder-channels.ts";
import { sendMail as defaultSendMail } from "../src/lib/auth/mailer.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const OID_INT8 = 20;
const OID_DATE = 1082;
const OID_INTERVAL = 1186;

// Longer than the 8s outbound send timeout in mailer.ts / fetch below, so a
// live attempt is never reclaimed while it is still running. A crashed run's
// row becomes reclaimable after this window.
const CLAIM_LEASE_SECONDS = 600;

function toSql(run) {
  const sql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run(text, values);
  };
  sql.query = (text, params = []) => run(text, params);
  return sql;
}

/** Database handle: `pg` when DATABASE_URL is set, in-memory PGLite otherwise. */
export async function openSql(env = process.env) {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (databaseUrl) {
    const { Pool, types } = await import("pg");
    types.setTypeParser(OID_INT8, Number);
    types.setTypeParser(OID_DATE, (value) => value);
    types.setTypeParser(OID_INTERVAL, (value) => value);
    const pool = new Pool({ connectionString: databaseUrl, max: 1 });
    return {
      sql: toSql(async (text, params) => (await pool.query(text, params)).rows),
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite({
    parsers: {
      [OID_INT8]: Number,
      [OID_DATE]: (value) => value,
      [OID_INTERVAL]: (value) => value,
    },
  });
  await pg.waitReady;
  const migrationsDir = join(ROOT, "migrations");
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of files) {
    await pg.exec(readFileSync(join(migrationsDir, name), "utf8"));
  }
  return {
    sql: toSql(async (text, params) => (await pg.query(text, params)).rows),
    close: () => pg.close(),
  };
}

export class CliArgsError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliArgsError";
  }
}

const STRICT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isStrictCalendarDate(value) {
  if (typeof value !== "string" || !STRICT_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function validateToday(value) {
  if (!isStrictCalendarDate(value)) {
    throw new CliArgsError(`--today must be a real calendar date in YYYY-MM-DD format: ${JSON.stringify(value)}`);
  }
  return value;
}

function validateLang(value) {
  if (value !== "zh" && value !== "en") {
    throw new CliArgsError(`--lang must be one of zh or en: ${JSON.stringify(value)}`);
  }
  return value;
}

function validateSiteUrl(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new CliArgsError("--site-url requires a non-empty http(s) URL");
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new CliArgsError(`--site-url must be a valid http(s) URL: ${JSON.stringify(value)}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new CliArgsError(`--site-url must use http or https: ${JSON.stringify(value)}`);
  }
  return value;
}

function requireValue(argv, index, option) {
  const value = argv[index + 1];
  if (value === undefined || value === "" || value.startsWith("-")) {
    throw new CliArgsError(`${option} requires a value`);
  }
  return value;
}

export function parseArgs(argv) {
  const args = { dryRun: false, today: undefined, lang: "en", siteUrl: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--today") {
      args.today = validateToday(requireValue(argv, i, "--today"));
      i += 1;
    } else if (arg.startsWith("--today=")) {
      args.today = validateToday(arg.slice("--today=".length));
    } else if (arg === "--lang") {
      args.lang = validateLang(requireValue(argv, i, "--lang"));
      i += 1;
    } else if (arg.startsWith("--lang=")) {
      args.lang = validateLang(arg.slice("--lang=".length));
    } else if (arg === "--site-url") {
      args.siteUrl = validateSiteUrl(requireValue(argv, i, "--site-url"));
      i += 1;
    } else if (arg.startsWith("--site-url=")) {
      args.siteUrl = validateSiteUrl(arg.slice("--site-url=".length));
    } else if (arg.startsWith("-")) {
      throw new CliArgsError(`Unknown option: ${arg}`);
    } else {
      throw new CliArgsError(`Unexpected positional argument: ${arg}`);
    }
  }
  return args;
}

function usage() {
  return [
    "Usage:",
    "  node scripts/dispatch-reminders.mjs [--dry-run] [--today YYYY-MM-DD] [--lang zh|en] [--site-url URL]",
  ].join("\n");
}

function parseContestRow(row) {
  let payload = row.payload;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  if (!payload || typeof payload !== "object") return null;
  const contest = { ...payload };
  if (!contest.slug) contest.slug = row.slug;
  if (row.updated_at && !contest.updatedAt) contest.updatedAt = String(row.updated_at);
  if (row.verified_at && !contest.verifiedAt) contest.verifiedAt = String(row.verified_at);
  return contest;
}

async function loadCatalog(sql) {
  const rows = await sql`
    select slug, payload, updated_at::text as updated_at, verified_at::text as verified_at
    from contests
    where hidden = false
    order by popularity desc, slug asc
  `;
  if (rows.length === 0) return [...seedContests];
  return rows.map(parseContestRow).filter(Boolean);
}

function keyOf(reminder) {
  return `${reminder.slug}|${reminder.phase}|${reminder.date}`;
}

async function claimDelivery(sql, userId, reminder, channel) {
  const claimToken = randomUUID();
  const rows = await sql`
    insert into reminder_deliveries
      (user_id, contest_slug, phase_key, target_date, channel, delivered, error, claim_token, claimed_at)
    values
      (${userId}, ${reminder.slug}, ${reminder.phase}, ${reminder.date}::date, ${channel},
       ${false}, ${null}, ${claimToken}, now())
    on conflict (user_id, contest_slug, phase_key, target_date, channel) do update
    set delivered = false,
        error = null,
        claim_token = excluded.claim_token,
        claimed_at = now()
    where reminder_deliveries.delivered = false
      and (
        reminder_deliveries.error is not null
        or coalesce(reminder_deliveries.claimed_at, reminder_deliveries.created_at)
           < now() - (${CLAIM_LEASE_SECONDS}::int * interval '1 second')
      )
    returning id
  `;
  return rows[0] ? { id: Number(rows[0].id), claimToken } : null;
}

async function finishDelivery(sql, claims, delivered, error) {
  if (claims.length === 0) return 0;
  const errorText = delivered ? null : error ? String(error).slice(0, 300) : "failed";
  let written = 0;
  for (const claim of claims) {
    const rows = await sql`
      update reminder_deliveries
      set delivered = ${delivered},
          error = ${errorText},
          claim_token = null
      where id = ${claim.id}
        and claim_token = ${claim.claimToken}
        and delivered = false
      returning id
    `;
    written += rows.length;
  }
  return written;
}

async function existingDeliveryKeys(sql, userId, channel) {
  const rows = await sql`
    select contest_slug, phase_key, target_date::text as target_date
    from reminder_deliveries
    where user_id = ${userId}
      and channel = ${channel}
      and (
        delivered = true
        or (
          delivered = false
          and error is null
          and coalesce(claimed_at, created_at)
              >= now() - (${CLAIM_LEASE_SECONDS}::int * interval '1 second')
        )
      )
  `;
  return new Set(rows.map((row) => `${row.contest_slug}|${row.phase_key}|${row.target_date}`));
}

/**
 * Pure-ish orchestration over an injected `sql` / `fetchImpl` / `sendMailImpl`
 * so the Node test suite can drive real idempotency against PGLite.
 */
export async function dispatchReminders(options) {
  const {
    sql,
    today = todayISO(),
    lang = "en",
    siteUrl = (process.env.ATLAS_PUBLIC_ORIGIN ?? "").trim() || "http://localhost:8080",
    dryRun = false,
    fetchImpl = globalThis.fetch,
    sendMailImpl = defaultSendMail,
    catalog: providedCatalog,
    log = () => undefined,
  } = options ?? {};
  if (!sql) throw new Error("dispatchReminders requires a sql handle");

  const stats = {
    dryRun,
    today,
    usersScanned: 0,
    usersWithDeadlines: 0,
    remindersConsidered: 0,
    planned: 0,
    plannedMessages: 0,
    sent: 0,
    messagesSent: 0,
    skippedDuplicates: 0,
    rejected: 0,
    failed: 0,
  };

  const catalog = publicContests(
    providedCatalog ?? (await loadCatalog(sql)),
    today,
  );

  const users = await sql`
    select u.id as user_id, u.email,
           rp.enabled, rp.lead_days, rp.favorites_only, rp.email_digest,
           rp.webhook_url, rp.webhook_channel, rp.telegram_chat_id
    from reminder_preferences rp
    join "user" u on u.id = rp.user_id
    where rp.enabled = true
      and (
        rp.email_digest = true
        or nullif(btrim(coalesce(rp.webhook_url, '')), '') is not null
      )
    order by u.id
  `;

  for (const user of users) {
    stats.usersScanned += 1;
    const favRows = await sql`select contest_slug from favorites where user_id = ${user.user_id}`;
    const favoriteSlugs = favRows.map((row) => row.contest_slug);
    const reminders = upcomingReminders(catalog, {
      today,
      leadDays: Number(user.lead_days) || 14,
      favoriteSlugs,
      favoritesOnly: Boolean(user.favorites_only),
      limit: MAX_REMINDERS,
    });
    if (reminders.length === 0) continue;
    stats.usersWithDeadlines += 1;
    stats.remindersConsidered += reminders.length;

    const webhookUrl = String(user.webhook_url ?? "").trim();
    const webhookChannel = normalizeWebhookChannel(user.webhook_channel);
    const channels = [];
    if (Boolean(user.email_digest) && typeof user.email === "string" && user.email.trim()) {
      channels.push("mail");
    }
    if (webhookUrl) channels.push(webhookChannel);

    for (const channel of channels) {
      const existing = await existingDeliveryKeys(sql, user.user_id, channel);
      const pending = reminders.filter((reminder) => !existing.has(keyOf(reminder)));
      stats.skippedDuplicates += reminders.length - pending.length;
      if (pending.length === 0) continue;

      // Validate before claiming; an invalid target must stay fixable and must
      // never create a delivery row that makes the reader look "already told".
      try {
        buildReminderChannelRequest({
          channel,
          reminders: pending,
          lang,
          siteUrl,
          email: user.email,
          webhookUrl,
          telegramChatId: user.telegram_chat_id,
        });
      } catch (err) {
        stats.rejected += pending.length;
        if (err instanceof ReminderChannelError) {
          log(`[reminders] rejected channel=${channel} reason=${err.code}`);
        } else {
          log(`[reminders] rejected channel=${channel} reason=invalid-config`);
        }
        continue;
      }

      if (dryRun) {
        stats.planned += pending.length;
        stats.plannedMessages += 1;
        continue;
      }

      // Claim atomically before sending. A concurrent run that loses the race
      // gets no claim and sends nothing. Failed rows and expired in-flight
      // leases are reclaimed; delivered rows stay terminal.
      const claimed = [];
      for (const reminder of pending) {
        const claim = await claimDelivery(sql, user.user_id, reminder, channel);
        if (claim !== null) claimed.push({ reminder, ...claim });
        else stats.skippedDuplicates += 1;
      }
      if (claimed.length === 0) continue;

      const claims = claimed.map((item) => ({ id: item.id, claimToken: item.claimToken }));
      const claimedReminders = claimed.map((item) => item.reminder);
      let request;
      try {
        request = buildReminderChannelRequest({
          channel,
          reminders: claimedReminders,
          lang,
          siteUrl,
          email: user.email,
          webhookUrl,
          telegramChatId: user.telegram_chat_id,
        });
      } catch (err) {
        const reason = err instanceof ReminderChannelError ? err.code : "invalid-config";
        await finishDelivery(sql, claims, false, reason);
        stats.failed += claimedReminders.length;
        continue;
      }
      if (!request) {
        await finishDelivery(sql, claims, false, "empty");
        continue;
      }

      if (request.channel === "mail") {
        let result;
        try {
          result = await sendMailImpl(request.mail);
        } catch (err) {
          await finishDelivery(sql, claims, false, err instanceof Error ? err.name : "send-error");
          stats.failed += claimedReminders.length;
          continue;
        }
        // Finish writes are deliberately outside the provider try/catch: if the
        // provider succeeded but this ledger write fails, propagate the DB error
        // and leave the fresh in-flight claim for lease-based recovery. Never
        // turn an unknown/recorded outcome into a known retryable send failure.
        const ok = Boolean(result?.delivered);
        await finishDelivery(sql, claims, ok, ok ? null : result?.reason ?? "failed");
        if (ok) {
          stats.sent += claimedReminders.length;
          stats.messagesSent += 1;
        } else {
          stats.failed += claimedReminders.length;
        }
        continue;
      }

      // Re-check strictly before fetch (claim-to-send window included).
      const check = validateReminderWebhook(request.request.url);
      if (!check.ok) {
        await finishDelivery(sql, claims, false, "rejected-webhook");
        stats.rejected += claimedReminders.length;
        continue;
      }
      let response;
      try {
        response = await fetchImpl(request.request.url, {
          method: request.request.method,
          headers: request.request.headers,
          body: request.request.body,
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        });
      } catch (err) {
        // Store only a stable class, never a raw error string that might embed
        // the target URL (Telegram bot URLs carry their token in the path).
        const reason = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network-error";
        await finishDelivery(sql, claims, false, reason);
        stats.failed += claimedReminders.length;
        continue;
      }
      // Same separation as mail: a successful response followed by a ledger
      // failure must propagate, not be relabeled as an outbound failure.
      const status = typeof response?.status === "number" ? response.status : 0;
      const ok = Boolean(response?.ok);
      await finishDelivery(sql, claims, ok, ok ? null : `http_${status}`);
      if (ok) {
        stats.sent += claimedReminders.length;
        stats.messagesSent += 1;
      } else {
        stats.failed += claimedReminders.length;
      }
    }
  }

  return stats;
}

export function formatStats(stats) {
  return [
    `[reminders] mode=${stats.dryRun ? "dry-run" : "dispatch"}`,
    `today=${stats.today}`,
    `users=${stats.usersScanned}`,
    `with_deadlines=${stats.usersWithDeadlines}`,
    `reminders=${stats.remindersConsidered}`,
    `planned=${stats.planned}`,
    `planned_messages=${stats.plannedMessages}`,
    `sent=${stats.sent}`,
    `messages_sent=${stats.messagesSent}`,
    `skipped_duplicates=${stats.skippedDuplicates}`,
    `rejected=${stats.rejected}`,
    `failed=${stats.failed}`,
  ].join(" ");
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    if (err instanceof CliArgsError) {
      console.error(err.message);
      console.error(usage());
      process.exit(2);
    }
    throw err;
  }
  const { sql, close } = await openSql(process.env);
  try {
    const stats = await dispatchReminders({
      sql,
      dryRun: args.dryRun,
      today: args.today || todayISO(),
      lang: args.lang,
      siteUrl: args.siteUrl,
      log: (message) => console.warn(message),
    });
    console.log(formatStats(stats));
  } finally {
    await close();
  }
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((err) => {
    // Only the error class/message classification — never env, SQL payloads,
    // tokens, or URLs.
    console.error(`[reminders] failed: ${err instanceof Error ? err.name : "error"}`);
    process.exitCode = 1;
  });
}
