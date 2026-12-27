import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluatePasswordPolicy,
  isValidIPv4,
  isValidIPv6,
  nextLockoutSeconds,
  resolveClientIp,
  retryAfterSeconds,
  authErrorMessageKey,
  passwordPolicyMessageKey,
} from "./security.ts";
import { MAX_PASSWORD_LENGTH } from "../account-input.ts";

function requestWith(headers: Record<string, string>): Request {
  return new Request("https://atlas.example/api/auth/sign-in/email", {
    method: "POST",
    headers,
  });
}

test("resolveClientIp prefers CF-Connecting-IP when the proxy is trusted", () => {
  const req = requestWith({
    "cf-connecting-ip": "203.0.113.7",
    "x-forwarded-for": "198.51.100.4, 10.0.0.1",
    "x-real-ip": "192.0.2.9",
  });
  assert.equal(resolveClientIp(req, true), "203.0.113.7");
});

test("resolveClientIp ignores an invalid CF header and prefers X-Real-IP over spoofable XFF", () => {
  const req = requestWith({
    "cf-connecting-ip": "not-an-ip",
    "x-forwarded-for": "garbage, 198.51.100.4, 10.0.0.1",
    "x-real-ip": "192.0.2.9",
  });
  assert.equal(resolveClientIp(req, true), "192.0.2.9");
});

test("resolveClientIp uses X-Real-IP over a spoofed first X-Forwarded-For hop (direct nginx path)", () => {
  const req = requestWith({
    "cf-connecting-ip": "not-an-ip",
    "x-forwarded-for": "203.0.113.200, 198.51.100.4",
    "x-real-ip": "198.51.100.4",
  });
  assert.equal(resolveClientIp(req, true), "198.51.100.4");

  // Rotating the spoofed first hop must not change the resolved bucket.
  const rotated = requestWith({
    "x-forwarded-for": "203.0.113.201, 198.51.100.4",
    "x-real-ip": "198.51.100.4",
  });
  assert.equal(resolveClientIp(rotated, true), "198.51.100.4");
});

test("resolveClientIp falls back to X-Forwarded-For only when CF and X-Real-IP are absent", () => {
  assert.equal(
    resolveClientIp(requestWith({ "x-forwarded-for": "garbage, 198.51.100.4, 10.0.0.1" }), true),
    "198.51.100.4",
  );
  assert.equal(
    resolveClientIp(
      requestWith({ "x-forwarded-for": "198.51.100.4", "x-real-ip": "not-an-ip" }),
      true,
    ),
    "198.51.100.4",
  );
});

test("resolveClientIp falls back to X-Real-IP then unknown", () => {
  assert.equal(resolveClientIp(requestWith({ "x-real-ip": "192.0.2.9" }), true), "192.0.2.9");
  assert.equal(resolveClientIp(requestWith({}), true), "unknown");
  assert.equal(resolveClientIp(requestWith({ "x-real-ip": "nope" }), true), "unknown");
});

test("resolveClientIp accepts IPv6 (and bracketed IPv6) in proxy headers", () => {
  assert.equal(resolveClientIp(requestWith({ "cf-connecting-ip": "2001:db8::1" }), true), "2001:db8::1");
  assert.equal(resolveClientIp(requestWith({ "x-forwarded-for": "[2001:db8::2]:443" }), true), "2001:db8::2");
  assert.equal(resolveClientIp(requestWith({ "cf-connecting-ip": "2001:db8::3", "x-forwarded-for": "198.51.100.4" }), true), "2001:db8::3");
});

test("resolveClientIp ignores spoofable headers when the proxy is NOT trusted", () => {
  const req = requestWith({
    "cf-connecting-ip": "203.0.113.7",
    "x-forwarded-for": "198.51.100.4",
    "x-real-ip": "192.0.2.9",
  });
  assert.equal(resolveClientIp(req, false), "unknown");
});

test("IPv4 / IPv6 validators reject malformed values", () => {
  assert.equal(isValidIPv4("127.0.0.1"), true);
  assert.equal(isValidIPv4("255.255.255.255"), true);
  assert.equal(isValidIPv4("256.1.1.1"), false);
  assert.equal(isValidIPv4("01.2.3.4"), false);
  assert.equal(isValidIPv4("1.2.3"), false);
  assert.equal(isValidIPv6("::1"), true);
  assert.equal(isValidIPv6("fe80::1%eth0"), true);
  assert.equal(isValidIPv6("::ffff:127.0.0.1"), true);
  assert.equal(isValidIPv6("2001:db8:::1"), false);
  assert.equal(isValidIPv6("12345::1"), false);
  assert.equal(isValidIPv6("1.2.3.4"), false);
});

test("evaluatePasswordPolicy enforces length, weak denylist, and email echo", () => {
  assert.equal(evaluatePasswordPolicy("Ab1!def").code, "PASSWORD_TOO_SHORT");
  assert.equal(evaluatePasswordPolicy("a".repeat(MAX_PASSWORD_LENGTH + 1)).code, "PASSWORD_TOO_LONG");
  for (const weak of ["password", "Password123", "12345678", "qwerty123", "admin123", "letmein1", "welcome1", "iloveyou"]) {
    const result = evaluatePasswordPolicy(weak);
    assert.equal(result.ok, false, weak);
    assert.equal(result.code, "PASSWORD_TOO_COMMON", weak);
    assert.equal(result.score, 0, weak);
  }
  const equalEmail = evaluatePasswordPolicy("alice@example.com", "Alice@Example.com");
  assert.equal(equalEmail.ok, false);
  assert.equal(equalEmail.code, "PASSWORD_CONTAINS_EMAIL");
  assert.equal(evaluatePasswordPolicy("Alice123", "alice123@example.com").code, "PASSWORD_CONTAINS_EMAIL");
  // Local-part shorter than 4 chars is not treated as an email echo.
  assert.equal(evaluatePasswordPolicy("abc", "abc@example.com").code, "PASSWORD_TOO_SHORT");
  // A good password clears the policy and reports checklist flags.
  const strong = evaluatePasswordPolicy("correct-Horse-9", "alice@example.com");
  assert.equal(strong.ok, true);
  assert.equal(strong.code, null);
  assert.deepEqual(strong.checks, {
    minLength: true,
    hasLetter: true,
    hasNumber: true,
    hasMixedOrSymbol: true,
    notCommon: true,
  });
  assert.equal(strong.score, 4);
  assert.ok(evaluatePasswordPolicy("abcdefg1").score >= 1);
  assert.ok(evaluatePasswordPolicy("abcdefg1").score < strong.score);
});

test("nextLockoutSeconds is progressive at 5 / 10 / 15 failures", () => {
  assert.equal(nextLockoutSeconds(0), 0);
  assert.equal(nextLockoutSeconds(4), 0);
  assert.equal(nextLockoutSeconds(5), 15 * 60);
  assert.equal(nextLockoutSeconds(9), 15 * 60);
  assert.equal(nextLockoutSeconds(10), 60 * 60);
  assert.equal(nextLockoutSeconds(14), 60 * 60);
  assert.equal(nextLockoutSeconds(15), 24 * 60 * 60);
  assert.equal(nextLockoutSeconds(99), 24 * 60 * 60);
  assert.equal(nextLockoutSeconds(Number.NaN), 0);
});

test("retryAfterSeconds rounds positive remainders up and never returns negatives", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(retryAfterSeconds(null, now), 0);
  assert.equal(retryAfterSeconds("2025-12-31T23:59:00.000Z", now), 0);
  assert.equal(retryAfterSeconds("2026-01-01T00:00:00.100Z", now), 1);
  assert.equal(retryAfterSeconds("2026-01-01T00:00:15.000Z", now), 15);
  assert.equal(retryAfterSeconds(new Date("2026-01-01T00:01:00.500Z"), now.getTime()), 61);
  assert.equal(retryAfterSeconds("not-a-date", now), 0);
});

test("authErrorMessageKey maps failures to safe, non-enumerating keys", () => {
  assert.equal(authErrorMessageKey(401, "INVALID_EMAIL_OR_PASSWORD", "Invalid email or password"), "authInvalidCredentials");
  assert.equal(authErrorMessageKey(401, undefined, "Invalid email or password"), "authInvalidCredentials");
  assert.equal(authErrorMessageKey(400, undefined, "Invalid email or password"), "authInvalidCredentials");
  assert.equal(authErrorMessageKey(429, "TOO_MANY_ATTEMPTS", "Too many attempts"), "authTooManyAttempts");
  assert.equal(authErrorMessageKey(429, undefined, "Too many requests"), "authTooManyAttempts");
  assert.equal(authErrorMessageKey(400, "PASSWORD_TOO_SHORT", "Password too short"), "passwordTooShort");
  assert.equal(authErrorMessageKey(400, "PASSWORD_TOO_LONG", "Password too long"), "passwordTooLong");
  assert.equal(authErrorMessageKey(400, "PASSWORD_TOO_COMMON", "Weak"), "passwordTooCommon");
  assert.equal(authErrorMessageKey(400, "PASSWORD_CONTAINS_EMAIL", "Email"), "passwordContainsEmail");
  assert.equal(authErrorMessageKey(400, "INVALID_EMAIL", "Invalid email"), "loginInvalidEmail");
  assert.equal(authErrorMessageKey(400, "USER_ALREADY_EXISTS", "User exists"), "authSignUpFailed");
  assert.equal(authErrorMessageKey(400, "INVALID_TOKEN", "Invalid token"), "resetBadLink");
  assert.equal(authErrorMessageKey(400, "TOKEN_EXPIRED", "Expired"), "resetBadLink");
  assert.equal(authErrorMessageKey(500, "INTERNAL_SERVER_ERROR", "boom"), "authError");
  assert.equal(passwordPolicyMessageKey("PASSWORD_TOO_COMMON"), "passwordTooCommon");
  assert.equal(passwordPolicyMessageKey(null), "authError");
});
