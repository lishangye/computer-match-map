// Relative imports only: exercised by `node --test` via `security.test.ts`.
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, normalizeEmail } from "../account-input.ts";

/**
 * Pure security helpers shared by the auth route guards and the login /
 * sign-up UI. No Node or DOM APIs and no Better Auth imports, so the same
 * logic runs in the browser (password strength checklist) and under plain
 * `node --test`.
 */

/** Common weak passwords, compared case-insensitively. */
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password12",
  "password123",
  "passw0rd",
  "p@ssw0rd",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty123",
  "qwertyuiop",
  "qwerty1234",
  "abc12345",
  "abcdefgh",
  "11111111",
  "00000000",
  "admin",
  "admin123",
  "admin1234",
  "letmein",
  "letmein1",
  "welcome",
  "welcome1",
  "iloveyou",
  "changeme",
  "monkey123",
  "dragon123",
  "football",
  "baseball",
  "sunshine",
  "princess",
  "trustno1",
]);

export type PasswordPolicyCode =
  | "PASSWORD_TOO_SHORT"
  | "PASSWORD_TOO_LONG"
  | "PASSWORD_TOO_COMMON"
  | "PASSWORD_CONTAINS_EMAIL";

export type PasswordPolicyChecks = {
  minLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasMixedOrSymbol: boolean;
  notCommon: boolean;
};

export type PasswordPolicyResult = {
  ok: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  checks: PasswordPolicyChecks;
  code: PasswordPolicyCode | null;
};

/**
 * Basic IPv4 check. Rejects leading zeros / octets > 255 so a spoofed header
 * cannot smuggle arbitrary text into the rate-limit key.
 */
export function isValidIPv4(value: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) return false;
  const parts = value.split(".");
  for (const part of parts) {
    if (part.length > 1 && part.startsWith("0")) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
  }
  return true;
}

/** Shape check for an IPv6 literal (including compressed forms). */
export function isValidIPv6(value: string): boolean {
  let text = value.trim();
  if (!text || text.length > 64) return false;
  // Strip an optional zone id (fe80::1%eth0) — harmless for keying.
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  if (!text.includes(":")) return false;
  // Allow an embedded IPv4 tail (::ffff:127.0.0.1).
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!isValidIPv4(tail)) return false;
    text = `${text.slice(0, lastColon + 1)}0:0`;
  }
  if (!/^[0-9a-fA-F:]+$/.test(text)) return false;
  const doubleColonParts = text.split("::");
  if (doubleColonParts.length > 2) return false;
  const groups: string[] = [];
  for (const part of doubleColonParts) {
    if (part === "") continue;
    for (const group of part.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return false;
      groups.push(group);
    }
  }
  if (doubleColonParts.length === 2) return groups.length <= 7;
  return groups.length === 8;
}

export function isValidIp(value: string): boolean {
  return isValidIPv4(value) || isValidIPv6(value);
}

/** Extract a valid IP, tolerating `[v6]:port` / `v4:port` forms. */
function cleanIp(raw: string | null): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) return null;
    value = value.slice(1, end);
  } else if ((value.match(/:/g) ?? []).length === 1 && value.includes(".")) {
    // IPv4 with port.
    value = value.slice(0, value.indexOf(":"));
  }
  return isValidIp(value) ? value : null;
}

/**
 * Resolve the client IP used for rate-limit buckets.
 *
 * Trusted-proxy contract (see `deploy/nginx.conf`):
 * 1. `CF-Connecting-IP` — set by Cloudflare to the real visitor IP; trusted
 *    first because Cloudflare overwrites any client-supplied value and nginx
 *    forwards it untouched.
 * 2. `X-Real-IP` — nginx sets this to its own `$remote_addr` (the Cloudflare
 *    edge when proxied, or the socket peer for direct connections). This is
 *    the trustworthy address when `CF-Connecting-IP` is absent or malformed.
 * 3. `X-Forwarded-For` — only a last-resort fallback for other reverse-proxy
 *    setups. It is client-appendable/sock-puppetable, so it must never take
 *    precedence over `X-Real-IP`: a spoofed first hop would otherwise mint a
 *    fresh rate-limit bucket per request.
 * 4. `unknown` — shared fallback bucket.
 *
 * Without a trusted proxy all headers are spoofable, so they are ignored and
 * every local/dev request maps to the single `unknown` bucket instead of
 * letting an attacker pick a fresh key per request.
 */
export function resolveClientIp(request: Request, trustedProxy: boolean): string {
  if (!trustedProxy) return "unknown";
  const headers = request.headers;
  const cf = cleanIp(headers.get("cf-connecting-ip"));
  if (cf) return cf;
  const real = cleanIp(headers.get("x-real-ip"));
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    for (const piece of forwarded.split(",")) {
      const ip = cleanIp(piece);
      if (ip) return ip;
    }
  }
  return "unknown";
}

/**
 * Evaluate a password against Contest Atlas's policy.
 *
 * Minimum length 8 (matching Better Auth's floor), maximum from
 * `account-input.ts` (prevents a DoS-length input reaching the hasher), a
 * denylist of common weak passwords, and rejection of the account's own email
 * address / local part.
 */
export function evaluatePasswordPolicy(password: string, email?: string | null): PasswordPolicyResult {
  const length = password.length;
  const minLength = length >= MIN_PASSWORD_LENGTH;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const hasMixedOrSymbol = (hasLower && hasUpper) || hasSymbol;

  const normalized = password.toLowerCase();
  const normalizedEmail = normalizeEmail(email);
  const localPart = normalizedEmail.includes("@") ? normalizedEmail.split("@")[0] ?? "" : "";
  const matchesEmail =
    normalizedEmail.length > 0 &&
    (normalized === normalizedEmail || (localPart.length >= 4 && normalized === localPart));
  const isCommon = COMMON_PASSWORDS.has(normalized);
  const notCommon = !isCommon && !matchesEmail;

  const checks: PasswordPolicyChecks = {
    minLength: minLength && length <= MAX_PASSWORD_LENGTH,
    hasLetter,
    hasNumber,
    hasMixedOrSymbol,
    notCommon,
  };

  let code: PasswordPolicyCode | null = null;
  if (length < MIN_PASSWORD_LENGTH) code = "PASSWORD_TOO_SHORT";
  else if (length > MAX_PASSWORD_LENGTH) code = "PASSWORD_TOO_LONG";
  else if (isCommon) code = "PASSWORD_TOO_COMMON";
  else if (matchesEmail) code = "PASSWORD_CONTAINS_EMAIL";

  let score = 0;
  if (minLength && length <= MAX_PASSWORD_LENGTH) score += 1;
  if (length >= 12 && length <= MAX_PASSWORD_LENGTH) score += 1;
  if (hasLetter && hasNumber) score += 1;
  if (hasMixedOrSymbol) score += 1;
  if (!notCommon || length > MAX_PASSWORD_LENGTH) score = 0;
  if (score < 0) score = 0;
  if (score > 4) score = 4;

  return {
    ok: code === null,
    score: score as PasswordPolicyResult["score"],
    checks,
    code,
  };
}

/** Progressive per-email lockout after consecutive failed sign-ins. */
export function nextLockoutSeconds(failCount: number): number {
  if (!Number.isFinite(failCount)) return 0;
  if (failCount < 5) return 0;
  if (failCount < 10) return 15 * 60;
  if (failCount < 15) return 60 * 60;
  return 24 * 60 * 60;
}

/** Positive whole seconds remaining until `lockedUntil`, rounded up. */
export function retryAfterSeconds(
  lockedUntil: Date | string | number | null | undefined,
  now: Date | number = Date.now(),
): number {
  if (lockedUntil === null || lockedUntil === undefined) return 0;
  const end =
    lockedUntil instanceof Date
      ? lockedUntil.getTime()
      : typeof lockedUntil === "number"
        ? lockedUntil
        : Date.parse(lockedUntil);
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (!Number.isFinite(end) || !Number.isFinite(nowMs)) return 0;
  const diff = end - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / 1000);
}

export type AuthMessageKey =
  | "authInvalidCredentials"
  | "authTooManyAttempts"
  | "authSignUpFailed"
  | "authError"
  | "loginInvalidEmail"
  | "passwordTooShort"
  | "passwordTooLong"
  | "passwordTooCommon"
  | "passwordContainsEmail"
  | "resetBadLink";

/**
 * Map an auth API failure to a safe localized dictionary key.
 *
 * Sign-in failures deliberately collapse "no such account" and "wrong
 * password" into one message so the form is never an account-enumeration
 * oracle. Rate-limit / policy messages are safe to surface precisely.
 */
export function authErrorMessageKey(
  status: number | undefined,
  code: string | undefined,
  message: string | undefined,
): AuthMessageKey {
  const normalizedCode = (code ?? "").toUpperCase();
  const normalizedMessage = (message ?? "").toLowerCase();

  if (
    status === 429 ||
    normalizedCode === "TOO_MANY_ATTEMPTS" ||
    normalizedCode === "RATE_LIMITED" ||
    /too many|rate limit|请求过于频繁/.test(normalizedMessage)
  ) {
    return "authTooManyAttempts";
  }
  if (normalizedCode === "PASSWORD_TOO_SHORT") return "passwordTooShort";
  if (normalizedCode === "PASSWORD_TOO_LONG") return "passwordTooLong";
  if (normalizedCode === "PASSWORD_TOO_COMMON") return "passwordTooCommon";
  if (normalizedCode === "PASSWORD_CONTAINS_EMAIL") return "passwordContainsEmail";
  if (normalizedCode === "INVALID_TOKEN" || normalizedCode === "TOKEN_EXPIRED") return "resetBadLink";
  if (normalizedCode === "INVALID_EMAIL") return "loginInvalidEmail";
  if (
    normalizedCode === "USER_ALREADY_EXISTS" ||
    normalizedCode === "EMAIL_ALREADY_EXISTS" ||
    normalizedCode === "FAILED_TO_CREATE_USER"
  ) {
    return "authSignUpFailed";
  }
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    normalizedCode === "INVALID_EMAIL_OR_PASSWORD" ||
    normalizedCode === "INVALID_PASSWORD" ||
    normalizedCode === "INVALID_CREDENTIALS" ||
    /invalid email or password|invalid credentials|incorrect/i.test(normalizedMessage)
  ) {
    // Sign-in uses the generic message; policy/sign-up codes above win first.
    return "authInvalidCredentials";
  }
  return "authError";
}

/** Map a password policy failure code to its dictionary key. */
export function passwordPolicyMessageKey(code: PasswordPolicyCode | null): AuthMessageKey {
  switch (code) {
    case "PASSWORD_TOO_SHORT":
      return "passwordTooShort";
    case "PASSWORD_TOO_LONG":
      return "passwordTooLong";
    case "PASSWORD_TOO_COMMON":
      return "passwordTooCommon";
    case "PASSWORD_CONTAINS_EMAIL":
      return "passwordContainsEmail";
    default:
      return "authError";
  }
}
