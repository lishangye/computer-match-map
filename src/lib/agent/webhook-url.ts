/**
 * Webhook URL validation and payload signing.
 *
 * Deliberately free of any server imports so it can be unit tested without a
 * database, and so the security rules are readable in one place.
 */
import { createHmac } from "node:crypto";

/**
 * Reject anything that is not an ordinary public HTTPS endpoint.
 *
 * This is a string-level guard, not a DNS-level one: a hostname that resolves to
 * 127.0.0.1 still passes. Resolving and checking every address would close that,
 * but it also breaks the legitimate case of a self-hosted receiver on a private
 * network and adds a DNS lookup to every mutation. This removes the easy targets
 * (loopback names, literal private ranges, the cloud metadata IP) — the residual
 * DNS-rebinding risk is documented, not claimed away.
 */
export function validateWebhookUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not a valid absolute URL" };
  }

  const host = url.hostname.toLowerCase();
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";

  if (url.protocol !== "https:") {
    // http is allowed only for loopback, so a local receiver can be tested
    // without TLS while a public one cannot be downgraded.
    if (!(url.protocol === "http:" && loopback)) {
      return { ok: false, reason: `protocol ${url.protocol} is not allowed (use https)` };
    }
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: `protocol ${url.protocol} is not allowed` };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "credentials in URL are not allowed" };
  }
  // 169.254.169.254 is the cloud instance-metadata endpoint. It is the single
  // most valuable SSRF target and never a legitimate webhook receiver.
  if (host === "169.254.169.254" || host === "metadata.google.internal") {
    return { ok: false, reason: "cloud metadata address is not allowed" };
  }
  // Loopback is the one deliberate exception: it is how an operator points a
  // token at a receiver running on their own machine. It is exempt from both the
  // https requirement and the private-range rule, and nothing else is.
  if (!loopback && isPrivateIpv4(host)) {
    return { ok: false, reason: "private address is not allowed" };
  }
  if ((host.endsWith(".internal") || host.endsWith(".local")) && !loopback) {
    return { ok: false, reason: "internal hostname is not allowed" };
  }

  return { ok: true, url };
}

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

/**
 * HMAC-SHA256 over `timestamp.body`, so a receiver can verify the call came from
 * this deployment and reject a replayed body outside its timestamp window.
 * The timestamp is inside the signed string — signing the body alone would let
 * an attacker resend a captured payload forever.
 */
export function signPayload(secret: string, body: string, timestamp: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}
