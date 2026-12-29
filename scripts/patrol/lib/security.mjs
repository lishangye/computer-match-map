import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

function ipv4ToInt(address) {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inV4(ip, base, bits) {
  const value = ipv4ToInt(ip);
  const baseValue = ipv4ToInt(base);
  if (value === null || baseValue === null) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) === (baseValue & mask);
}

const BLOCKED_V4 = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

function expandIpv6(address) {
  let input = address.toLowerCase();
  const zone = input.indexOf("%");
  if (zone >= 0) input = input.slice(0, zone);
  if (input.includes(".")) {
    const lastColon = input.lastIndexOf(":");
    const v4 = ipv4ToInt(input.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    input = `${input.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = input.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8) return null;
  const nums = groups.map((group) => {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    return Number.parseInt(group, 16);
  });
  if (nums.some((num) => num === null)) return null;
  return nums;
}

export function isBlockedAddress(address) {
  if (typeof address !== "string") return true;
  const version = isIP(address);
  if (version === 4) {
    return BLOCKED_V4.some(([base, bits]) => inV4(address, base, bits));
  }
  if (version === 6) {
    const groups = expandIpv6(address);
    if (!groups) return true;
    const allZero = groups.every((group) => group === 0);
    if (allZero) return true;
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true;
    // IPv4-mapped ::ffff:a.b.c.d
    if (
      groups.slice(0, 5).every((group) => group === 0) &&
      groups[5] === 0xffff
    ) {
      const v4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
      return isBlockedAddress(v4);
    }
    // NAT64 64:ff9b::/96
    if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
      const v4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
      return isBlockedAddress(v4);
    }
    if ((groups[0] & 0xfe00) === 0xfc00) return true; // unique local
    if ((groups[0] & 0xffc0) === 0xfe80) return true; // link local
    if ((groups[0] & 0xff00) === 0xff00) return true; // multicast
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true; // documentation
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true;
    return false;
  }
  return true;
}

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home",
  ".lan",
  ".localdomain",
  ".intranet",
  ".corp",
];
const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "instance-data",
]);

export function validateUrlSyntax(raw, { allowHttp = true } = {}) {
  if (typeof raw !== "string") return { ok: false, error: "invalid_url_type" };
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return { ok: false, error: "invalid_url_length" };
  for (const char of trimmed) {
    const code = char.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f) return { ok: false, error: "invalid_url_characters" };
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: "invalid_url_syntax" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "unsupported_scheme" };
  }
  if (url.protocol === "http:" && !allowHttp) return { ok: false, error: "http_not_allowed" };
  if (url.username || url.password) return { ok: false, error: "credentials_in_url" };
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) return { ok: false, error: "missing_host" };
  if (BLOCKED_HOSTS.has(hostname) || BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { ok: false, error: "blocked_hostname" };
  }
  const ipVersion = isIP(hostname.replace(/^\[|\]$/g, ""));
  if (ipVersion) {
    const bare = hostname.replace(/^\[|\]$/g, "");
    if (isBlockedAddress(bare)) return { ok: false, error: "blocked_address" };
  } else {
    if (!hostname.includes(".")) return { ok: false, error: "single_label_host" };
    if (!/^[a-z0-9.-]+$/.test(hostname)) return { ok: false, error: "invalid_hostname" };
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    return { ok: false, error: "blocked_port" };
  }
  return { ok: true, url };
}

export async function resolvePublicHost(hostname, lookupImpl = dnsLookup) {
  if (!hostname) return { ok: false, error: "missing_host" };
  const bare = hostname.replace(/^\[|\]$/g, "");
  if (isIP(bare)) {
    return isBlockedAddress(bare)
      ? { ok: false, error: "blocked_address" }
      : { ok: true, addresses: [{ address: bare, family: isIP(bare) }] };
  }
  let records;
  try {
    records = await lookupImpl(bare, { all: true, verbatim: true });
  } catch {
    return { ok: false, error: "dns_resolution_failed" };
  }
  const list = Array.isArray(records) ? records : [records];
  if (list.length === 0) return { ok: false, error: "dns_no_records" };
  for (const record of list) {
    const address = typeof record === "string" ? record : record?.address;
    if (!address || isBlockedAddress(address)) {
      return { ok: false, error: "blocked_resolved_address" };
    }
  }
  return { ok: true, addresses: list };
}

export async function validatePublicUrl(raw, options = {}) {
  const syntax = validateUrlSyntax(raw, options);
  if (!syntax.ok) return syntax;
  const resolved = await resolvePublicHost(syntax.url.hostname, options.lookup);
  if (!resolved.ok) return resolved;
  return { ok: true, url: syntax.url, addresses: resolved.addresses };
}
