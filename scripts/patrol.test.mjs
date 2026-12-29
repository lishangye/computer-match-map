import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSourceList, parseSourcePayload, TRUSTED_SOURCES } from "./patrol/lib/adapters.mjs";
import {
  acquireLock,
  assertCacheDirOutsideRepo,
  backoffHoursFor,
  computeFailureUpdate,
  invalidateEntryIfNeeded,
  loadState,
  writeStateAtomic,
} from "./patrol/lib/cache.mjs";
import { createFixtureFetcher, safeFetch } from "./patrol/lib/fetch.mjs";
import { PatrolInputError, runPatrol, sanitizeInput } from "./patrol/lib/patrol.mjs";
import {
  isBlockedAddress,
  resolvePublicHost,
  validatePublicUrl,
  validateUrlSyntax,
} from "./patrol/lib/security.mjs";
import {
  canonicalUrl,
  parseEnglishDate,
  parseOffsetDateTime,
  parseOffsetToShanghai,
  parseStrictDate,
  slugifyTitle,
  stableStringify,
} from "./patrol/lib/util.mjs";

const CLI = fileURLToPath(new URL("./patrol/cli.mjs", import.meta.url));
const FIXTURE_DIR = fileURLToPath(new URL("./patrol/fixtures/offline/", import.meta.url));
const FIXTURE_INPUT = join(FIXTURE_DIR, "input.json");

let root;

before(async () => {
  root = await mkdtemp(join(tmpdir(), "atlas-patrol-test-"));
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

async function freshDir(name) {
  return mkdtemp(join(root, `${name}-`));
}

function baseInput(overrides = {}) {
  return {
    slug: "demo-contest",
    name_zh: "示例赛事",
    periodic: false,
    official_url: "https://atcoder.jp/contests/abc491",
    extra_links: [],
    season: [
      {
        year: 2027,
        phase: "contest",
        start: "2027-01-02",
        end: "2027-01-02",
        start_time: "20:00",
        end_time: "21:40",
        note_zh: "",
        event_id: "atcoder:abc491",
      },
    ],
    ...overrides,
  };
}

function atCoderHtml(rows) {
  return `<!DOCTYPE html><html><head><title>Present Contests - AtCoder</title></head><body>
<div id="contest-table-upcoming"><h3>Upcoming Contests</h3><table><tbody>
${rows
  .map(
    (row) => `<tr>
<td>${row.time === undefined ? "<time class='fixtime'>2027-01-02 21:00:00+0900</time>" : `<time class='fixtime'>${row.time}</time>`}</td>
<td><a href="/contests/${row.id}">${row.title || `AtCoder Contest ${row.id}`}</a></td>
<td class="text-center">${row.duration || "01:40"}</td>
</tr>`,
  )
  .join("\n")}
</tbody></table></div>
<div id="contest-table-recent"><h3>Recent Contests</h3></div></body></html>`;
}

function rssXml(items) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Fixture feed</title><link>https://hackathontracker.com/</link>
${items
  .map(
    (item) => `<item><title>${item.title}</title><link>${item.link}</link><guid isPermaLink="false">${item.guid}</guid><pubDate>${item.pubDate || "Mon, 28 Dec 2026 12:00:00 GMT"}</pubDate><description>${item.description}</description></item>`,
  )
  .join("\n")}
</channel></rss>`;
}

function ctftimeJson(events) {
  return JSON.stringify(events, null, 2);
}

async function writeFixture(dir, sourceId, body, meta = {}) {
  const key = sourceId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const finalMeta = {
    status: 200,
    contentType: "text/plain; charset=utf-8",
    ...meta,
  };
  await writeFile(join(dir, `${key}.body`), body, "utf8");
  await writeFile(join(dir, `${key}.json`), JSON.stringify(finalMeta), "utf8");
}

function officialHtml(title, text) {
  return `<!DOCTYPE html><html><head><title>${title}</title></head><body><main><h1>${title}</h1><p>${text}</p><p>Additional readable contest rules and schedule details for participants and teams.</p></main></body></html>`;
}

function findEntry(report, collection, predicate) {
  return report[collection].find(predicate);
}

describe("patrol input validation and sanitization", () => {
  it("accepts array, {contests}, and single object and drops unknown fields", () => {
    const sanitized = sanitizeInput([
      {
        ...baseInput(),
        unknown_field: "drop me",
        season: [{ ...baseInput().season[0], note_en: "ignored" }],
      },
    ]);
    assert.equal(sanitized.length, 1);
    assert.equal(sanitized[0].slug, "demo-contest");
    assert.equal("unknown_field" in sanitized[0], false);
    assert.equal(sanitized[0].season[0].note_en, "ignored");

    const wrapped = sanitizeInput({ contests: [baseInput({ slug: "wrapped" })] });
    assert.equal(wrapped[0].slug, "wrapped");
    const single = sanitizeInput(baseInput({ slug: "single" }));
    assert.equal(single[0].slug, "single");
  });

  it("allows missing optional fields without inventing values", () => {
    const sanitized = sanitizeInput({ slug: "minimal", name_zh: "最小记录" });
    assert.equal(sanitized[0].periodic, false);
    assert.equal(sanitized[0].official_url, null);
    assert.deepEqual(sanitized[0].season, []);
    assert.deepEqual(sanitized[0].extra_links, []);
    assert.equal(sanitized[0].prize_usd, null);
  });

  it("rejects malformed shapes, duplicate slugs, invalid dates/times/enums", () => {
    assert.throws(() => sanitizeInput({}), PatrolInputError);
    assert.throws(() => sanitizeInput([]), PatrolInputError);
    assert.throws(() => sanitizeInput("not json"), PatrolInputError);
    assert.throws(
      () => sanitizeInput([baseInput(), baseInput()]),
      (error) => error.details.some((item) => item.error === "duplicate_slug"),
    );
    assert.throws(
      () => sanitizeInput(baseInput({ slug: "Bad Slug" })),
      (error) => error.details.some((item) => item.error === "invalid_slug"),
    );
    assert.throws(
      () =>
        sanitizeInput(
          baseInput({
            season: [{ phase: "contest", start: "2026-02-30", end: "2026-03-01" }],
          }),
        ),
      (error) => error.details.some((item) => item.error === "invalid_date"),
    );
    assert.throws(
      () =>
        sanitizeInput(
          baseInput({
            season: [{ phase: "contest", start: "2026-05-02", end: "2026-05-01" }],
          }),
        ),
      (error) => error.details.some((item) => item.error === "end_before_start"),
    );
    assert.throws(
      () =>
        sanitizeInput(
          baseInput({
            season: [{ phase: "nope", start: "2026-05-01", end: "2026-05-01" }],
          }),
        ),
      (error) => error.details.some((item) => item.error === "invalid_phase"),
    );
    assert.throws(
      () =>
        sanitizeInput(
          baseInput({
            season: [
              {
                phase: "contest",
                start: "2026-05-01",
                end: "2026-05-01",
                start_time: "25:99",
              },
            ],
          }),
        ),
      (error) => error.details.some((item) => item.error === "invalid_time"),
    );
    assert.throws(
      () => sanitizeInput(baseInput({ prize_usd: -1 })),
      (error) => error.details.some((item) => item.error === "must_be_non_negative_number"),
    );
    assert.throws(
      () => sanitizeInput(baseInput({ extra_links: "not-array" })),
      (error) => error.details.some((item) => item.error === "must_be_array"),
    );
  });

  it("rejects credentials, private/metadata/local links and non-http(s) links", () => {
    const badLinks = [
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.5/",
      "http://192.168.1.2/",
      "http://[::1]/",
      "http://localhost/",
      "http://metadata.google.internal/",
      "https://user:pass@example.org/contest",
      "ftp://example.org/contest",
      "javascript:alert(1)",
      "http://example.org:8080/contest",
    ];
    for (const link of badLinks) {
      assert.throws(
        () => sanitizeInput(baseInput({ official_url: link })),
        PatrolInputError,
        `expected rejection for ${link}`,
      );
      assert.throws(
        () => sanitizeInput(baseInput({ extra_links: [{ href: link }] })),
        PatrolInputError,
        `expected extra_links rejection for ${link}`,
      );
    }
    const sanitized = sanitizeInput(
      baseInput({
        official_url: "https://example.org/demo/",
        extra_links: ["https://example.org/a?utm_source=x", { href: "https://example.org/b" }],
      }),
    );
    assert.equal(sanitized[0].official_url, "https://example.org/demo");
    assert.deepEqual(sanitized[0].extra_links, ["https://example.org/a", "https://example.org/b"]);
  });
});

describe("patrol timezone, dates and source adapters", () => {
  it("converts JST and UTC instants to Asia/Shanghai dates/times", () => {
    const atcoder = parseOffsetToShanghai("2027-01-02 21:00:00+0900");
    assert.deepEqual(
      { date: atcoder.date, time: atcoder.time, utc: atcoder.utc },
      { date: "2027-01-02", time: "20:00", utc: "2027-01-02T12:00:00.000Z" },
    );
    const crossing = parseOffsetToShanghai("2026-12-29T16:30:00+00:00");
    assert.equal(crossing.date, "2026-12-30");
    assert.equal(crossing.time, "00:30");
    const offsetNoColon = parseOffsetToShanghai("2026-01-01T00:00:00+0800");
    assert.equal(offsetNoColon.utc, "2025-12-31T16:00:00.000Z");
    assert.equal(parseOffsetDateTime("2026-02-30 10:00:00+0900"), null);
    assert.equal(parseOffsetDateTime("not a date"), null);
    assert.equal(parseStrictDate("2026-02-30"), null);
    assert.equal(parseStrictDate("2026-02-28"), "2026-02-28");
    assert.equal(parseEnglishDate("Closes Feb 30, 2027"), null);
    assert.equal(parseEnglishDate("Closes Jan 9, 2027"), "2027-01-09");
  });

  it("parses HackathonTracker RSS fixtures with native IDs and dedupe fields", () => {
    const source = TRUSTED_SOURCES.find((item) => item.id === "hackathon-tracker-best-odds");
    const xml = rssXml([
      {
        title: "CruzHacks 2027",
        link: "https://cruzhacks27.devpost.com/",
        guid: "devpost:30119",
        description: "$80,000 in prizes · 16 signed up · Closes Jan 17, 2027",
      },
    ]);
    const parsed = parseSourcePayload(source, Buffer.from(xml), {});
    assert.equal(parsed.ok, true);
    assert.equal(parsed.observations.length, 1);
    const [obs] = parsed.observations;
    assert.equal(obs.event_id, "hackathontracker:devpost:30119");
    assert.equal(obs.native_id, "devpost:30119");
    assert.equal(obs.fields.prize_usd, 80000);
    assert.equal(obs.fields.season.end, "2027-01-17");
    assert.equal(obs.fields.season.start, null);
    assert.equal(obs.fields.season.date_confidence, "date_only");
  });

  it("flags missing close date as uncertain and rejects HTML instead of RSS", () => {
    const source = TRUSTED_SOURCES.find((item) => item.id === "hackathon-tracker-new");
    const parsed = parseSourcePayload(
      source,
      Buffer.from(
        rssXml([
          {
            title: "No close date",
            link: "https://example.org/hack",
            guid: "devpost:1",
            description: "Rolling admissions",
          },
        ]),
      ),
      {},
    );
    assert.equal(parsed.ok, true);
    assert.equal(parsed.observations.length, 0);
    assert.equal(parsed.uncertain.length, 1);
    assert.equal(parsed.uncertain[0].reason, "uncertain_time");

    const html = parseSourcePayload(source, Buffer.from("<!doctype html><html>403</html>"), {});
    assert.equal(html.ok, false);
    assert.equal(html.reason, "html_instead_of_rss");
  });

  it("parses AtCoder upcoming schedule and converts timezone/duration", () => {
    const source = TRUSTED_SOURCES.find((item) => item.id === "atcoder-upcoming");
    const html = atCoderHtml([
      { time: "2027-01-02 21:00:00+0900", id: "abc491", duration: "01:40" },
    ]);
    const parsed = parseSourcePayload(source, Buffer.from(html), {});
    assert.equal(parsed.ok, true);
    const [obs] = parsed.observations;
    assert.equal(obs.event_id, "atcoder:abc491");
    assert.equal(obs.fields.season.start, "2027-01-02");
    assert.equal(obs.fields.season.end, "2027-01-02");
    assert.equal(obs.fields.season.start_time, "20:00");
    assert.equal(obs.fields.season.end_time, "21:40");
    assert.equal(obs.fields.official_url, "https://atcoder.jp/contests/abc491");
  });

  it("parses CTFtime API and rejects bad payloads/JS shells/uncertain times", () => {
    const source = TRUSTED_SOURCES.find((item) => item.id === "ctftime-events");
    const parsed = parseSourcePayload(
      source,
      Buffer.from(
        ctftimeJson([
          {
            id: 77,
            title: "Fixture CTF",
            ctftime_url: "https://ctftime.org/event/77/",
            start: "2026-12-29T16:30:00+00:00",
            finish: "2026-12-30T18:00:00+00:00",
          },
          { id: 78, title: "Broken time", start: "bad", finish: "bad" },
        ]),
      ),
      {},
    );
    assert.equal(parsed.ok, true);
    assert.equal(parsed.observations.length, 1);
    assert.equal(parsed.observations[0].fields.season.start, "2026-12-30");
    assert.equal(parsed.observations[0].fields.season.start_time, "00:30");
    assert.equal(parsed.uncertain.length, 1);
    assert.equal(parsed.uncertain[0].reason, "uncertain_time");

    const badJson = parseSourcePayload(source, Buffer.from("<html>403</html>"), {});
    assert.equal(badJson.ok, false);
    assert.equal(badJson.reason, "html_instead_of_json");
    const notArray = parseSourcePayload(source, Buffer.from('{"error":"x"}'), {});
    assert.equal(notArray.ok, false);
  });

  it("detects JS shells and caps items with skipped records", () => {
    const official = {
      id: "official:demo",
      kind: "official",
      slug: "demo",
      configVersion: 1,
    };
    const shell = parseSourcePayload(
      official,
      Buffer.from('<html><body><div id="root"></div><script>app()</script><noscript>Please enable JavaScript</noscript></body></html>'),
      { source: official, contest: { slug: "demo" }, headers: {} },
    );
    assert.equal(shell.ok, false);
    assert.equal(shell.reason, "js_shell");

    const page = parseSourcePayload(
      official,
      Buffer.from(officialHtml("Demo Contest", "Contest dates: 2026-05-01 to 2026-05-02. Registration closes 2026-04-20.")),
      { source: official, contest: { slug: "demo" }, headers: { date: "Mon, 28 Dec 2026 22:00:00 GMT" } },
    );
    assert.equal(page.ok, true);
    assert.deepEqual(page.official.key_dates, ["2026-04-20", "2026-05-01", "2026-05-02"]);
    assert.equal(page.official.excerpt.length <= 220, true);
    assert.equal(page.official.source_time, "Mon, 28 Dec 2026 22:00:00 GMT");

    const atcoder = TRUSTED_SOURCES.find((item) => item.id === "atcoder-upcoming");
    const full = parseSourcePayload(
      atcoder,
      Buffer.from(
        atCoderHtml([
          { id: "abc1", time: "2027-01-02 21:00:00+0900" },
          { id: "abc2", time: "2027-01-03 21:00:00+0900" },
        ]),
      ),
      {},
    );
    assert.equal(full.observations.length, 2);
    assert.deepEqual(full.skipped_items, []);

    const atcoderShell = parseSourcePayload(atcoder, Buffer.from("<html><noscript>Please enable JavaScript</noscript></html>"), {});
    assert.equal(atcoderShell.ok, false);
    assert.equal(atcoderShell.reason, "js_shell");
  });

  it("has deterministic URL slug and JSON helpers", () => {
    assert.equal(canonicalUrl("HTTPS://Example.ORG/path/?utm_source=x&b=2&a=1#frag"), "https://example.org/path?a=1&b=2");
    assert.match(slugifyTitle("Hacksprint 3.0", "event:1"), /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(stableStringify({ b: 1, a: { d: 2, c: 3 } }), stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
  });
});

describe("patrol network safety and cache primitives", () => {
  it("blocks private, loopback, link-local, metadata and mapped addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fe80::1",
      "fc00::1",
      "::ffff:127.0.0.1",
      "2001:db8::1",
    ]) {
      assert.equal(isBlockedAddress(address), true, address);
    }
    assert.equal(isBlockedAddress("8.8.8.8"), false);
    assert.equal(isBlockedAddress("1.1.1.1"), false);
    assert.equal(isBlockedAddress("2606:4700:4700::1111"), false);
  });

  it("validates URL syntax and DNS resolution against private targets", async () => {
    assert.equal(validateUrlSyntax("https://ctftime.org/api/v1/events/").ok, true);
    assert.equal(validateUrlSyntax("http://example.org/").ok, true);
    assert.equal(validateUrlSyntax("https://example.org/", { allowHttp: false }).ok, true);
    assert.equal(validateUrlSyntax("http://example.org/", { allowHttp: false }).error, "http_not_allowed");

    const blocked = await validatePublicUrl("https://evil.example/", {
      lookup: async () => [{ address: "10.0.0.5", family: 4 }],
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error, "blocked_resolved_address");
    const mixed = await resolvePublicHost("evil.example", async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    assert.equal(mixed.ok, false);
    const failed = await resolvePublicHost("down.example", async () => {
      throw new Error("ENOTFOUND");
    });
    assert.equal(failed.error, "dns_resolution_failed");
  });

  it("safeFetch enforces redirect revalidation, headers, caps and status semantics", async () => {
    const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const seen = [];
    const ok = await safeFetch("https://public.example/feed", {
      lookup,
      validators: { etag: '"v1"', lastModified: "Mon, 28 Dec 2026 22:00:00 GMT" },
      requestImpl: async (url, { headers }) => {
        seen.push({ url: url.toString(), headers });
        return { statusCode: 200, headers: { "content-type": "application/xml", etag: '"v2"' }, body: "<rss/>" };
      },
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.body.toString(), "<rss/>");
    assert.equal(seen[0].headers["if-none-match"], '"v1"');
    assert.equal(seen[0].headers["if-modified-since"], "Mon, 28 Dec 2026 22:00:00 GMT");
    assert.equal(seen[0].headers.authorization, undefined);
    assert.equal(seen[0].headers.cookie, undefined);
    assert.match(seen[0].headers["user-agent"], /ContestAtlasPatrol/);

    const notModified = await safeFetch("https://public.example/feed", {
      lookup,
      validators: { etag: '"v1"' },
      requestImpl: async () => ({ statusCode: 304, headers: { etag: '"v1"' }, body: "" }),
    });
    assert.equal(notModified.ok, true);
    assert.equal(notModified.notModified, true);

    let redirectCalls = 0;
    const toPrivate = await safeFetch("https://public.example/start", {
      lookup: async (hostname) =>
        hostname === "private.example"
          ? [{ address: "127.0.0.1", family: 4 }]
          : [{ address: "93.184.216.34", family: 4 }],
      requestImpl: async () => {
        redirectCalls += 1;
        return { statusCode: 302, headers: { location: "https://localhost/secret" }, body: "" };
      },
    });
    assert.equal(toPrivate.ok, false);
    assert.equal(toPrivate.reason, "blocked_hostname");
    assert.equal(redirectCalls, 1);

    const downgrade = await safeFetch("https://public.example/start", {
      lookup,
      requestImpl: async () => ({ statusCode: 301, headers: { location: "http://public.example/insecure" }, body: "" }),
    });
    assert.equal(downgrade.reason, "redirect_downgrade_blocked");

    const credentialRedirect = await safeFetch("https://public.example/start", {
      lookup,
      requestImpl: async () => ({
        statusCode: 302,
        headers: { location: "https://user:pass@public.example/x" },
        body: "",
      }),
    });
    assert.equal(credentialRedirect.reason, "credentials_in_url");

    const loop = await safeFetch("https://public.example/loop", {
      lookup,
      maxRedirects: 2,
      requestImpl: async () => ({ statusCode: 302, headers: { location: "/loop" }, body: "" }),
    });
    assert.equal(loop.reason, "redirect_limit");

    const tooLarge = await safeFetch("https://public.example/big", {
      lookup,
      maxBytes: 5,
      requestImpl: async () => ({ statusCode: 200, headers: {}, body: "1234567890" }),
    });
    assert.equal(tooLarge.ok, false);
    assert.equal(tooLarge.reason, "response_too_large");

    const forbidden = await safeFetch("https://public.example/no", {
      lookup,
      requestImpl: async () => ({ statusCode: 403, headers: {}, body: "" }),
    });
    assert.equal(forbidden.stop, true);
    assert.equal(forbidden.retryable, false);
    const throttled = await safeFetch("https://public.example/no", {
      lookup,
      requestImpl: async () => ({ statusCode: 429, headers: {}, body: "" }),
    });
    assert.equal(throttled.stop, true);
    const serverError = await safeFetch("https://public.example/no", {
      lookup,
      requestImpl: async () => ({ statusCode: 503, headers: {}, body: "" }),
    });
    assert.equal(serverError.retryable, true);
    const timeout = await safeFetch("https://public.example/slow", {
      lookup,
      requestImpl: async () => {
        const error = new Error("timeout");
        error.code = "ETIMEDOUT";
        throw error;
      },
    });
    assert.equal(timeout.reason, "timeout");
    assert.equal(timeout.retryable, true);
  });

  it("computes 24/48/72h backoff, stop windows and cache invalidation", () => {
    assert.deepEqual([1, 2, 3, 4].map(backoffHoursFor), [24, 48, 72, 72]);
    const now = Date.parse("2026-12-29T10:00:00Z");
    const first = computeFailureUpdate(null, { reason: "http_500", status: 500, stop: false }, now);
    assert.equal(first.backoff_until, "2026-12-30T10:00:00.000Z");
    const second = computeFailureUpdate(first, { reason: "http_500", status: 500, stop: false }, now);
    assert.equal(second.failures, 2);
    assert.equal(second.backoff_until, "2026-12-31T10:00:00.000Z");
    const stopped = computeFailureUpdate(null, { reason: "http_429", status: 429, stop: true }, now);
    assert.equal(stopped.stopped, true);
    assert.equal(stopped.stopped_until, "2027-01-01T10:00:00.000Z");

    const source = { configVersion: 2, url: "https://new.example/feed", dynamicUrl: false };
    assert.equal(
      invalidateEntryIfNeeded({ configVersion: 1, url: "https://old.example/feed" }, source).reason,
      "source_config_version_changed",
    );
    assert.equal(
      invalidateEntryIfNeeded({ configVersion: 2, url: "https://old.example/feed" }, source).reason,
      "source_url_changed",
    );
    assert.equal(
      invalidateEntryIfNeeded({ configVersion: 2, url: "https://old.example/feed" }, { ...source, dynamicUrl: true })
        .invalidated,
      false,
    );
  });

  it("handles concurrent cache locks, stale locks and interrupted atomic writes", async () => {
    const dir = await freshDir("cache-lock");
    const now = Date.now();
    const first = await acquireLock(dir, { nowMs: now });
    assert.equal(first.ok, true);
    const second = await acquireLock(dir, { nowMs: now + 1000 });
    assert.equal(second.ok, false);
    assert.equal(second.reason, "cache_locked");
    await first.release();
    const third = await acquireLock(dir, { nowMs: now + 1000 });
    assert.equal(third.ok, true);
    await third.release();

    await writeFile(
      join(dir, "state.lock"),
      JSON.stringify({ token: "stale", pid: 99999, createdMs: now - 20 * 60 * 1000 }),
      "utf8",
    );
    const recovered = await acquireLock(dir, { nowMs: now });
    assert.equal(recovered.ok, true);
    await recovered.release();

    const stateDir = await freshDir("cache-atomic");
    const original = {
      schema: 1,
      updated_at: "2026-12-29T10:00:00.000Z",
      sources: {},
      pending: { keep: { firstSeenAt: "2026-12-29T10:00:00.000Z" } },
    };
    await writeStateAtomic(stateDir, original);
    const beforeWrite = await readFile(join(stateDir, "state.json"), "utf8");
    const failingFs = {
      mkdir: async () => {},
      writeFile: async (path, data) => {
        await writeFile(path, data, "utf8");
      },
      rename: async () => {
        throw Object.assign(new Error("simulated rename failure"), { code: "EIO" });
      },
      unlink: async (path) => {
        await rm(path, { force: true });
      },
    };
    await assert.rejects(() => writeStateAtomic(stateDir, { ...original, updated_at: "bad" }, { fsImpl: failingFs }));
    assert.equal(await readFile(join(stateDir, "state.json"), "utf8"), beforeWrite);
    const files = await readdir(stateDir);
    assert.equal(files.some((name) => name.startsWith("state.json.tmp-")), false);
    const loaded = await loadState(stateDir);
    assert.equal(loaded.loaded, true);
    assert.deepEqual(loaded.state.pending, original.pending);

    await writeFile(join(stateDir, "state.json"), "{broken", "utf8");
    const corrupt = await loadState(stateDir);
    assert.equal(corrupt.loaded, false);
    assert.equal(corrupt.invalidated, true);
    assert.equal(corrupt.reason, "cache_corrupt_json");
    await writeFile(join(stateDir, "state.json"), JSON.stringify({ schema: 999, sources: {} }), "utf8");
    const schema = await loadState(stateDir);
    assert.equal(schema.invalidated, true);
    assert.equal(schema.reason, "cache_schema_mismatch");

    assert.throws(() => assertCacheDirOutsideRepo(process.cwd()), (error) => error.code === "cache_dir_inside_repo");
    assert.equal(assertCacheDirOutsideRepo(stateDir), stateDir);
  });
});

describe("patrol end-to-end with fixed offline fixtures", () => {
  it("runs first round, 304 rerun, dedupe, approvals and dry-run deterministically", async () => {
    const input = JSON.parse(await readFile(FIXTURE_INPUT, "utf8"));
    const cacheDir = await freshDir("fixed-cache");
    const now = "2026-12-29T10:00:00Z";
    const run1 = await runPatrol({
      input,
      cacheDir,
      fixtureDir: FIXTURE_DIR,
      official: true,
      now,
    });
    assert.equal(run1.dry_run, false);
    assert.equal(run1.summary.sources_fetched, 8);
    assert.equal(run1.summary.http_requests, 8);
    assert.equal(run1.summary.sources_blocked, 0);
    assert.equal(run1.summary.changed, 2);
    assert.equal(run1.summary.conflict, 1);
    assert.equal(run1.summary.new, 3);
    assert.equal(run1.summary.unchanged, 4);
    assert.equal(run1.summary.needs_ai_review, 5);

    const atcoderChanged = findEntry(run1, "changed", (item) => item.event_id === "atcoder:abc491");
    assert.ok(atcoderChanged);
    assert.deepEqual(atcoderChanged.source_ids, ["atcoder-upcoming"]);
    assert.equal(atcoderChanged.approval_required, true);
    assert.equal(atcoderChanged.approval_status, "not_applied");
    const atcoderDiff = Object.fromEntries(atcoderChanged.proposed_diffs.map((d) => [d.path, d]));
    assert.equal(atcoderDiff["season[0].start"].proposed, "2027-01-02");
    assert.equal(atcoderDiff["season[0].start_time"].proposed, "20:00");
    assert.equal(atcoderDiff["season[0].end_time"].proposed, "21:40");

    const hackChanged = findEntry(run1, "changed", (item) => item.event_id === "hackathontracker:devpost:30119");
    assert.ok(hackChanged);
    assert.deepEqual(hackChanged.source_ids, ["hackathon-tracker-best-odds", "hackathon-tracker-new"]);
    assert.ok(hackChanged.proposed_diffs.some((d) => d.path === "prize_usd" && d.proposed === 80000));

    const newIds = run1.new.map((item) => item.event_id).sort();
    assert.deepEqual(newIds, [
      "ctftime:9999",
      "hackathontracker:devfolio:hacksprint-3",
      "hackathontracker:devpost:32308",
    ]);
    const hacksprint = findEntry(run1, "new", (item) => item.event_id === "hackathontracker:devfolio:hacksprint-3");
    assert.deepEqual(hacksprint.source_ids, ["hackathon-tracker-new"]);
    assert.equal(hacksprint.proposed.event_id, hacksprint.event_id);
    assert.equal(hacksprint.approval_status, "not_applied");
    assert.equal(hacksprint.needs_ai_review, true);

    const officialAtcoder = findEntry(
      run1,
      "conflict",
      (item) => item.kind === "official_schedule_review" && item.slug === "atcoder-abc-491-demo",
    );
    assert.ok(officialAtcoder);
    assert.equal(officialAtcoder.review_only, true);
    assert.equal(officialAtcoder.apply_allowed, false);
    assert.ok(officialAtcoder.proposed_diffs.some((d) => d.path === "official.schedule_dates" && d.apply_allowed === false));
    assert.equal(officialAtcoder.proposed_diffs.some((d) => d.path === "season.key_dates"), false);
    assert.equal(
      findEntry(run1, "unchanged", (item) => item.kind === "official" && item.slug === "demo-contest")?.status,
      "unchanged",
    );

    const statePath = join(cacheDir, "state.json");
    const stateText1 = await readFile(statePath, "utf8");
    assert.equal(stateText1.includes("<html"), false);
    assert.equal(stateText1.includes("<script"), false);
    const state = JSON.parse(stateText1);
    assert.equal(state.pending["atcoder:abc491"].firstSeenAt, "2026-12-29T10:00:00.000Z");
    for (const entry of Object.values(state.sources)) {
      if (entry.snapshot?.official) {
        assert.equal(entry.snapshot.official.excerpt.length <= 220, true);
      }
    }

    const run2 = await runPatrol({
      input,
      cacheDir,
      fixtureDir: FIXTURE_DIR,
      official: true,
      force: true,
      now: "2026-12-29T10:05:00Z",
    });
    assert.equal(run2.summary.sources_not_modified, 6);
    assert.equal(run2.summary.sources_ok, 2);
    assert.equal(run2.summary.http_requests, 8);
    assert.equal(run2.summary.changed, 2);
    assert.equal(run2.summary.conflict, 1);
    assert.equal(run2.summary.new, 3);
    assert.equal(run2.summary.unchanged, 4);
    assert.equal(findEntry(run2, "new", (item) => item.event_id === "ctftime:9999").first_seen_at, "2026-12-29T10:00:00.000Z");
    assert.equal(findEntry(run2, "new", (item) => item.event_id === "ctftime:9999").last_seen_at, "2026-12-29T10:05:00.000Z");
    const officialAfter304 = findEntry(
      run2,
      "conflict",
      (item) => item.kind === "official_schedule_review" && item.slug === "atcoder-abc-491-demo",
    );
    assert.ok(officialAfter304);
    assert.equal(officialAfter304.from_retained_snapshot, true);

    const approved = JSON.parse(JSON.stringify(input));
    const atcoderContest = approved.find((item) => item.slug === "atcoder-abc-491-demo");
    atcoderContest.season[0].start = "2027-01-02";
    atcoderContest.season[0].end = "2027-01-02";
    atcoderContest.season[0].start_time = "20:00";
    atcoderContest.season[0].end_time = "21:40";
    const hackContest = approved.find((item) => item.slug === "hack-demo-2027");
    hackContest.prize_usd = 80000;
    const run3 = await runPatrol({
      input: approved,
      cacheDir,
      fixtureDir: FIXTURE_DIR,
      official: true,
      force: true,
      now: "2026-12-29T10:10:00Z",
    });
    assert.equal(run3.changed.some((item) => item.event_id === "atcoder:abc491"), false);
    assert.equal(run3.changed.some((item) => item.event_id === "hackathontracker:devpost:30119"), false);
    assert.equal(
      run3.changed.some((item) => item.kind === "official" && item.slug === "atcoder-abc-491-demo"),
      false,
    );
    assert.equal(
      run3.conflict.some((item) => item.kind === "official_schedule_review" && item.slug === "atcoder-abc-491-demo"),
      false,
    );
    assert.equal(run3.summary.new, 3);
    assert.equal(run3.summary.unchanged, 7);

    const dryCache = await freshDir("fixed-dry");
    const dry = await runPatrol({
      input,
      cacheDir: dryCache,
      fixtureDir: FIXTURE_DIR,
      official: true,
      dryRun: true,
      now,
    });
    assert.equal(dry.dry_run, true);
    assert.equal(dry.summary.cache_written, false);
    assert.equal(dry.summary.changed, 2);
    assert.equal(dry.summary.conflict, 1);
    await assert.rejects(() => readFile(join(dryCache, "state.json"), "utf8"));

    const beforeDry = await readFile(statePath, "utf8");
    await runPatrol({
      input,
      cacheDir,
      fixtureDir: FIXTURE_DIR,
      official: true,
      force: true,
      dryRun: true,
      now: "2026-12-29T10:15:00Z",
    });
    assert.equal(await readFile(statePath, "utf8"), beforeDry);
  });

  it("produces byte-identical reports for repeated fresh offline runs", async () => {
    const args = (cacheDir, out) => [
      CLI,
      "run",
      "--input",
      FIXTURE_INPUT,
      "--cache-dir",
      cacheDir,
      "--fixture-dir",
      FIXTURE_DIR,
      "--official",
      "--now",
      "2026-12-29T10:00:00Z",
      "--out",
      out,
    ];
    const cacheA = await freshDir("repeat-a");
    const cacheB = await freshDir("repeat-b");
    const outA = join(await freshDir("repeat-out-a"), "report.json");
    const outB = join(await freshDir("repeat-out-b"), "report.json");
    const first = spawnSync(process.execPath, args(cacheA, outA), { encoding: "utf8" });
    assert.equal(first.status, 0, first.stderr);
    const second = spawnSync(process.execPath, args(cacheB, outB), { encoding: "utf8" });
    assert.equal(second.status, 0, second.stderr);
    const reportA = await readFile(outA, "utf8");
    const reportB = await readFile(outB, "utf8");
    assert.equal(reportA, reportB);
  });
});

describe("patrol change, conflict, 304, backoff and failure retention", () => {
  it("does not mask unapproved changes behind 304 and clears them after input approval", async () => {
    const dir = await freshDir("change-fixture");
    const cacheDir = await freshDir("change-cache");
    const sourceId = "atcoder-upcoming";
    await writeFixture(dir, sourceId, atCoderHtml([{ id: "abc491", time: "2027-01-02 21:00:00+0900" }]), {
      contentType: "text/html; charset=utf-8",
      etag: '"atcoder-v1"',
    });
    const input = [baseInput()];
    const run1 = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(run1.summary.unchanged, 1);

    const fresh = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(fresh.summary.http_requests, 0);
    assert.equal(fresh.skipped[0].reason, "fresh");
    assert.equal(fresh.unchanged.length, 0);

    const forced304 = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(forced304.summary.sources_not_modified, 1);
    assert.equal(forced304.summary.http_requests, 1);
    assert.equal(forced304.summary.unchanged, 1);

    await writeFixture(dir, sourceId, atCoderHtml([{ id: "abc491", time: "2027-01-03 21:00:00+0900" }]), {
      contentType: "text/html; charset=utf-8",
      etag: '"atcoder-v2"',
    });
    const changed = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T12:00:00Z",
    });
    assert.equal(changed.summary.changed, 1);
    assert.equal(changed.changed[0].event_id, "atcoder:abc491");
    const diffStart = changed.changed[0].proposed_diffs.find((d) => d.path === "season[0].start");
    assert.equal(diffStart.proposed, "2027-01-03");

    const stillChangedOn304 = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T12:05:00Z",
    });
    assert.equal(stillChangedOn304.summary.sources_not_modified, 1);
    assert.equal(stillChangedOn304.summary.changed, 1);
    assert.equal(stillChangedOn304.summary.unchanged, 0);
    assert.equal(stillChangedOn304.changed[0].first_seen_at, "2026-12-29T12:00:00.000Z");
    assert.equal(stillChangedOn304.changed[0].from_retained_snapshot, true);

    const approved = [
      baseInput({
        season: [
          {
            year: 2027,
            phase: "contest",
            start: "2027-01-03",
            end: "2027-01-03",
            start_time: "20:00",
            end_time: "21:40",
            event_id: "atcoder:abc491",
          },
        ],
      }),
    ];
    const resolved = await runPatrol({
      input: approved,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T12:10:00Z",
    });
    assert.equal(resolved.summary.sources_not_modified, 1);
    assert.equal(resolved.summary.changed, 0);
    assert.equal(resolved.summary.unchanged, 1);
  });

  it("does not treat a missing source field as deletion or unchanged-conflict", async () => {
    const dir = await freshDir("missing-field-fixture");
    const cacheDir = await freshDir("missing-field-cache");
    const sourceId = "hackathon-tracker-new";
    await writeFixture(
      dir,
      sourceId,
      rssXml([
        {
          title: "Prize Demo",
          link: "https://example.org/prize",
          guid: "devpost:prize",
          description: "Closes Jan 17, 2027",
        },
      ]),
      { contentType: "application/xml" },
    );
    const input = [
      {
        slug: "prize-demo",
        name_zh: "Prize Demo",
        periodic: false,
        official_url: "https://example.org/prize",
        extra_links: [],
        prize_usd: 5000,
        season: [
          {
            year: 2027,
            phase: "registration",
            start: "2027-01-01",
            end: "2027-01-17",
            event_id: "hackathontracker:devpost:prize",
          },
        ],
      },
    ];
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.unchanged, 1);
    assert.equal(report.summary.conflict, 0);
  });

  it("merges same native ID across feeds and reports conflicting feed fields", async () => {
    const dir = await freshDir("conflict-fixture");
    const cacheDir = await freshDir("conflict-cache");
    await writeFixture(
      dir,
      "hackathon-tracker-new",
      rssXml([
        {
          title: "Conflicting Hack",
          link: "https://example.org/hack",
          guid: "devpost:42",
          description: "$1,000 in prizes · Closes Jan 10, 2027",
        },
      ]),
      { contentType: "application/xml" },
    );
    await writeFixture(
      dir,
      "hackathon-tracker-best-odds",
      rssXml([
        {
          title: "Conflicting Hack",
          link: "https://example.org/hack",
          guid: "devpost:42",
          description: "$1,000 in prizes · Closes Jan 12, 2027",
        },
      ]),
      { contentType: "application/xml" },
    );
    const report = await runPatrol({
      input: [baseInput({ slug: "unrelated", official_url: "https://example.org/unrelated" })],
      cacheDir,
      fixtureDir: dir,
      sources: ["hackathon-tracker-new", "hackathon-tracker-best-odds"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.conflict, 1);
    assert.equal(report.summary.new, 0);
    assert.equal(report.conflict[0].event_id, "hackathontracker:devpost:42");
    assert.deepEqual(report.conflict[0].source_ids, [
      "hackathon-tracker-best-odds",
      "hackathon-tracker-new",
    ]);
    assert.ok(report.conflict[0].proposed_diffs.some((d) => d.path === "season.end" && d.values.length === 2));
    assert.equal(report.conflict[0].needs_ai_review, true);
    assert.equal(report.conflict[0].approval_status, "not_applied");
  });

  it("reports ambiguous matches as conflict", async () => {
    const dir = await freshDir("ambiguous-fixture");
    const cacheDir = await freshDir("ambiguous-cache");
    await writeFixture(dir, "atcoder-upcoming", atCoderHtml([{ id: "abc491", time: "2027-01-02 21:00:00+0900" }]), {
      contentType: "text/html",
    });
    const shared = baseInput().season[0];
    const input = [
      baseInput({ slug: "dup-a", season: [{ ...shared }] }),
      baseInput({ slug: "dup-b", official_url: "https://example.org/b", season: [{ ...shared }] }),
    ];
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.conflict, 1);
    assert.equal(report.conflict[0].field, "slug");
    assert.ok(report.conflict[0].proposed_diffs[0].values.includes("dup-a"));
  });

  it("retries transient failure once, backs off 24-48-72h, stops on 403/429 and keeps snapshots", async () => {
    const dir = await freshDir("failure-fixture");
    const cacheDir = await freshDir("failure-cache");
    const sourceId = "atcoder-upcoming";
    const input = [baseInput()];
    await writeFixture(dir, sourceId, atCoderHtml([{ id: "abc491", time: "2027-01-02 21:00:00+0900" }]), {
      contentType: "text/html",
    });
    const healthy = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(healthy.summary.unchanged, 1);

    await writeFixture(dir, sourceId, "server down", { status: 500, retryable: true });
    const failed = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(failed.summary.http_requests, 2);
    assert.equal(failed.summary.retries, 1);
    assert.equal(failed.summary.sources_blocked, 1);
    assert.equal(failed.blocked[0].reason, "http_500");
    assert.equal(failed.blocked[0].kept_snapshot, true);
    assert.equal(failed.blocked[0].retry_at, "2026-12-30T11:00:00.000Z");
    assert.equal(failed.summary.unchanged, 0);
    assert.equal(failed.changed.length, 0);

    const backedOff = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T12:00:00Z",
    });
    assert.equal(backedOff.summary.http_requests, 0);
    assert.equal(backedOff.skipped[0].reason, "backoff");
    assert.equal(backedOff.skipped[0].retry_at, "2026-12-30T11:00:00.000Z");

    const secondFailure = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-30T11:00:01Z",
    });
    assert.equal(secondFailure.blocked[0].retry_at, "2027-01-01T11:00:01.000Z");
    const thirdFailure = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2027-01-01T11:00:02Z",
    });
    assert.equal(thirdFailure.blocked[0].retry_at, "2027-01-04T11:00:02.000Z");

    const stopDir = await freshDir("stop-fixture");
    const stopCache = await freshDir("stop-cache");
    await writeFixture(stopDir, sourceId, "forbidden", { status: 403 });
    const forbidden = await runPatrol({
      input,
      cacheDir: stopCache,
      fixtureDir: stopDir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(forbidden.summary.http_requests, 1);
    assert.equal(forbidden.summary.retries, 0);
    assert.equal(forbidden.blocked[0].reason, "http_403");
    assert.equal(forbidden.blocked[0].stopped, true);
    assert.equal(forbidden.blocked[0].retry_at, "2027-01-01T10:00:00.000Z");
    const forcedAfterStop = await runPatrol({
      input,
      cacheDir: stopCache,
      fixtureDir: stopDir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T10:30:00Z",
    });
    assert.equal(forcedAfterStop.summary.http_requests, 0);
    assert.equal(forcedAfterStop.skipped[0].reason, "stopped_http_403");

    await writeFixture(stopDir, sourceId, "too many", { status: 429 });
    const throttled = await runPatrol({
      input,
      cacheDir: await freshDir("stop-429-cache"),
      fixtureDir: stopDir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(throttled.summary.http_requests, 1);
    assert.equal(throttled.blocked[0].reason, "http_429");
    assert.equal(throttled.blocked[0].stopped, true);
  });

  it("keeps last trusted snapshot and pending change on parse failure/JS shell/uncertain time", async () => {
    const dir = await freshDir("retain-fixture");
    const cacheDir = await freshDir("retain-cache");
    const input = [baseInput()];
    const sourceId = "atcoder-upcoming";
    await writeFixture(dir, sourceId, atCoderHtml([{ id: "abc491", time: "2027-01-03 21:00:00+0900" }]), {
      contentType: "text/html",
    });
    const pending = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(pending.summary.changed, 1);

    await writeFixture(dir, sourceId, "<html><body>not atcoder</body></html>", {
      contentType: "text/html",
    });
    const parseFailure = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(parseFailure.summary.sources_blocked, 1);
    assert.ok(parseFailure.blocked.some((item) => item.reason === "parse_error" || item.reason === "js_shell"));
    assert.equal(parseFailure.blocked[0].kept_snapshot, true);
    assert.equal(parseFailure.summary.changed, 1);
    assert.equal(parseFailure.changed[0].from_retained_snapshot, true);
    assert.equal(parseFailure.changed[0].source_blocked, true);
    assert.equal(parseFailure.summary.unchanged, 0);

    const uncertainDir = await freshDir("uncertain-fixture");
    const uncertainCache = await freshDir("uncertain-cache");
    await writeFixture(uncertainDir, sourceId, atCoderHtml([{ id: "abc491", time: "not-a-time" }]), {
      contentType: "text/html",
    });
    const uncertain = await runPatrol({
      input,
      cacheDir: uncertainCache,
      fixtureDir: uncertainDir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(uncertain.summary.unchanged, 0);
    assert.equal(uncertain.summary.blocked, 1);
    assert.equal(uncertain.blocked[0].kind, "observation");
    assert.equal(uncertain.blocked[0].reason, "uncertain_time");
    assert.equal(uncertain.blocked[0].kept_snapshot, false);
    assert.equal(uncertain.blocked[0].needs_ai_review, true);

    const officialDir = await freshDir("official-shell-fixture");
    const officialCache = await freshDir("official-shell-cache");
    const officialContest = {
      slug: "shell-demo",
      name_zh: "壳页面示例",
      periodic: false,
      official_url: "https://demo.example/shell",
      extra_links: [],
      season: [{ year: 2026, phase: "contest", start: "2026-05-01", end: "2026-05-02" }],
    };
    await writeFixture(
      officialDir,
      "official:shell-demo",
      '<html><body><div id="root"></div><script>render()</script><noscript>Please enable JavaScript</noscript></body></html>',
      { contentType: "text/html" },
    );
    const shellRun = await runPatrol({
      input: [officialContest],
      cacheDir: officialCache,
      fixtureDir: officialDir,
      official: true,
      sources: ["official:shell-demo"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(shellRun.summary.sources_blocked, 1);
    assert.equal(shellRun.blocked[0].reason, "js_shell");
    assert.equal(shellRun.summary.unchanged, 0);

    await writeFixture(
      officialDir,
      "official:shell-demo",
      officialHtml("Shell Demo 2026", "Contest dates: 2026-05-01 to 2026-05-02. Registration deadline: 2026-04-20."),
      { contentType: "text/html" },
    );
    const fixedRun = await runPatrol({
      input: [officialContest],
      cacheDir: officialCache,
      fixtureDir: officialDir,
      official: true,
      sources: ["official:shell-demo"],
      force: true,
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(fixedRun.summary.sources_blocked, 0);
    assert.equal(fixedRun.summary.unchanged, 1);
  });

  it("guards against treating an empty successful response as deletion", async () => {
    const dir = await freshDir("empty-fixture");
    const cacheDir = await freshDir("empty-cache");
    const sourceId = "hackathon-tracker-new";
    await writeFixture(
      dir,
      sourceId,
      rssXml([
        {
          title: "Keep Me",
          link: "https://example.org/keep",
          guid: "devpost:keep",
          description: "Closes Jan 10, 2027",
        },
      ]),
      { contentType: "application/xml" },
    );
    const first = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(first.summary.new, 1);
    await writeFixture(dir, sourceId, rssXml([]), { contentType: "application/xml" });
    const empty = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      force: true,
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(empty.summary.sources_blocked, 1);
    assert.equal(empty.blocked[0].reason, "empty_snapshot_guard");
    assert.equal(empty.blocked[0].kept_snapshot, true);
    assert.equal(empty.summary.new, 1);
    assert.equal(empty.new[0].from_retained_snapshot, true);
    assert.equal(empty.summary.unchanged, 0);
  });

  it("prioritises periodic and urgent sources under max-sources and skips fresh cache", async () => {
    const dir = await freshDir("priority-fixture");
    const cacheDir = await freshDir("priority-cache");
    const now = "2026-12-29T10:00:00Z";
    const makeContest = (slug, periodic, start) => ({
      slug,
      name_zh: `赛事 ${slug}`,
      periodic,
      official_url: `https://demo.example/${slug}`,
      extra_links: [],
      season: [
        { year: start.startsWith("2027") ? 2027 : 2026, phase: "contest", start, end: start },
      ],
    });
    const input = [
      makeContest("normal-demo", false, "2027-06-01"),
      makeContest("periodic-demo", true, "2027-06-01"),
      makeContest("urgent-demo", false, "2026-12-31"),
    ];
    for (const contest of input) {
      await writeFixture(
        dir,
        `official:${contest.slug}`,
        officialHtml(contest.slug, `Contest dates: ${contest.season[0].start}. Registration and schedule details.`),
        { contentType: "text/html" },
      );
    }
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:normal-demo", "official:periodic-demo", "official:urgent-demo"],
      maxSources: 2,
      now,
    });
    assert.equal(report.summary.http_requests, 2);
    assert.deepEqual(
      report.due.map((item) => item.source_id),
      ["official:periodic-demo", "official:urgent-demo"],
    );
    assert.ok(report.due.every((item) => item.priority === "high"));
    assert.equal(report.skipped.filter((item) => item.reason === "max_sources").length, 1);
    assert.equal(
      report.skipped.find((item) => item.reason === "max_sources").source_id,
      "official:normal-demo",
    );
    assert.equal(report.summary.sources_fetched, 2);
  });

  it("invalidates cache safely on schema corruption and does not mask invalidation", async () => {
    const dir = await freshDir("invalidate-fixture");
    const cacheDir = await freshDir("invalidate-cache");
    const sourceId = "atcoder-upcoming";
    await writeFixture(dir, sourceId, atCoderHtml([{ id: "abc491", time: "2027-01-02 21:00:00+0900" }]), {
      contentType: "text/html",
      etag: '"v1"',
    });
    const input = [baseInput()];
    const first = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(first.summary.sources_ok, 1);
    await writeFile(join(cacheDir, "state.json"), JSON.stringify({ schema: 999, sources: {}, pending: {} }), "utf8");
    const second = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: [sourceId],
      now: "2026-12-29T10:05:00Z",
    });
    assert.equal(second.summary.cache_invalidated, true);
    assert.equal(second.summary.cache_invalidation_reason, "cache_schema_mismatch");
    assert.equal(second.due[0].reason, "first_run");
    assert.equal(second.due[0].invalidated_cache, false);
    assert.equal(second.summary.sources_ok, 1);
    assert.equal(second.summary.sources_not_modified, 0);
    assert.equal(second.summary.http_requests, 1);
  });

  it("returns cache_locked without fetching when another writer holds the lock", async () => {
    const dir = await freshDir("lock-fixture");
    const cacheDir = await freshDir("lock-cache");
    await writeFixture(dir, "atcoder-upcoming", atCoderHtml([{ id: "abc491" }]), { contentType: "text/html" });
    const lock = await acquireLock(cacheDir, { nowMs: Date.now() });
    assert.equal(lock.ok, true);
    let fetchCalls = 0;
    const report = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      now: "2026-12-29T10:00:00Z",
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error("should not fetch");
      },
    });
    assert.equal(report.error, "cache_locked");
    assert.equal(fetchCalls, 0);
    await lock.release();
  });
});

describe("patrol CLI offline and error handling", () => {
  it("validates input, rejects invalid JSON and refuses cache directory inside repo", async () => {
    const valid = spawnSync(process.execPath, [CLI, "validate", "--input", FIXTURE_INPUT], {
      encoding: "utf8",
    });
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(JSON.parse(valid.stdout).ok, true);

    const dir = await freshDir("cli-invalid");
    const badPath = join(dir, "bad.json");
    await writeFile(badPath, "{not json", "utf8");
    const invalid = spawnSync(process.execPath, [CLI, "validate", "--input", badPath], {
      encoding: "utf8",
    });
    assert.equal(invalid.status, 2);
    assert.equal(JSON.parse(invalid.stderr).error, "invalid_input");

    const insideRepoCache = join(process.cwd(), "scripts", "patrol", ".tmp-should-not-exist");
    const refused = spawnSync(
      process.execPath,
      [
        CLI,
        "run",
        "--input",
        FIXTURE_INPUT,
        "--cache-dir",
        insideRepoCache,
        "--fixture-dir",
        FIXTURE_DIR,
        "--sources",
        "atcoder-upcoming",
        "--now",
        "2026-12-29T10:00:00Z",
      ],
      { encoding: "utf8" },
    );
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /Refusing to use cache directory/);
    await assert.rejects(() => readFile(join(insideRepoCache, "state.json"), "utf8"));
  });

  it("runs offline CLI two rounds with request counts and dry-run without cache writes", async () => {
    const cacheDir = await freshDir("cli-cache");
    const outDir = await freshDir("cli-out");
    const out1 = join(outDir, "round1.json");
    const out2 = join(outDir, "round2.json");
    const common = [
      CLI,
      "run",
      "--input",
      FIXTURE_INPUT,
      "--cache-dir",
      cacheDir,
      "--fixture-dir",
      FIXTURE_DIR,
      "--official",
      "--sources",
      "hackathon-tracker-new,hackathon-tracker-best-odds,atcoder-upcoming,ctftime-events",
      "--now",
      "2026-12-29T10:00:00Z",
    ];
    const run1 = spawnSync(process.execPath, [...common, "--out", out1], { encoding: "utf8" });
    assert.equal(run1.status, 0, run1.stderr);
    const report1 = JSON.parse(await readFile(out1, "utf8"));
    assert.equal(report1.summary.http_requests, 4);
    assert.equal(report1.summary.changed, 2);
    assert.equal(report1.summary.new, 3);

    const run2 = spawnSync(
      process.execPath,
      [...common, "--force", "--out", out2],
      { encoding: "utf8" },
    );
    assert.equal(run2.status, 0, run2.stderr);
    const report2 = JSON.parse(await readFile(out2, "utf8"));
    assert.equal(report2.summary.http_requests, 4);
    assert.equal(report2.summary.sources_not_modified, 2);
    assert.equal(report2.summary.changed, 2);
    assert.equal(report2.summary.new, 3);

    const dryCache = await freshDir("cli-dry-cache");
    const dryOut = join(outDir, "dry.json");
    const dry = spawnSync(
      process.execPath,
      [...common, "--cache-dir", dryCache, "--dry-run", "--out", dryOut],
      { encoding: "utf8" },
    );
    assert.equal(dry.status, 0, dry.stderr);
    const dryReport = JSON.parse(await readFile(dryOut, "utf8"));
    assert.equal(dryReport.dry_run, true);
    assert.equal(dryReport.summary.cache_written, false);
    await assert.rejects(() => readFile(join(dryCache, "state.json"), "utf8"));
  });

  it("deduplicates identical official URLs across contests in one run", async () => {
    const dir = await freshDir("shared-official-fixture");
    const cacheDir = await freshDir("shared-official-cache");
    await writeFixture(
      dir,
      "official:shared-a",
      officialHtml("Shared Official Page", "Contest dates: 2026-05-01 to 2026-05-02. Registration closes 2026-04-20."),
      { contentType: "text/html" },
    );
    const shared = {
      name_zh: "共享官网示例",
      periodic: false,
      official_url: "https://shared.example/contest",
      extra_links: [],
      season: [
        { year: 2026, phase: "contest", start: "2026-05-01", end: "2026-05-02" },
      ],
    };
    const report = await runPatrol({
      input: [
        { slug: "shared-a", ...shared },
        { slug: "shared-b", ...shared },
      ],
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:shared-a"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.http_requests, 1);
    assert.equal(report.summary.sources_fetched, 1);
    assert.equal(report.due.length, 1);
    assert.equal(report.due[0].source_id, "official:shared-a");
    assert.equal(report.unchanged.filter((item) => item.kind === "official").length, 2);
  });

  it("plans offline without network or cache writes", async () => {
    const cacheDir = await freshDir("cli-plan-cache");
    const result = spawnSync(
      process.execPath,
      [
        CLI,
        "plan",
        "--input",
        FIXTURE_INPUT,
        "--cache-dir",
        cacheDir,
        "--fixture-dir",
        FIXTURE_DIR,
        "--official",
        "--now",
        "2026-12-29T10:00:00Z",
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.plan_only, true);
    assert.equal(report.dry_run, true);
    assert.equal(report.summary.http_requests, 0);
    assert.equal(report.summary.cache_written, false);
    assert.ok(report.due.length > 0);
    await assert.rejects(() => readFile(join(cacheDir, "state.json"), "utf8"));
  });

  it("uses fixture fetcher conditionals and size caps directly", async () => {
    const dir = await freshDir("fetcher-fixture");
    await writeFixture(dir, "atcoder-upcoming", "0123456789", {
      etag: '"abc"',
      contentType: "text/html",
    });
    const fetchFixture = createFixtureFetcher(dir);
    const source = { id: "atcoder-upcoming", kind: "atcoder" };
    const first = await fetchFixture(source, { headers: { accept: "text/html" } });
    assert.equal(first.status, 200);
    const cached = await fetchFixture(source, { headers: { "if-none-match": '"abc"' } });
    assert.equal(cached.status, 304);
    assert.equal(cached.notModified, true);
    const capped = await fetchFixture(source, { headers: {}, maxBytes: 3 });
    assert.equal(capped.ok, false);
    assert.equal(capped.reason, "response_too_large");
  });
});

describe("patrol review follow-ups: cadence, fairness, CTFtime limits and matching", () => {
  it("uses Shanghai calendar-day cadence tiers for official pages", async () => {
    const dir = await freshDir("cadence-fixture");
    const cacheDir = await freshDir("cadence-cache");
    const contests = [
      {
        slug: "daily-demo",
        name_zh: "每日示例",
        periodic: true,
        official_url: "https://demo.example/daily-demo",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-06-01", end: "2027-06-01" }],
      },
      {
        slug: "every2-demo",
        name_zh: "隔日示例",
        periodic: false,
        official_url: "https://demo.example/every2-demo",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-13", end: "2027-01-13" }],
      },
      {
        slug: "weekly-demo",
        name_zh: "每周示例",
        periodic: false,
        official_url: "https://demo.example/weekly-demo",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-02-12", end: "2027-02-12" }],
      },
      {
        slug: "recent-demo",
        name_zh: "刚过期示例",
        periodic: false,
        official_url: "https://demo.example/recent-demo",
        extra_links: [],
        season: [{ year: 2026, phase: "contest", start: "2026-12-25", end: "2026-12-26" }],
      },
      {
        slug: "nodate-demo",
        name_zh: "无日期示例",
        periodic: false,
        official_url: "https://demo.example/nodate-demo",
        extra_links: [],
        season: [],
      },
    ];
    for (const contest of contests) {
      const dates = contest.season.length
        ? `Contest dates: ${contest.season[0].start} to ${contest.season[0].end}.`
        : "Dates will be announced later.";
      await writeFixture(
        dir,
        `official:${contest.slug}`,
        officialHtml(contest.name_zh, `${dates} Registration and schedule details for participants.`),
        { contentType: "text/html" },
      );
    }
    const sourceIds = contests.map((contest) => `official:${contest.slug}`);
    const run1 = await runPatrol({
      input: contests,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: sourceIds,
      now: "2026-12-29T00:35:00Z",
    });
    assert.equal(run1.summary.http_requests, 5);
    assert.equal(run1.due.length, 5);
    const run2 = await runPatrol({
      input: contests,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: sourceIds,
      now: "2026-12-30T00:30:00Z",
    });
    assert.deepEqual(
      run2.due.map((item) => item.source_id),
      ["official:daily-demo", "official:nodate-demo", "official:recent-demo"],
    );
    assert.equal(run2.summary.http_requests, 3);
    const skippedBySource = Object.fromEntries(
      run2.skipped.filter((item) => item.kind === "source").map((item) => [item.source_id, item]),
    );
    assert.equal(skippedBySource["official:every2-demo"].cadence, "every_2_days");
    assert.equal(skippedBySource["official:every2-demo"].next_due_at, "2026-12-30T16:00:00.000Z");
    assert.equal(skippedBySource["official:weekly-demo"].cadence, "weekly");
    assert.equal(skippedBySource["official:weekly-demo"].next_due_at, "2027-01-04T16:00:00.000Z");

    const run3 = await runPatrol({
      input: contests,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: sourceIds,
      now: "2026-12-31T00:30:00Z",
    });
    assert.ok(run3.due.some((item) => item.source_id === "official:every2-demo"));
    assert.ok(run3.skipped.some((item) => item.source_id === "official:weekly-demo" && item.reason === "fresh"));

    const run4 = await runPatrol({
      input: contests,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: sourceIds,
      now: "2027-01-05T00:30:00Z",
    });
    assert.ok(run4.due.some((item) => item.source_id === "official:weekly-demo"));
  });

  it("reads full RSS, selects high-prize tail and rotates capped observations without starvation", async () => {
    const dir = await freshDir("fairness-fixture");
    const cacheDir = await freshDir("fairness-cache");
    const items = Array.from({ length: 60 }, (_, index) => ({
      title: `Hack ${index}`,
      link: `https://example.org/hack-${index}`,
      guid: `devpost:item-${index}`,
      description:
        index === 59
          ? "$999,999 in prizes · Closes Jan 17, 2027"
          : "$100 in prizes · Closes Jan 17, 2027",
    }));
    await writeFixture(dir, "hackathon-tracker-new", rssXml(items), {
      contentType: "application/xml",
      etag: '"fairness-v1"',
    });
    const run1 = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["hackathon-tracker-new"],
      maxItems: 10,
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(run1.summary.new, 10);
    const ids1 = new Set(run1.new.map((item) => item.event_id));
    assert.ok(ids1.has("hackathontracker:devpost:item-59"));
    const cap1 = run1.skipped.find((item) => item.reason === "item_cap");
    assert.equal(cap1.count, 50);
    assert.equal(cap1.total, 60);
    assert.equal(cap1.selected, 10);
    const state1 = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    assert.equal(
      Object.keys(state1.sources["hackathon-tracker-new"].snapshot.observations).length,
      60,
    );

    const run2 = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["hackathon-tracker-new"],
      maxItems: 10,
      force: true,
      now: "2026-12-29T10:05:00Z",
    });
    assert.equal(run2.summary.sources_not_modified, 1);
    assert.equal(run2.summary.new, 10);
    const ids2 = new Set(run2.new.map((item) => item.event_id));
    assert.equal([...ids1].some((id) => ids2.has(id)), false);
    assert.equal(new Set([...ids1, ...ids2]).size, 20);
    assert.ok(run2.pending.some((item) => ids1.has(item.event_id) && item.in_current_window === false));
    assert.equal(run2.summary.pending_rotated, 10);
    const state2 = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    assert.equal(Object.keys(state2.pending).length, 20);
    assert.equal(state2.sources["hackathon-tracker-new"].selection_cursor, 20);
  });

  it("flags CTFtime limit coverage instead of silently dropping events", async () => {
    const source = TRUSTED_SOURCES.find((item) => item.id === "ctftime-events");
    const url = source.urlFor(Date.parse("2026-12-29T10:00:00Z"));
    assert.match(url, /limit=100/);
    const events = Array.from({ length: 100 }, (_, index) => ({
      id: 1000 + index,
      title: `CTF ${index}`,
      ctftime_url: `https://ctftime.org/event/${1000 + index}/`,
      start: "2027-01-02T00:00:00+00:00",
      finish: "2027-01-03T00:00:00+00:00",
    }));
    const parsed = parseSourcePayload(source, Buffer.from(JSON.stringify(events)), {});
    assert.equal(parsed.ok, true);
    assert.equal(parsed.coverage.complete, false);
    assert.equal(parsed.coverage.limit, 100);
    assert.equal(parsed.observations.length, 100);

    const dir = await freshDir("coverage-fixture");
    const cacheDir = await freshDir("coverage-cache");
    await writeFixture(dir, "ctftime-events", JSON.stringify(events), { contentType: "application/json" });
    const report = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["ctftime-events"],
      maxItems: 200,
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.new, 100);
    assert.equal(report.summary.incomplete_sources, 1);
    assert.ok(report.skipped.some((item) => item.reason === "source_limit_reached" && item.needs_ai_review === true));
    const status = report.source_status.find((item) => item.source_id === "ctftime-events");
    assert.equal(status.coverage_complete, false);
    assert.equal(status.coverage.limit, 100);
  });

  it("does not reuse CTFtime conditional headers after rolling URL change and respects interval", async () => {
    const dir = await freshDir("rolling-fixture");
    const cacheDir = await freshDir("rolling-cache");
    const events = [
      {
        id: 5555,
        title: "Rolling Window CTF",
        ctftime_url: "https://ctftime.org/event/5555/",
        start: "2027-01-02T00:00:00+00:00",
        finish: "2027-01-03T00:00:00+00:00",
      },
    ];
    await writeFixture(dir, "ctftime-events", JSON.stringify(events), {
      contentType: "application/json",
      etag: '"ctf-v1"',
    });
    const run1 = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["ctftime-events"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(run1.source_status[0].http_status, 200);
    const state1 = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    const url1 = state1.sources["ctftime-events"].url;

    const sameDay = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["ctftime-events"],
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(sameDay.summary.http_requests, 0);
    assert.equal(sameDay.skipped[0].reason, "fresh");

    const nextDay = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["ctftime-events"],
      now: "2026-12-30T10:00:00Z",
    });
    assert.equal(nextDay.summary.http_requests, 1);
    assert.equal(nextDay.source_status[0].http_status, 200);
    assert.notEqual(nextDay.source_status[0].status, "not_modified");
    const state2 = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    assert.notEqual(state2.sources["ctftime-events"].url, url1);

    const sameDayAgain = await runPatrol({
      input: [baseInput()],
      cacheDir,
      fixtureDir: dir,
      sources: ["ctftime-events"],
      now: "2026-12-30T11:00:00Z",
    });
    assert.equal(sameDayAgain.summary.http_requests, 0);
    assert.equal(sameDayAgain.skipped[0].reason, "fresh");
  });

  it("reports unsupported http official sites and manual verification scope without fetching", async () => {
    const cacheDir = await freshDir("http-official-cache");
    const input = [
      {
        slug: "http-demo",
        name_zh: "HTTP 官网示例",
        periodic: false,
        official_url: "http://example.org/contest",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-02" }],
      },
    ];
    for (const force of [false, true]) {
      const report = await runPatrol({
        input,
        cacheDir,
        official: true,
        sources: ["official:http-demo"],
        force,
        now: "2026-12-29T10:00:00Z",
      });
      assert.equal(report.summary.http_requests, 0);
      assert.equal(report.summary.sources_blocked, 0);
      const skipped = report.skipped.find((item) => item.kind === "source");
      assert.equal(skipped.reason, "unsupported_http_official");
      assert.equal(skipped.manual_review, true);
      assert.deepEqual(report.manual_verification.unsupported_http_official_sites, ["http-demo"]);
      assert.ok(report.manual_verification.scope.some((line) => line.includes("http:// official sites")));
      assert.equal(report.source_status[0].status, "skipped");
      assert.equal(report.source_status[0].manual_review, true);
    }
  });

  it("validates event_id strictly without truncation and rejects invalid Unicode/control chars", () => {
    const longOk = "a".repeat(200);
    const ok = sanitizeInput({
      slug: "event-id-demo",
      name_zh: "事件 ID 示例",
      season: [
        {
          phase: "contest",
          start: "2027-01-02",
          end: "2027-01-02",
          event_id: longOk,
        },
        {
          phase: "contest",
          start: "2027-02-02",
          end: "2027-02-02",
          event_id: "中文:比赛-2027",
        },
      ],
    });
    assert.equal(ok[0].season[0].event_id, longOk);
    assert.equal(ok[0].season[1].event_id, "中文:比赛-2027");
    for (const bad of ["a".repeat(201), "bad\nid", "bad\u0001id", "bad\ud800id", "x\ufdd0", " spaced "]) {
      assert.throws(
        () =>
          sanitizeInput({
            slug: "bad-event-id",
            name_zh: "非法 ID",
            season: [
              { phase: "contest", start: "2027-01-02", end: "2027-01-02", event_id: bad },
            ],
          }),
        (error) => error.details.some((item) => item.field.includes("event_id")),
        `expected event_id rejection for ${JSON.stringify(bad)}`,
      );
    }
    const source = TRUSTED_SOURCES.find((item) => item.id === "hackathon-tracker-new");
    const invalidXml = `<rss version="2.0"><channel><item><title>Bad ID</title><link>https://example.org/x</link><guid>bad\u0001id</guid><description>Closes Jan 10, 2027</description></item></channel></rss>`;
    const parsed = parseSourcePayload(source, Buffer.from(invalidXml), {});
    assert.equal(parsed.ok, true);
    assert.equal(parsed.observations.length, 0);
    assert.equal(parsed.uncertain[0].reason, "invalid_event_id");
  });

  it("bounds slug collision increments and handles long titles deterministically", async () => {
    const dir = await freshDir("slug-fixture");
    const cacheDir = await freshDir("slug-cache");
    const title = "Duplicate Base";
    const base = slugifyTitle(title, "hackathontracker:devpost:dup");
    const longTitle = "Long Title ".repeat(300);
    await writeFixture(
      dir,
      "hackathon-tracker-new",
      rssXml([
        {
          title,
          link: "https://example.org/dup",
          guid: "devpost:dup",
          description: "Closes Jan 10, 2027",
        },
        {
          title: longTitle,
          link: "https://example.org/long",
          guid: "devpost:long",
          description: "Closes Jan 11, 2027",
        },
      ]),
      { contentType: "application/xml" },
    );
    const input = [
      {
        slug: base,
        name_zh: "占用 slug",
        periodic: false,
        official_url: "https://example.org/occupied",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-15", end: "2027-01-15" }],
      },
    ];
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["hackathon-tracker-new"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.new, 2);
    const dup = report.new.find((item) => item.event_id === "hackathontracker:devpost:dup");
    assert.ok(dup);
    assert.equal(dup.slug.startsWith(`${base}-`), true);
    assert.notEqual(dup.slug, base);
    assert.match(dup.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("matches ABC491 via trusted season link without duplicate conflict and keeps original time", async () => {
    const dir = await freshDir("abc491-fixture");
    const cacheDir = await freshDir("abc491-cache");
    await writeFixture(
      dir,
      "atcoder-upcoming",
      atCoderHtml([
        { id: "abc491", time: "2027-01-02 21:00:00+0900", duration: "01:40" },
        { id: "abc999", time: "2027-02-02 21:00:00+0900", duration: "01:40" },
      ]),
      { contentType: "text/html" },
    );
    const input = [
      {
        slug: "atcoder",
        name_zh: "AtCoder 比赛",
        periodic: true,
        official_url: "https://atcoder.jp/contests/",
        extra_links: [],
        season: [
          {
            year: 2026,
            phase: "contest",
            start: "2026-12-24",
            end: "2026-12-24",
            start_time: "19:00",
            end_time: "20:00",
            note_zh: "AWC0229 https://atcoder.jp/contests/awc0229",
          },
          {
            year: 2027,
            phase: "contest",
            start: "2027-01-02",
            end: "2027-01-02",
            start_time: "20:00",
            end_time: "21:40",
            note_zh: "ABC491（来源：AtCoder 官方赛程页，CST）https://atcoder.jp/contests/abc491",
          },
        ],
      },
    ];
    const snapshot = structuredClone(input);
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      now: "2026-12-29T10:01:01Z",
    });
    assert.equal(report.summary.new, 0);
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.conflict, 1);
    assert.equal(report.summary.unchanged, 1);
    const unchanged = report.unchanged[0];
    assert.equal(unchanged.slug, "atcoder");
    assert.equal(unchanged.event_id, "atcoder:abc491");
    assert.equal(unchanged.season_index, 1);
    const suggestion = report.conflict[0];
    assert.equal(suggestion.kind, "append_season_suggestion");
    assert.equal(suggestion.slug, "atcoder");
    assert.equal(suggestion.event_id, "atcoder:abc999");
    assert.equal(suggestion.suggested_action, "append_season");
    assert.deepEqual(input, snapshot);
    const state = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    assert.equal(
      state.sources["atcoder-upcoming"].snapshot.observations["atcoder:abc491"].fields.season.start_time,
      "20:00",
    );
  });

  it("proposes only target season reschedule fields without replacing the old UID", async () => {
    const dir = await freshDir("target-season-fixture");
    const cacheDir = await freshDir("target-season-cache");
    await writeFixture(
      dir,
      "atcoder-upcoming",
      atCoderHtml([{ id: "abc491", time: "2027-01-02 21:00:00+0900", duration: "01:40" }]),
      { contentType: "text/html" },
    );
    const input = [
      {
        slug: "atcoder",
        name_zh: "AtCoder 比赛",
        periodic: true,
        official_url: "https://atcoder.jp/contests/",
        extra_links: [],
        season: [
          {
            year: 2026,
            phase: "contest",
            start: "2026-12-24",
            end: "2026-12-24",
            event_id: "legacy-awc-uid",
            note_zh: "https://atcoder.jp/contests/awc0229",
          },
          {
            year: 2027,
            phase: "contest",
            start: "2027-01-03",
            end: "2027-01-03",
            start_time: "19:00",
            end_time: "20:00",
            event_id: "legacy-abc-uid",
            note_zh: "https://atcoder.jp/contests/abc491",
          },
        ],
      },
    ];
    const snapshot = structuredClone(input);
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.conflict, 0);
    assert.equal(report.summary.new, 0);
    assert.equal(report.summary.changed, 1);
    const changed = report.changed[0];
    assert.equal(changed.slug, "atcoder");
    assert.equal(changed.season_index, 1);
    assert.ok(changed.proposed_diffs.length > 0);
    for (const diff of changed.proposed_diffs) {
      assert.match(diff.path, /^season\[1\]\.(start|end|start_time|end_time)$/);
      assert.equal(diff.path.includes("event_id"), false);
      assert.equal(diff.path.includes("season[0]"), false);
    }
    assert.deepEqual(input, snapshot);
  });

  it("does not mis-merge different editions sharing the same title", async () => {
    const dir = await freshDir("editions-fixture");
    const cacheDir = await freshDir("editions-cache");
    await writeFixture(
      dir,
      "hackathon-tracker-new",
      rssXml([
        {
          title: "Annual Hack",
          link: "https://example.org/annual-2026",
          guid: "devpost:ed1",
          description: "Closes Jan 10, 2027",
        },
        {
          title: "Annual Hack",
          link: "https://example.org/annual-2027",
          guid: "devpost:ed2",
          description: "Closes Jan 20, 2027",
        },
      ]),
      { contentType: "application/xml" },
    );
    const input = [
      {
        slug: "annual-hack-2026",
        name_zh: "Annual Hack",
        periodic: false,
        official_url: "https://example.org/annual-2026",
        extra_links: [],
        season: [
          {
            year: 2027,
            phase: "registration",
            start: "2026-12-20",
            end: "2027-01-10",
            event_id: "hackathontracker:devpost:ed1",
          },
        ],
      },
      {
        slug: "annual-hack-2027",
        name_zh: "Annual Hack",
        periodic: false,
        official_url: "https://example.org/annual-2027",
        extra_links: [],
        season: [
          {
            year: 2027,
            phase: "registration",
            start: "2026-12-25",
            end: "2027-01-20",
            event_id: "hackathontracker:devpost:ed2",
          },
        ],
      },
    ];
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["hackathon-tracker-new"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.conflict, 0);
    assert.equal(report.summary.new, 0);
    assert.equal(report.summary.unchanged, 2);
    assert.deepEqual(
      report.unchanged.map((item) => item.slug).sort(),
      ["annual-hack-2026", "annual-hack-2027"],
    );
  });

  it("suggests manual append to periodic platform record instead of adding duplicate CTF contests", async () => {
    const dir = await freshDir("platform-fixture");
    const cacheDir = await freshDir("platform-cache");
    await writeFixture(
      dir,
      "ctftime-events",
      ctftimeJson([
        {
          id: 3511,
          title: "CTF A",
          ctftime_url: "https://ctftime.org/event/3511/",
          start: "2026-12-29T12:00:00+00:00",
          finish: "2026-12-31T12:00:00+00:00",
        },
        {
          id: 3512,
          title: "CTF B",
          ctftime_url: "https://ctftime.org/event/3512/",
          start: "2027-01-05T12:00:00+00:00",
          finish: "2027-01-06T12:00:00+00:00",
        },
      ]),
      { contentType: "application/json" },
    );
    const input = [
      {
        slug: "ctf-calendar",
        name_zh: "CTF 日历",
        periodic: true,
        official_url: "https://ctftime.org/",
        extra_links: [],
        season: [
          {
            year: 2026,
            phase: "contest",
            start: "2026-12-28",
            end: "2026-12-30",
            start_time: "04:00",
            end_time: "04:00",
            note_zh: "已有赛事备注",
          },
        ],
      },
    ];
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["ctftime-events"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.new, 0);
    assert.equal(report.summary.conflict, 2);
    for (const item of report.conflict) {
      assert.equal(item.kind, "append_season_suggestion");
      assert.equal(item.suggested_action, "append_season");
      assert.equal(item.suggested_target_slug, "ctf-calendar");
      assert.equal(item.proposed_diffs[0].path, "season.append");
      assert.equal(item.proposed_diffs[0].current, null);
    }
    assert.deepEqual(
      report.conflict.map((item) => item.event_id).sort(),
      ["ctftime:3511", "ctftime:3512"],
    );
  });
});

describe("patrol official extraction, cache version and skip-state follow-ups", () => {
  function algonautsInput() {
    return [
      {
        slug: "algonauts-2027",
        name_zh: "Algonauts Project 2027 挑战赛",
        periodic: false,
        official_url: "https://algonautsproject.com/2027/",
        extra_links: [
          "https://algonautsproject.com/2027/challenge.html",
          "https://www.codabench.org/competitions/18608/",
        ],
        season: [
          {
            year: 2026,
            phase: "prelim",
            start: "2026-12-14",
            end: "2027-06-14",
            end_time: "19:59",
            note_zh: "Development Phase: Dec 14 2026 – Jun 13 2027 23:59 AoE",
          },
          {
            year: 2027,
            phase: "final",
            start: "2027-06-14",
            end: "2027-06-21",
            end_time: "19:59",
            note_zh: "Generalization phase closes Jun 20, 2027 23:59 AoE",
          },
          {
            year: 2027,
            phase: "final",
            start: "2027-07-01",
            end: "2027-07-01",
            end_time: "19:59",
            note_zh: "Report and code deadline Jun 30, 2027 23:59 AoE",
          },
        ],
      },
    ];
  }

  function algonautsHtml() {
    return `<!DOCTYPE html>
<html><head><title>The Algonauts Project 2027 Challenge</title></head>
<body><main>
<h1>The Algonauts Project 2027 Challenge</h1>
<p>Welcome to the official challenge page with readable information for participants and teams around the world.</p>
<p>Latest News: Posted on 2026-12-02 by the organizers. Read the full announcement for community updates.</p>
<p>Last updated: December 2, 2026.</p>
<ul>
  <li>Development Phase: Dec 14, 2026 – Jun 13, 2027</li>
  <li>Generalization Phase: Jun 14, 2027 – Jun 20, 2027</li>
  <li>Report and Code Deadline: Jun 30, 2027</li>
</ul>
<p>Submission deadlines are at 23:59 Anywhere on Earth (AoE, UTC−12) on the dates listed. This also applies to the report and code deadline.</p>
<footer>Copyright 2027 Algonauts Project. Archive 2027.</footer>
</main></body></html>`;
  }

  it("extracts only schedule-context dates and converts explicit AoE deadlines for Algonauts", async () => {
    const dir = await freshDir("algonauts-fixture");
    const cacheDir = await freshDir("algonauts-cache");
    await writeFixture(dir, "official:algonauts-2027", algonautsHtml(), {
      contentType: "text/html; charset=utf-8",
      etag: '"algonauts-v1"',
    });
    const report = await runPatrol({
      input: algonautsInput(),
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:algonauts-2027"],
      now: "2026-12-29T10:08:03Z",
    });
    assert.equal(report.summary.http_requests, 1);
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.conflict, 0);
    assert.equal(report.summary.unchanged, 1);
    assert.equal(report.pending.length, 0);
    const state = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    const official = state.sources["official:algonauts-2027"].snapshot.official;
    assert.deepEqual(official.key_dates, [
      "2026-12-14",
      "2027-06-14",
      "2027-06-21",
      "2027-07-01",
    ]);
    assert.equal(official.schedule_dates.timezone, "AoE");
    assert.equal(official.schedule_dates.timezone_confidence, "explicit");
    assert.equal(official.schedule_dates.raw_dates.includes("2026-12-02"), false);
    assert.equal(official.schedule_dates.effective_dates.includes("2026-12-02"), false);
    assert.deepEqual(official.schedule_dates.raw_dates, [
      "2026-12-14",
      "2027-06-13",
      "2027-06-14",
      "2027-06-20",
      "2027-06-30",
    ]);
    assert.equal(official.schedule_dates.record_ids, undefined);
    assert.equal(
      official.key_lines.some((line) => /news|updated|posted/i.test(line)),
      false,
    );

    const second = await runPatrol({
      input: algonautsInput(),
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:algonauts-2027"],
      now: "2026-12-29T10:15:00Z",
    });
    assert.equal(second.summary.http_requests, 0);
    assert.equal(second.summary.changed, 0);
    assert.equal(second.summary.conflict, 0);
    assert.equal(second.skipped.find((item) => item.kind === "source").reason, "fresh");
  });

  it("marks subset or timezone-ambiguous official dates review-only without overwriting seasons", async () => {
    const dir = await freshDir("subset-fixture");
    const cacheDir = await freshDir("subset-cache");
    await writeFixture(
      dir,
      "official:subset-demo",
      officialHtml(
        "Subset Contest",
        "Contest schedule: 2027-01-02. This official page has readable rules and schedule context for participants and teams.",
      ),
      { contentType: "text/html", etag: '"subset-v1"' },
    );
    await writeFixture(
      dir,
      "official:disjoint-demo",
      officialHtml(
        "Disjoint Contest",
        "Contest date: 2027-02-02. This official page has readable rules and schedule context for participants and teams.",
      ),
      { contentType: "text/html" },
    );
    const input = [
      {
        slug: "subset-demo",
        name_zh: "子集示例",
        periodic: false,
        official_url: "https://demo.example/subset-demo",
        extra_links: [],
        season: [
          { year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-03" },
        ],
      },
      {
        slug: "disjoint-demo",
        name_zh: "时区不明示例",
        periodic: false,
        official_url: "https://demo.example/disjoint-demo",
        extra_links: [],
        season: [
          { year: 2027, phase: "contest", start: "2027-02-03", end: "2027-02-03" },
        ],
      },
    ];
    const report = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:subset-demo", "official:disjoint-demo"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.conflict, 2);
    const subset = report.conflict.find((item) => item.slug === "subset-demo");
    const disjoint = report.conflict.find((item) => item.slug === "disjoint-demo");
    assert.equal(subset.kind, "official_schedule_review");
    assert.equal(subset.reason, "schedule_dates_subset");
    assert.equal(subset.review_only, true);
    assert.equal(subset.apply_allowed, false);
    assert.equal(subset.needs_ai_review, true);
    assert.equal(subset.proposed_diffs[0].path, "official.schedule_dates");
    assert.equal(subset.proposed_diffs[0].apply_allowed, false);
    assert.equal(subset.proposed_diffs.some((d) => d.path === "season.key_dates"), false);
    assert.equal(disjoint.reason, "schedule_dates_timezone_unclear_or_mismatch");
    assert.equal(disjoint.proposed_diffs.some((d) => d.path === "season.key_dates"), false);

    const forced = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:subset-demo"],
      force: true,
      now: "2026-12-29T10:05:00Z",
    });
    assert.equal(forced.summary.sources_not_modified, 1);
    assert.equal(forced.summary.conflict, 1);
    assert.equal(forced.conflict[0].from_retained_snapshot, true);
    assert.equal(forced.summary.changed, 0);
  });

  it("auto-invalidates old cache collection version snapshots instead of reusing wrong dates", async () => {
    const dir = await freshDir("version-fixture");
    const cacheDir = await freshDir("version-cache");
    await writeFixture(dir, "official:algonauts-2027", algonautsHtml(), {
      contentType: "text/html; charset=utf-8",
    });
    const now = "2026-12-29T10:08:03.000Z";
    const oldOfficial = {
      slug: "algonauts-2027",
      contest_id: "algonauts-2027",
      title: "The Algonauts Project 2027 Challenge",
      readable_digest: "old-digest",
      readable_length: 123,
      key_dates: ["2026-12-02"],
      key_lines: ["Posted 2026-12-02"],
      schedule_dates: {
        raw_dates: ["2026-12-02"],
        effective_dates: ["2026-12-02"],
        timezone: null,
        timezone_confidence: "none",
        context_lines: ["Posted 2026-12-02"],
      },
      excerpt: "old excerpt",
      source_time: null,
    };
    const oldState = {
      schema: 1,
      updated_at: now,
      sources: {
        "official:algonauts-2027": {
          id: "official:algonauts-2027",
          url: "https://algonautsproject.com/2027/",
          configVersion: 3,
          etag: '"old-etag"',
          lastModified: null,
          fetchedAt: now,
          checkedAt: now,
          httpStatus: 200,
          digest: "old-digest",
          lastTrustedAt: now,
          snapshot: { official: oldOfficial, digest: "old-digest" },
          failures: 0,
          backoff_until: null,
          stopped: false,
          stopped_until: null,
          last_error: null,
        },
      },
      pending: {
        "official:algonauts-2027": {
          firstSeenAt: "2026-12-29T09:00:00.000Z",
          lastSeenAt: "2026-12-29T09:00:00.000Z",
          digest: "old-digest",
          catalog_dates: ["2026-12-14", "2027-06-14", "2027-06-21", "2027-07-01"],
          only_dates: true,
          schedule_review: true,
        },
      },
    };
    await writeFile(join(cacheDir, "state.json"), JSON.stringify(oldState, null, 2), "utf8");
    const report = await runPatrol({
      input: algonautsInput(),
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:algonauts-2027"],
      now,
    });
    assert.equal(report.due.length, 1);
    assert.equal(report.due[0].invalidated_cache, true);
    assert.equal(report.due[0].reason, "first_run");
    assert.equal(report.summary.http_requests, 1);
    assert.equal(report.summary.sources_ok, 1);
    assert.equal(report.summary.sources_invalidated, 1);
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.conflict, 0);
    assert.equal(report.summary.unchanged, 1);
    assert.equal(report.pending.length, 0);
    const state = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    const entry = state.sources["official:algonauts-2027"];
    assert.equal(entry.configVersion, 4);
    assert.equal(entry.snapshot.official.key_dates.includes("2026-12-02"), false);
    assert.deepEqual(entry.snapshot.official.key_dates, [
      "2026-12-14",
      "2027-06-14",
      "2027-06-21",
      "2027-07-01",
    ]);
  });

  it("sets source_blocked only for real blocked sources, not TTL-skipped trusted snapshots", async () => {
    const dir = await freshDir("skip-flag-fixture");
    const cacheDir = await freshDir("skip-flag-cache");
    await writeFixture(
      dir,
      "atcoder-upcoming",
      atCoderHtml([{ id: "abc491", time: "2027-01-02 21:00:00+0900", duration: "01:40" }]),
      { contentType: "text/html" },
    );
    const input = [
      baseInput({
        season: [
          {
            ...baseInput().season[0],
            start: "2027-01-03",
            end: "2027-01-03",
          },
        ],
      }),
    ];
    const first = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(first.changed.length, 1);
    assert.equal(first.changed[0].source_blocked, false);
    assert.equal(first.changed[0].from_retained_snapshot, false);

    const skipped = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      now: "2026-12-29T10:30:00Z",
    });
    assert.equal(skipped.summary.http_requests, 0);
    assert.equal(skipped.skipped[0].reason, "fresh");
    assert.equal(skipped.changed.length, 1);
    assert.equal(skipped.changed[0].from_retained_snapshot, true);
    assert.equal(skipped.changed[0].source_blocked, false);
    assert.equal(skipped.source_status[0].status, "skipped");

    await writeFixture(dir, "atcoder-upcoming", "forbidden", { status: 403 });
    const blocked = await runPatrol({
      input,
      cacheDir,
      fixtureDir: dir,
      sources: ["atcoder-upcoming"],
      force: true,
      now: "2026-12-29T11:00:00Z",
    });
    assert.equal(blocked.summary.sources_blocked, 1);
    assert.equal(blocked.blocked[0].reason, "http_403");
    assert.equal(blocked.blocked[0].kept_snapshot, true);
    assert.equal(blocked.changed.length, 1);
    assert.equal(blocked.changed[0].source_blocked, true);
    assert.equal(blocked.changed[0].from_retained_snapshot, true);
    assert.equal(blocked.summary.unchanged, 0);
  });

  it("deduplicates official sources against trusted and slash-variant URLs", async () => {
    const contests = sanitizeInput([
      {
        slug: "atcoder",
        name_zh: "AtCoder 比赛",
        periodic: true,
        official_url: "https://atcoder.jp/contests/",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-02" }],
      },
      {
        slug: "atcoder-alias",
        name_zh: "AtCoder 别名",
        periodic: true,
        official_url: "https://atcoder.jp/contests",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-02" }],
      },
      {
        slug: "demo-a",
        name_zh: "Demo A",
        periodic: false,
        official_url: "https://demo.example/contest/",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-02" }],
      },
      {
        slug: "demo-b",
        name_zh: "Demo B",
        periodic: false,
        official_url: "https://demo.example/contest",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-02" }],
      },
    ]);
    const sources = buildSourceList({
      nowMs: Date.parse("2026-12-29T10:00:00Z"),
      official: true,
      contests,
    });
    const atcoderUrlSources = sources.filter(
      (source) => (canonicalUrl(source.url) || source.url) === "https://atcoder.jp/contests",
    );
    assert.equal(atcoderUrlSources.length, 1);
    assert.equal(atcoderUrlSources[0].id, "atcoder-upcoming");
    assert.equal(atcoderUrlSources.some((source) => source.kind === "official"), false);
    const demoSources = sources.filter(
      (source) =>
        source.kind === "official" &&
        (canonicalUrl(source.url) || source.url) === "https://demo.example/contest",
    );
    assert.equal(demoSources.length, 1);
    assert.deepEqual(demoSources[0].slugs, ["demo-a", "demo-b"]);
    assert.equal(demoSources[0].url, "https://demo.example/contest/");
    assert.equal(contests.find((contest) => contest.slug === "demo-a").fetch_url, "https://demo.example/contest/");
  });

  it("does not issue duplicate official requests for atcoder root or trailing-slash aliases", async () => {
    const input = [
      {
        slug: "atcoder",
        name_zh: "AtCoder 比赛",
        periodic: true,
        official_url: "https://atcoder.jp/contests/",
        extra_links: [],
        season: [
          {
            year: 2027,
            phase: "contest",
            start: "2027-01-02",
            end: "2027-01-02",
            start_time: "20:00",
            end_time: "21:40",
            note_zh: "ABC491 https://atcoder.jp/contests/abc491",
          },
        ],
      },
    ];
    const report = await runPatrol({
      input,
      cacheDir: await freshDir("dedupe-atcoder-cache"),
      fixtureDir: FIXTURE_DIR,
      official: true,
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.sources_total, 4);
    assert.equal(report.source_status.some((item) => item.source_id === "official:atcoder"), false);
    assert.equal(
      report.source_status.filter(
        (item) => (canonicalUrl(item.url) || item.url) === "https://atcoder.jp/contests",
      ).length,
      1,
    );

    const dir = await freshDir("slash-alias-fixture");
    await writeFixture(
      dir,
      "official:demo-a",
      officialHtml("Demo Page", "Contest date: 2027-01-02. Schedule and rules for participants."),
      { contentType: "text/html" },
    );
    const shared = {
      name_zh: "共享官网",
      periodic: false,
      official_url: "https://demo.example/contest/",
      extra_links: [],
      season: [{ year: 2027, phase: "contest", start: "2027-01-02", end: "2027-01-02" }],
    };
    const aliasReport = await runPatrol({
      input: [
        { slug: "demo-a", ...shared },
        { slug: "demo-b", ...shared, official_url: "https://demo.example/contest" },
      ],
      cacheDir: await freshDir("slash-alias-cache"),
      fixtureDir: dir,
      official: true,
      sources: ["official:demo-a"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(aliasReport.summary.http_requests, 1);
    assert.equal(aliasReport.summary.sources_fetched, 1);
    assert.equal(aliasReport.source_status[0].url, "https://demo.example/contest/");
    assert.equal(aliasReport.unchanged.length, 2);
  });
});

describe("patrol official timezone offset parsing regressions", () => {
  function parseOfficialScheduleText(text) {
    const body = `<!doctype html><html><head><title>Timezone Fixture</title></head><body><main>
<h1>Timezone Fixture</h1>
<p>Welcome to the official fixture page with enough readable content for schedule parsing and validation.</p>
${text}
</main></body></html>`;
    const source = { id: "official:timezone-demo", kind: "official", slug: "timezone-demo", configVersion: 4 };
    const parsed = parseSourcePayload(source, Buffer.from(body), {
      source,
      contest: { slug: "timezone-demo" },
      headers: {},
    });
    assert.equal(parsed.ok, true);
    return parsed.official.schedule_dates;
  }

  it("parses UTC+2 Paris time and converts 18:00 to 00:00 next day Shanghai without labeling UTC", async () => {
    const schedule = parseOfficialScheduleText(
      `<p>31 March 2027</p>
<p>Submissions close</p>
<p>18:00 · Paris time (UTC+2)</p>`,
    );
    assert.equal(schedule.timezone, "UTC+2");
    assert.notEqual(schedule.timezone, "UTC");
    assert.equal(schedule.timezone_offset_minutes, 120);
    assert.equal(schedule.timezone_confidence, "explicit");
    assert.deepEqual(schedule.raw_dates, ["2027-03-31"]);
    assert.deepEqual(schedule.effective_dates, ["2027-04-01"]);
    assert.equal(schedule.ambiguous_conversions, 0);
    assert.equal(schedule.converted_dates.length, 1);
    assert.equal(schedule.converted_dates[0].effective_date, "2027-04-01");
    assert.equal(schedule.converted_dates[0].effective_time, "00:00");
    assert.equal(schedule.converted_dates[0].offset_minutes, 120);
    assert.equal(schedule.converted_dates[0].timezone, "UTC+2");

    const dir = await freshDir("aphp-fixture");
    const cacheDir = await freshDir("aphp-cache");
    await writeFixture(
      dir,
      "official:aphp-demo",
      `<!doctype html><html><head><title>MYOCARDIA</title></head><body><main>
<h1>MYOCARDIA</h1>
<p>Welcome to the MYOCARDIA official challenge timeline with readable information for participants and teams.</p>
<p>31 March 2027</p>
<p>Submissions close</p>
<p>18:00 · Paris time (UTC+2)</p>
</main></body></html>`,
      { contentType: "text/html; charset=utf-8" },
    );
    const singleDateInput = [
      {
        slug: "aphp-demo",
        name_zh: "MYOCARDIA 示例",
        periodic: false,
        official_url: "https://demo.example/aphp",
        extra_links: [],
        season: [{ year: 2027, phase: "contest", start: "2027-04-01", end: "2027-04-01" }],
      },
    ];
    const matched = await runPatrol({
      input: singleDateInput,
      cacheDir,
      fixtureDir: dir,
      official: true,
      sources: ["official:aphp-demo"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(matched.summary.changed, 0);
    assert.equal(matched.summary.conflict, 0);
    assert.equal(matched.summary.unchanged, 1);
    const state = JSON.parse(await readFile(join(cacheDir, "state.json"), "utf8"));
    const snapshot = state.sources["official:aphp-demo"].snapshot.official.schedule_dates;
    assert.equal(snapshot.timezone, "UTC+2");
    assert.equal(snapshot.timezone_offset_minutes, 120);
    assert.deepEqual(snapshot.effective_dates, ["2027-04-01"]);

    const subsetInput = [
      {
        ...singleDateInput[0],
        season: [
          { year: 2026, phase: "registration", start: "2026-11-26", end: "2027-04-01" },
        ],
      },
    ];
    const subset = await runPatrol({
      input: subsetInput,
      cacheDir: await freshDir("aphp-subset-cache"),
      fixtureDir: dir,
      official: true,
      sources: ["official:aphp-demo"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(subset.summary.changed, 0);
    assert.equal(subset.summary.conflict, 1);
    assert.equal(subset.conflict[0].kind, "official_schedule_review");
    assert.equal(subset.conflict[0].review_only, true);
    assert.equal(subset.conflict[0].apply_allowed, false);
    assert.equal(subset.conflict[0].timezone, "UTC+2");
    assert.equal(subset.conflict[0].timezone_offset_minutes, 120);
    assert.equal(subset.conflict[0].proposed_diffs.some((d) => d.path === "season.key_dates"), false);
  });

  it("handles plus/minus offsets, non-crossing times and GMT offsets accurately", () => {
    const utcMinus = parseOfficialScheduleText(
      `<p>Contest deadline: 31 March 2027</p><p>10:00 UTC-5</p>`,
    );
    assert.equal(utcMinus.timezone, "UTC-5");
    assert.equal(utcMinus.timezone_offset_minutes, -300);
    assert.deepEqual(utcMinus.effective_dates, ["2027-03-31"]);
    assert.equal(utcMinus.converted_dates[0].effective_time, "23:00");
    assert.equal(utcMinus.converted_dates[0].date_changed, false);

    const crossing = parseOfficialScheduleText(
      `<p>Contest deadline: 31 March 2027</p><p>23:00 UTC-5</p>`,
    );
    assert.deepEqual(crossing.effective_dates, ["2027-04-01"]);
    assert.equal(crossing.converted_dates[0].effective_time, "12:00");
    assert.equal(crossing.converted_dates[0].date_changed, true);

    const gmtHalfHour = parseOfficialScheduleText(
      `<p>Contest deadline: 31 March 2027</p><p>18:00 GMT+9:30</p>`,
    );
    assert.equal(gmtHalfHour.timezone, "UTC+9:30");
    assert.equal(gmtHalfHour.timezone_offset_minutes, 570);
    assert.deepEqual(gmtHalfHour.effective_dates, ["2027-03-31"]);
    assert.equal(gmtHalfHour.converted_dates[0].effective_time, "16:30");

    const utcZero = parseOfficialScheduleText(
      `<p>Contest deadline: 31 March 2027</p><p>18:00 UTC</p>`,
    );
    assert.equal(utcZero.timezone, "UTC");
    assert.equal(utcZero.timezone_offset_minutes, 0);
    assert.deepEqual(utcZero.effective_dates, ["2027-04-01"]);

    const plusTwo = parseOfficialScheduleText(
      `<p>Contest deadline: 31 March 2027</p><p>18:00 UTC+02:00</p>`,
    );
    assert.equal(plusTwo.timezone, "UTC+2");
    assert.equal(plusTwo.timezone_offset_minutes, 120);
    assert.deepEqual(plusTwo.effective_dates, ["2027-04-01"]);
  });

  it("marks mixed or ambiguous timezones for manual review instead of guessing", async () => {
    const mixed = parseOfficialScheduleText(
      `<p>Submission close: 31 March 2027</p><p>18:00 Paris time (UTC+2) / 10:00 New York time (UTC-5)</p>`,
    );
    assert.equal(mixed.timezone, "multi");
    assert.equal(mixed.timezone_offset_minutes, null);
    assert.deepEqual(mixed.timezone_offsets, [-300, 120]);
    assert.equal(mixed.timezone_confidence, "ambiguous");
    assert.ok(mixed.ambiguous_conversions > 0);
    assert.deepEqual(mixed.effective_dates, ["2027-03-31"]);
    assert.deepEqual(mixed.converted_dates, []);

    const unknownZone = parseOfficialScheduleText(
      `<p>31 March 2027</p><p>Submissions close</p><p>18:00</p>`,
    );
    assert.equal(unknownZone.timezone, null);
    assert.equal(unknownZone.timezone_offset_minutes, null);
    assert.equal(unknownZone.timezone_confidence, "none");
    assert.ok(unknownZone.ambiguous_conversions > 0);
    assert.deepEqual(unknownZone.effective_dates, ["2027-03-31"]);

    const plusMinus = parseOfficialScheduleText(
      `<p>Submission close: 31 March 2027</p><p>18:00 UTC±2</p>`,
    );
    assert.equal(plusMinus.timezone, "unknown");
    assert.equal(plusMinus.timezone_offset_minutes, null);
    assert.equal(plusMinus.timezone_confidence, "ambiguous");
    assert.deepEqual(plusMinus.effective_dates, ["2027-03-31"]);

    const perDate = parseOfficialScheduleText(
      `<p>31 March 2027</p><p>Submissions close</p><p>18:00 · Paris time (UTC+2)</p>
<p>30 April 2027</p><p>Submissions close</p><p>10:00 · New York time (UTC-5)</p>`,
    );
    assert.equal(perDate.timezone, "multi");
    assert.deepEqual(perDate.effective_dates, ["2027-04-01", "2027-04-30"]);
    assert.equal(perDate.ambiguous_conversions, 0);
    assert.ok(perDate.converted_dates.some((item) => item.raw_date === "2027-03-31" && item.effective_date === "2027-04-01"));
    assert.ok(perDate.converted_dates.some((item) => item.raw_date === "2027-04-30" && item.effective_time === "23:00" && item.date_changed === false));

    const dir = await freshDir("mixed-tz-fixture");
    await writeFixture(
      dir,
      "official:mixed-demo",
      `<!doctype html><html><head><title>Mixed TZ</title></head><body><main>
<h1>Mixed TZ</h1>
<p>Welcome to the official mixed timezone fixture with readable schedule details for all participants and teams.</p>
<p>Submission close: 31 March 2027</p>
<p>18:00 Paris time (UTC+2) / 10:00 New York time (UTC-5)</p>
</main></body></html>`,
      { contentType: "text/html; charset=utf-8" },
    );
    const report = await runPatrol({
      input: [
        {
          slug: "mixed-demo",
          name_zh: "混合时区示例",
          periodic: false,
          official_url: "https://demo.example/mixed",
          extra_links: [],
          season: [{ year: 2027, phase: "contest", start: "2027-03-31", end: "2027-03-31" }],
        },
      ],
      cacheDir: await freshDir("mixed-tz-cache"),
      fixtureDir: dir,
      official: true,
      sources: ["official:mixed-demo"],
      now: "2026-12-29T10:00:00Z",
    });
    assert.equal(report.summary.changed, 0);
    assert.equal(report.summary.conflict, 1);
    assert.equal(report.conflict[0].kind, "official_schedule_review");
    assert.equal(report.conflict[0].reason, "schedule_dates_timezone_or_time_ambiguous");
    assert.equal(report.conflict[0].review_only, true);
    assert.equal(report.conflict[0].timezone, "multi");
    assert.equal(report.conflict[0].timezone_offset_minutes, null);
    assert.deepEqual(report.conflict[0].timezone_offsets, [-300, 120]);
    assert.equal(report.conflict[0].proposed_diffs.some((d) => d.path === "season.key_dates"), false);
  });
});
