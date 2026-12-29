import { readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { join } from "node:path";
import { validatePublicUrl } from "./security.mjs";

export const DEFAULT_USER_AGENT =
  "ContestAtlasPatrol/1.0 (public read-only schedule check; no credentials)";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function headersFromRaw(rawHeaders) {
  const headers = {};
  for (const [key, value] of Object.entries(rawHeaders || {})) {
    headers[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value ?? "");
  }
  return headers;
}

function pinnedLookup(addresses) {
  return (hostname, options, callback) => {
    let opts = options;
    let cb = callback;
    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }
    const family = opts?.family;
    const candidates = addresses.filter((record) => !family || record.family === family);
    const chosen = candidates.length > 0 ? candidates : addresses;
    if (opts?.all) {
      cb(null, chosen);
    } else {
      cb(null, chosen[0].address, chosen[0].family);
    }
  };
}

function httpRequest(url, { headers, timeoutMs, maxBytes, addresses }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const bareHost = url.hostname.replace(/^\[|\]$/g, "");
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: bareHost,
        port: url.port ? Number(url.port) : undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers,
        timeout: timeoutMs,
        lookup: pinnedLookup(addresses),
        servername: url.protocol === "https:" ? bareHost : undefined,
      },
      (res) => {
        const chunks = [];
        let total = 0;
        let aborted = false;
        res.on("data", (chunk) => {
          if (aborted) return;
          total += chunk.length;
          if (total > maxBytes) {
            aborted = true;
            res.destroy();
            req.destroy();
            finish(resolve, {
              statusCode: 0,
              headers: headersFromRaw(res.headers),
              body: Buffer.alloc(0),
              bytes: total,
              reason: "response_too_large",
            });
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          finish(resolve, {
            statusCode: res.statusCode ?? 0,
            headers: headersFromRaw(res.headers),
            body: Buffer.concat(chunks),
            bytes: total,
            reason: null,
          });
        });
        res.on("error", (error) => {
          finish(reject, error);
        });
      },
    );
    req.on("timeout", () => {
      const error = new Error("request timeout");
      error.code = "ETIMEDOUT";
      req.destroy(error);
    });
    req.on("error", (error) => finish(reject, error));
    req.end();
  });
}

function errorReason(error) {
  const code = error?.code || "";
  if (code === "ETIMEDOUT" || /timeout/i.test(String(error?.message || ""))) return "timeout";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "dns_resolution_failed";
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EPIPE") return "network_error";
  return "network_error";
}

function normalizeResponse(response, fallbackBytes) {
  const bodyBuffer = Buffer.isBuffer(response.body)
    ? response.body
    : Buffer.from(String(response.body ?? ""), "utf8");
  const status = Number(response.statusCode || response.status || 0);
  return {
    status,
    headers: headersFromRaw(response.headers),
    body: bodyBuffer,
    bytes: bodyBuffer.length || Number(fallbackBytes || 0),
    reason: response.reason || null,
  };
}

/**
 * Public, read-only, redirect-checked GET. Never sends credentials/cookies,
 * re-validates every redirect target, and pins the validated address for the
 * actual connection.
 */
export async function safeFetch(rawUrl, options = {}) {
  const {
    headers: extraHeaders = {},
    validators = null,
    timeoutMs = 15000,
    maxBytes = 1024 * 1024,
    maxRedirects = 3,
    allowHttp = true,
    lookup,
    requestImpl = null,
  } = options;

  let currentRaw = rawUrl;
  let requestCount = 0;
  let bytesTotal = 0;
  let redirects = 0;

  while (true) {
    const validation = await validatePublicUrl(currentRaw, { allowHttp, lookup });
    if (!validation.ok) {
      return {
        ok: false,
        status: 0,
        reason: validation.error,
        retryable: false,
        stop: validation.error === "blocked_hostname" || validation.error === "blocked_address" ||
          validation.error === "blocked_resolved_address",
        request_count: requestCount,
        bytes: bytesTotal,
        headers: {},
        body: null,
      };
    }
    const url = validation.url;
    const headers = {
      "user-agent": DEFAULT_USER_AGENT,
      accept: extraHeaders.accept || "application/xml, text/html, application/json;q=0.9, */*;q=0.1",
      "accept-encoding": "identity",
      ...extraHeaders,
    };
    if (validators?.etag) headers["if-none-match"] = validators.etag;
    if (validators?.lastModified) headers["if-modified-since"] = validators.lastModified;

    requestCount += 1;
    let raw;
    try {
      if (requestImpl) {
        raw = await requestImpl(url, {
          headers,
          timeoutMs,
          maxBytes,
          addresses: validation.addresses,
        });
      } else {
        raw = await httpRequest(url, {
          headers,
          timeoutMs,
          maxBytes,
          addresses: validation.addresses,
        });
      }
    } catch (error) {
      return {
        ok: false,
        status: 0,
        reason: errorReason(error),
        retryable: true,
        stop: false,
        request_count: requestCount,
        bytes: bytesTotal,
        headers: {},
        body: null,
      };
    }

    const response = normalizeResponse(raw, 0);
    bytesTotal += response.bytes;
    if (response.reason === "response_too_large" || response.body.length > maxBytes) {
      return {
        ok: false,
        status: response.status,
        reason: "response_too_large",
        retryable: false,
        stop: false,
        request_count: requestCount,
        bytes: bytesTotal,
        headers: response.headers,
        body: null,
      };
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.location;
      if (!location) {
        return {
          ok: false,
          status: response.status,
          reason: "redirect_missing_location",
          retryable: false,
          stop: false,
          request_count: requestCount,
          bytes: bytesTotal,
          headers: response.headers,
          body: null,
        };
      }
      if (redirects >= maxRedirects) {
        return {
          ok: false,
          status: response.status,
          reason: "redirect_limit",
          retryable: false,
          stop: false,
          request_count: requestCount,
          bytes: bytesTotal,
          headers: response.headers,
          body: null,
        };
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, url).toString();
      } catch {
        return {
          ok: false,
          status: response.status,
          reason: "redirect_invalid_location",
          retryable: false,
          stop: false,
          request_count: requestCount,
          bytes: bytesTotal,
          headers: response.headers,
          body: null,
        };
      }
      if (url.protocol === "https:" && nextUrl.startsWith("http://")) {
        return {
          ok: false,
          status: response.status,
          reason: "redirect_downgrade_blocked",
          retryable: false,
          stop: true,
          request_count: requestCount,
          bytes: bytesTotal,
          headers: response.headers,
          body: null,
        };
      }
      redirects += 1;
      currentRaw = nextUrl;
      continue;
    }

    if (response.status === 304) {
      return {
        ok: true,
        notModified: true,
        status: 304,
        reason: null,
        retryable: false,
        stop: false,
        request_count: requestCount,
        bytes: bytesTotal,
        headers: response.headers,
        body: null,
      };
    }

    if (response.status >= 200 && response.status < 300) {
      return {
        ok: true,
        notModified: false,
        status: response.status,
        reason: null,
        retryable: false,
        stop: false,
        request_count: requestCount,
        bytes: bytesTotal,
        headers: response.headers,
        body: response.body,
      };
    }

    if (response.status === 403 || response.status === 429) {
      return {
        ok: false,
        status: response.status,
        reason: `http_${response.status}`,
        retryable: false,
        stop: true,
        request_count: requestCount,
        bytes: bytesTotal,
        headers: response.headers,
        body: null,
      };
    }

    return {
      ok: false,
      status: response.status,
      reason: response.status ? `http_${response.status}` : "http_failure",
      retryable: response.status === 408 || response.status >= 500,
      stop: false,
      request_count: requestCount,
      bytes: bytesTotal,
      headers: response.headers,
      body: null,
    };
  }
}

export function fixtureKey(sourceId) {
  return String(sourceId).replace(/[^a-zA-Z0-9._-]/g, "_");
}

/**
 * Deterministic local fixture fetcher used by tests and offline verification.
 * `<key>.body` + optional `<key>.json` metadata. Supports ETag/Last-Modified
 * conditionals, non-2xx statuses and response size limits without a network.
 */
export function createFixtureFetcher(dir) {
  return async function fixtureFetch(source, options = {}) {
    const key = fixtureKey(source.id);
    const metaPath = join(dir, `${key}.json`);
    const bodyPath = join(dir, `${key}.body`);
    let meta = {};
    try {
      meta = JSON.parse(await readFile(metaPath, "utf8"));
    } catch {
      meta = {};
    }
    const status = Number(meta.status || 200);
    const headers = {};
    for (const [k, v] of Object.entries(meta.headers || {})) headers[k.toLowerCase()] = String(v);
    if (meta.etag) headers.etag = meta.etag;
    if (meta.lastModified) headers["last-modified"] = meta.lastModified;
    if (meta.contentType) headers["content-type"] = meta.contentType;
    const requestHeaders = options.headers || {};
    if (status === 200) {
      const etagMatch =
        headers.etag && requestHeaders["if-none-match"] && requestHeaders["if-none-match"] === headers.etag;
      const modifiedMatch =
        headers["last-modified"] &&
        requestHeaders["if-modified-since"] &&
        requestHeaders["if-modified-since"] === headers["last-modified"];
      if (meta.conditional304 !== false && (etagMatch || modifiedMatch)) {
        return {
          ok: true,
          notModified: true,
          status: 304,
          reason: null,
          retryable: false,
          stop: false,
          request_count: 1,
          bytes: 0,
          headers,
          body: null,
        };
      }
    }
    if (status === 304) {
      return {
        ok: true,
        notModified: true,
        status: 304,
        reason: null,
        retryable: false,
        stop: false,
        request_count: 1,
        bytes: 0,
        headers,
        body: null,
      };
    }
    if (status === 403 || status === 429) {
      return {
        ok: false,
        status,
        reason: `http_${status}`,
        retryable: false,
        stop: true,
        request_count: 1,
        bytes: 0,
        headers,
        body: null,
      };
    }
    if (status < 200 || status >= 300) {
      return {
        ok: false,
        status,
        reason: status ? `http_${status}` : "fixture_failure",
        retryable: Boolean(meta.retryable) || status === 408 || status >= 500,
        stop: false,
        request_count: 1,
        bytes: 0,
        headers,
        body: null,
      };
    }
    let body;
    try {
      body = await readFile(bodyPath);
    } catch {
      return {
        ok: false,
        status: 0,
        reason: "fixture_missing",
        retryable: false,
        stop: true,
        request_count: 1,
        bytes: 0,
        headers,
        body: null,
      };
    }
    const maxBytes = options.maxBytes || 1024 * 1024;
    if (body.length > maxBytes) {
      return {
        ok: false,
        status: 200,
        reason: "response_too_large",
        retryable: false,
        stop: false,
        request_count: 1,
        bytes: body.length,
        headers,
        body: null,
      };
    }
    return {
      ok: true,
      notModified: false,
      status: 200,
      reason: null,
      retryable: false,
      stop: false,
      request_count: 1,
      bytes: body.length,
      headers,
      body,
    };
  };
}

export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  async function run() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: workerCount }, () => run()));
  return results;
}
