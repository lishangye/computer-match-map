/**
 * Persistent anti-brute-force layer for the Better Auth POST endpoints.
 *
 * Runs in front of `auth.handler` in `src/routes/api/auth/$.ts`. It reads a
 * clone of the request body (so Better Auth still receives the intact stream)
 * and enforces DB-backed limits that survive cold starts and are shared across
 * instances:
 *
 *   - `POST /sign-in/email`: progressive per-email lockout (5 fails = 15m,
 *     10 = 1h, 15+ = 24h), per-IP failure cap (15 failures / 5m) and a high
 *     per-IP request-burst cap (60 / 1m) so normal shared-NAT logins are not
 *     blocked. Successful sign-ins reset the email failure counter.
 *   - `POST /sign-up/email`: password policy + per-IP sign-up cap (5 / 15m).
 *   - `POST /request-password-reset` (and the legacy `forget-password` alias):
 *     per-IP and per-email throttle (5 / 15m each).
 *   - `POST /reset-password`: password policy + per-IP throttle (5 / 15m).
 *
 * Every failure / lockout is written to `audit_logs` without ever including
 * the password (or any raw credential).
 */
import { getSql } from "@/lib/db";
import { writeAudit } from "@/lib/audit.server";
import { isValidEmail, normalizeEmail } from "@/lib/account-input";
import { resolveAuthConfig } from "./auth-config.mjs";
import { evaluatePasswordPolicy, nextLockoutSeconds, resolveClientIp } from "./security";

export const SIGN_IN_IP_FAIL_LIMIT = 15;
export const SIGN_IN_IP_FAIL_WINDOW_SEC = 5 * 60;
export const SIGN_IN_IP_BURST_WINDOW_SEC = 60;
export const SIGN_UP_IP_WINDOW_SEC = 15 * 60;
export const RESET_WINDOW_SEC = 15 * 60;
export const RESET_IP_LIMIT = 5;
export const RESET_EMAIL_LIMIT = 5;
export const RESET_SUBMIT_IP_LIMIT = 5;
export const EMAIL_FAIL_WINDOW_SEC = 24 * 60 * 60;

function positiveIntEnv(key: string, fallback: number): number {
  const parsed = Number(process.env[key]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/** Burst cap for all sign-in requests from one IP (valid or failed). */
export const SIGN_IN_IP_BURST_LIMIT = positiveIntEnv("ATLAS_AUTH_SIGNIN_IP_BURST_LIMIT", 60);
/** Sign-up cap per IP. Env override exists for deployments / E2E that need more. */
export const SIGN_UP_IP_LIMIT = positiveIntEnv("ATLAS_AUTH_SIGNUP_IP_LIMIT", 5);

const trustedProxy = resolveAuthConfig(process.env).trustedProxyHeaders;

type JsonBody = Record<string, unknown>;

async function readJsonClone(request: Request): Promise<JsonBody | null> {
  try {
    const text = await request.clone().text();
    if (!text) return null;
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as JsonBody;
  } catch {
    return null;
  }
}

function requestUserAgent(request: Request): string | null {
  const ua = request.headers.get("user-agent");
  return ua ? ua.slice(0, 300) : null;
}

function jsonError(status: number, code: string, message: string, extra?: Record<string, unknown>): Response {
  return Response.json(
    { error: message, message, code, ...extra },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function tooManyAttempts(retryAfterSeconds: number): Response {
  const retryAfter = Math.max(1, Math.ceil(retryAfterSeconds));
  return Response.json(
    {
      error: "Too many attempts",
      message: `Too many attempts. Try again in ${retryAfter}s.`,
      code: "TOO_MANY_ATTEMPTS",
      retryAfter,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "Cache-Control": "no-store",
      },
    },
  );
}

const emailBucket = (email: string) => `email:${email}`;
const ipBucket = (ip: string) => `ip:${ip}`;

type GuardCheckRow = {
  bucket_key: string;
  locked_now: boolean;
  locked_retry: number;
  fail_count: number;
  fail_window_active: boolean;
  fail_retry: number;
  attempt_count: number;
  attempt_window_active: boolean;
  attempt_retry: number;
};

/** Seconds until a sign-in is allowed again, or 0 when it may proceed. */
async function signInBlockedRetry(email: string, ip: string): Promise<number> {
  const sql = await getSql();
  const emailKey = emailBucket(email);
  const ipKey = ipBucket(ip);
  const rows = await sql<GuardCheckRow>`
    select
      bucket_key,
      coalesce(locked_until > now(), false) as locked_now,
      coalesce(greatest(0, ceil(extract(epoch from (locked_until - now()))))::int, 0) as locked_retry,
      fail_count,
      coalesce(
        window_started_at > now() - (${SIGN_IN_IP_FAIL_WINDOW_SEC}::int * interval '1 second'),
        false
      ) as fail_window_active,
      coalesce(
        greatest(
          0,
          ceil(
            extract(
              epoch from (
                window_started_at + (${SIGN_IN_IP_FAIL_WINDOW_SEC}::int * interval '1 second') - now()
              )
            )
          )
        )::int,
        0
      ) as fail_retry,
      attempt_count,
      coalesce(
        attempt_window_started_at > now() - (${SIGN_IN_IP_BURST_WINDOW_SEC}::int * interval '1 second'),
        false
      ) as attempt_window_active,
      coalesce(
        greatest(
          0,
          ceil(
            extract(
              epoch from (
                attempt_window_started_at + (${SIGN_IN_IP_BURST_WINDOW_SEC}::int * interval '1 second') - now()
              )
            )
          )
        )::int,
        0
      ) as attempt_retry
    from auth_login_guards
    where bucket_key in (${emailKey}, ${ipKey})
  `;

  let retry = 0;
  for (const row of rows) {
    if (row.bucket_key === emailKey && row.locked_now && Number(row.locked_retry) > 0) {
      retry = Math.max(retry, Number(row.locked_retry));
    }
    if (row.bucket_key === ipKey) {
      if (row.fail_window_active && Number(row.fail_count) >= SIGN_IN_IP_FAIL_LIMIT) {
        retry = Math.max(retry, Number(row.fail_retry));
      }
      if (row.attempt_window_active && Number(row.attempt_count) >= SIGN_IN_IP_BURST_LIMIT) {
        retry = Math.max(retry, Number(row.attempt_retry));
      }
    }
  }
  return retry > 0 ? Math.max(1, retry) : 0;
}

/**
 * Count every sign-in attempt in the separate per-IP burst window. This is
 * intentionally distinct from `fail_count`: a valid 200 login must never push
 * an IP toward the failure lockout.
 */
async function recordSignInBurst(ip: string): Promise<void> {
  const sql = await getSql();
  const key = ipBucket(ip);
  await sql`
    insert into auth_login_guards (
      bucket_key, scope, subject_label, fail_count, attempt_count,
      window_started_at, attempt_window_started_at, updated_at
    )
    values (${key}, 'ip', ${ip.slice(0, 80)}, 0, 1, now(), now(), now())
    on conflict (bucket_key) do update set
      subject_label = excluded.subject_label,
      attempt_count = case
        when auth_login_guards.attempt_window_started_at
             <= now() - (${SIGN_IN_IP_BURST_WINDOW_SEC}::int * interval '1 second')
          then 1
        else auth_login_guards.attempt_count + 1
      end,
      attempt_window_started_at = case
        when auth_login_guards.attempt_window_started_at
             <= now() - (${SIGN_IN_IP_BURST_WINDOW_SEC}::int * interval '1 second')
          then now()
        else auth_login_guards.attempt_window_started_at
      end,
      updated_at = now()
  `;
}

/** Clear the per-email failure counter after a successful sign-in. */
async function recordSignInSuccess(email: string): Promise<void> {
  const sql = await getSql();
  const key = emailBucket(email);
  await sql`
    update auth_login_guards
    set fail_count = 0, locked_until = null, window_started_at = now(), updated_at = now()
    where bucket_key = ${key}
  `;
}

async function recordSignInFailure(
  email: string,
  ip: string,
  status: number,
  request: Request,
): Promise<void> {
  const sql = await getSql();
  const userAgent = requestUserAgent(request);

  // Per-email progressive counter (24h rolling window).
  const emailKey = emailBucket(email);
  const emailRows = await sql<{ fail_count: number }>`
    insert into auth_login_guards (
      bucket_key, scope, subject_label, fail_count, window_started_at, last_failed_at, updated_at
    )
    values (${emailKey}, 'email', ${email.slice(0, 254)}, 1, now(), now(), now())
    on conflict (bucket_key) do update set
      subject_label = excluded.subject_label,
      fail_count = case
        when auth_login_guards.window_started_at
             <= now() - (${EMAIL_FAIL_WINDOW_SEC}::int * interval '1 second')
          then 1
        else auth_login_guards.fail_count + 1
      end,
      window_started_at = case
        when auth_login_guards.window_started_at
             <= now() - (${EMAIL_FAIL_WINDOW_SEC}::int * interval '1 second')
          then now()
        else auth_login_guards.window_started_at
      end,
      last_failed_at = now(),
      updated_at = now()
    returning fail_count
  `;
  const emailFailCount = Number(emailRows[0]?.fail_count ?? 1);

  await writeAudit({
    action: "auth.sign_in_failed",
    targetType: "auth_email",
    targetId: email,
    detail: { status },
    ipAddress: ip === "unknown" ? null : ip,
    userAgent,
  });

  const lockSeconds = nextLockoutSeconds(emailFailCount);
  if (lockSeconds > 0) {
    await sql`
      update auth_login_guards
      set locked_until = now() + (${lockSeconds}::int * interval '1 second'), updated_at = now()
      where bucket_key = ${emailKey}
    `;
    await writeAudit({
      action: "auth.account_locked",
      targetType: "auth_email",
      targetId: email,
      detail: { failCount: emailFailCount, lockSeconds },
      ipAddress: ip === "unknown" ? null : ip,
      userAgent,
    });
  }

  // Per-IP failure burst (5-minute window, 15 failures before lockout).
  const ipKey = ipBucket(ip);
  const ipRows = await sql<{ fail_count: number }>`
    insert into auth_login_guards (
      bucket_key, scope, subject_label, fail_count, window_started_at, last_failed_at, updated_at
    )
    values (${ipKey}, 'ip', ${ip.slice(0, 80)}, 1, now(), now(), now())
    on conflict (bucket_key) do update set
      subject_label = excluded.subject_label,
      fail_count = case
        when auth_login_guards.window_started_at
             <= now() - (${SIGN_IN_IP_FAIL_WINDOW_SEC}::int * interval '1 second')
          then 1
        else auth_login_guards.fail_count + 1
      end,
      window_started_at = case
        when auth_login_guards.window_started_at
             <= now() - (${SIGN_IN_IP_FAIL_WINDOW_SEC}::int * interval '1 second')
          then now()
        else auth_login_guards.window_started_at
      end,
      last_failed_at = now(),
      updated_at = now()
    returning fail_count
  `;
  if (Number(ipRows[0]?.fail_count ?? 0) >= SIGN_IN_IP_FAIL_LIMIT) {
    await sql`
      update auth_login_guards
      set locked_until = window_started_at + (${SIGN_IN_IP_FAIL_WINDOW_SEC}::int * interval '1 second'),
          updated_at = now()
      where bucket_key = ${ipKey}
    `;
  }
}

type ConsumeResult = { allowed: boolean; retryAfter: number; count: number };

/**
 * Fixed-window counter used for sign-up and password-reset throttles. Stores
 * the count in `fail_count` and sets `locked_until` once the limit is exceeded.
 */
async function consumeFixedWindow(
  scope: "reset" | "signup",
  bucketKey: string,
  subjectLabel: string,
  limit: number,
  windowSec: number,
): Promise<ConsumeResult> {
  const sql = await getSql();
  const rows = await sql<{
    fail_count: number;
    window_started_epoch: number;
    locked_now: boolean;
  }>`
    insert into auth_login_guards (
      bucket_key, scope, subject_label, fail_count, window_started_at, updated_at
    )
    values (${bucketKey}, ${scope}, ${subjectLabel.slice(0, 254)}, 1, now(), now())
    on conflict (bucket_key) do update set
      subject_label = excluded.subject_label,
      fail_count = case
        when auth_login_guards.window_started_at
             <= now() - (${windowSec}::int * interval '1 second')
          then 1
        else auth_login_guards.fail_count + 1
      end,
      window_started_at = case
        when auth_login_guards.window_started_at
             <= now() - (${windowSec}::int * interval '1 second')
          then now()
        else auth_login_guards.window_started_at
      end,
      locked_until = case
        when auth_login_guards.window_started_at
             <= now() - (${windowSec}::int * interval '1 second')
          then null
        when auth_login_guards.fail_count + 1 > ${limit}
          then auth_login_guards.window_started_at + (${windowSec}::int * interval '1 second')
        else auth_login_guards.locked_until
      end,
      updated_at = now()
    returning
      fail_count,
      extract(epoch from window_started_at)::int as window_started_epoch,
      coalesce(locked_until > now(), false) as locked_now
  `;
  const row = rows[0];
  if (!row) return { allowed: true, retryAfter: 0, count: 1 };
  const count = Number(row.fail_count);
  const lockedNow = Boolean(row.locked_now);
  const exceeded = count > limit;
  if (!lockedNow && !exceeded) return { allowed: true, retryAfter: 0, count };
  const resetEpoch = Number(row.window_started_epoch ?? 0) + windowSec;
  const nowEpoch = Math.floor(Date.now() / 1000);
  const retryAfter = Math.max(1, resetEpoch - nowEpoch);
  return { allowed: false, retryAfter, count };
}

async function handleSignIn(
  request: Request,
  handler: (request: Request) => Promise<Response>,
): Promise<Response> {
  const body = await readJsonClone(request);
  if (!body) return handler(request);
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    return jsonError(400, "INVALID_EMAIL", "Invalid email address");
  }
  const ip = resolveClientIp(request, trustedProxy);

  const blockedFor = await signInBlockedRetry(email, ip);
  if (blockedFor > 0) return tooManyAttempts(blockedFor);

  await recordSignInBurst(ip);
  const response = await handler(request);
  if (response.status === 200) {
    await recordSignInSuccess(email);
  } else if (response.status >= 400 && response.status !== 429) {
    await recordSignInFailure(email, ip, response.status, request);
  }
  return response;
}

async function handleSignUp(
  request: Request,
  handler: (request: Request) => Promise<Response>,
): Promise<Response> {
  const body = await readJsonClone(request);
  if (!body) return handler(request);
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    return jsonError(400, "INVALID_EMAIL", "Invalid email address");
  }
  const password = typeof body.password === "string" ? body.password : "";
  const policy = evaluatePasswordPolicy(password, email);
  if (!policy.ok) {
    return jsonError(400, policy.code ?? "WEAK_PASSWORD", "Password does not meet security requirements");
  }
  const ip = resolveClientIp(request, trustedProxy);
  const quota = await consumeFixedWindow(
    "signup",
    `signup-ip:${ip}`,
    ip,
    SIGN_UP_IP_LIMIT,
    SIGN_UP_IP_WINDOW_SEC,
  );
  if (!quota.allowed) {
    await writeAudit({
      action: "auth.sign_up_rate_limited",
      targetType: "auth_ip",
      targetId: ip,
      ipAddress: ip === "unknown" ? null : ip,
      userAgent: requestUserAgent(request),
    });
    return tooManyAttempts(quota.retryAfter);
  }
  return handler(request);
}

async function handlePasswordResetRequest(
  request: Request,
  handler: (request: Request) => Promise<Response>,
): Promise<Response> {
  const body = await readJsonClone(request);
  if (!body) return handler(request);
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    return jsonError(400, "INVALID_EMAIL", "Invalid email address");
  }
  const ip = resolveClientIp(request, trustedProxy);
  const ipQuota = await consumeFixedWindow(
    "reset",
    `reset-ip:${ip}`,
    ip,
    RESET_IP_LIMIT,
    RESET_WINDOW_SEC,
  );
  if (!ipQuota.allowed) return tooManyAttempts(ipQuota.retryAfter);
  const emailQuota = await consumeFixedWindow(
    "reset",
    `reset-email:${email}`,
    email,
    RESET_EMAIL_LIMIT,
    RESET_WINDOW_SEC,
  );
  if (!emailQuota.allowed) return tooManyAttempts(emailQuota.retryAfter);
  return handler(request);
}

async function handleResetPassword(
  request: Request,
  handler: (request: Request) => Promise<Response>,
): Promise<Response> {
  const body = await readJsonClone(request);
  if (!body) return handler(request);
  const password = typeof body.newPassword === "string" ? body.newPassword : "";
  const policy = evaluatePasswordPolicy(password);
  if (!policy.ok) {
    return jsonError(400, policy.code ?? "WEAK_PASSWORD", "Password does not meet security requirements");
  }
  const ip = resolveClientIp(request, trustedProxy);
  const quota = await consumeFixedWindow(
    "reset",
    `reset-submit-ip:${ip}`,
    ip,
    RESET_SUBMIT_IP_LIMIT,
    RESET_WINDOW_SEC,
  );
  if (!quota.allowed) return tooManyAttempts(quota.retryAfter);
  return handler(request);
}

/**
 * Entry point for `POST /api/auth/*`. Every endpoint not explicitly guarded
 * falls straight through to Better Auth unchanged (GET / get-session, sign-out,
 * cookie refresh, etc. are handled by the GET route and untouched here).
 */
export async function guardAuthPost(
  request: Request,
  handler: (request: Request) => Promise<Response>,
): Promise<Response> {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  const prefix = "/api/auth/";
  const action = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
  switch (action) {
    case "sign-in/email":
      return handleSignIn(request, handler);
    case "sign-up/email":
      return handleSignUp(request, handler);
    case "request-password-reset":
    case "forget-password":
      return handlePasswordResetRequest(request, handler);
    case "reset-password":
      return handleResetPassword(request, handler);
    default:
      return handler(request);
  }
}
