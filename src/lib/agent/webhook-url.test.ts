import assert from "node:assert/strict";
import { test } from "node:test";
import { signPayload, validateWebhookUrl } from "./webhook-url.ts";

function reason(url: string): string {
  const result = validateWebhookUrl(url);
  assert.equal(result.ok, false, `expected ${url} to be rejected`);
  return result.reason;
}

function accepts(url: string): void {
  const result = validateWebhookUrl(url);
  assert.equal(
    result.ok,
    true,
    `expected ${url} to be accepted, got ${result.ok ? "" : result.reason}`,
  );
}

test("accepts ordinary public https endpoints", () => {
  accepts("https://hooks.example.com/atlas");
  accepts("https://example.com:8443/atlas?token=abc");
  accepts("http://localhost:3000/hook");
  accepts("http://127.0.0.1:9000/hook");
});

test("requires https for anything that is not loopback", () => {
  assert.match(reason("http://hooks.example.com/atlas"), /https/);
  // Loopback http is the deliberate exception so a local receiver can be tested.
  accepts("http://localhost:3000/hook");
});

test("refuses non-http protocols outright", () => {
  assert.match(reason("file:///etc/passwd"), /protocol/);
  assert.match(reason("gopher://example.com/"), /protocol/);
  assert.match(reason("ftp://example.com/x"), /protocol/);
});

test("refuses the cloud metadata endpoint", () => {
  // The single highest-value SSRF target; it is never a real receiver.
  assert.match(reason("https://169.254.169.254/latest/meta-data/"), /metadata/);
  assert.match(reason("https://metadata.google.internal/computeMetadata/v1/"), /metadata/);
});

test("refuses literal private addresses", () => {
  assert.match(reason("https://10.0.0.5/hook"), /private/);
  assert.match(reason("https://192.168.1.1/hook"), /private/);
  assert.match(reason("https://172.16.0.1/hook"), /private/);
  assert.match(reason("https://172.31.255.1/hook"), /private/);
  assert.match(reason("https://0.0.0.0/hook"), /private/);
  // 0.0.0.0 is "all interfaces", not loopback, so the exception must not cover
  // it. It trips the https requirement first, hence the looser pattern.
  assert.match(reason("http://0.0.0.0:3000/hook"), /https|private/);
  assert.match(reason("https://0.0.0.0/hook"), /private/);
});

test("loopback is the single exception to the private-range rule", () => {
  // Both schemes, because the exemption is about the destination, not the port.
  accepts("http://127.0.0.1:9000/hook");
  accepts("https://127.0.0.1:9000/hook");
  accepts("http://localhost:3000/hook");
  accepts("http://[::1]:3000/hook");
});

test("172.15 and 172.32 are public, so they are not caught by the private-range rule", () => {
  // Off-by-one guard on the RFC1918 172.16/12 block.
  accepts("https://172.15.0.1/hook");
  accepts("https://172.32.0.1/hook");
});

test("refuses internal hostnames", () => {
  assert.match(reason("https://db.internal/hook"), /internal/);
  assert.match(reason("https://redis.local/hook"), /internal/);
});

test("refuses credentials embedded in the URL", () => {
  assert.match(reason("https://user:pass@hooks.example.com/x"), /credentials/);
});

test("refuses nonsense", () => {
  assert.match(reason("not a url"), /absolute URL/);
  assert.match(reason(""), /absolute URL/);
});

test("the signature covers both the timestamp and the body", () => {
  const body = JSON.stringify({ event: "contest.updated" });
  const base = signPayload("s3cret", body, "1700000000");
  assert.match(base, /^sha256=[0-9a-f]{64}$/);

  // Same body, different timestamp -> different signature. Otherwise a captured
  // request could be replayed forever.
  assert.notEqual(base, signPayload("s3cret", body, "1700000001"));
  // Same timestamp, different body -> different signature.
  assert.notEqual(base, signPayload("s3cret", `${body} `, "1700000000"));
  // Different secret -> different signature.
  assert.notEqual(base, signPayload("other", body, "1700000000"));
  // Deterministic for the same triple.
  assert.equal(base, signPayload("s3cret", body, "1700000000"));
});
