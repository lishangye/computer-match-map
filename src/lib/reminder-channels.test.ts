import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Reminder } from "./reminders.ts";
import {
  ReminderChannelError,
  buildReminderChannelRequest,
  buildReminderWebhookTestRequest,
  normalizeWebhookChannel,
  redactReminderTarget,
  validateReminderWebhook,
} from "./reminder-channels.ts";

const reminder: Reminder = {
  slug: "ai-cup",
  kind: "registration",
  phase: "registration",
  date: "2026-10-05",
  daysLeft: 4,
  name: { zh: "AI 数据科学杯", en: "AI Data Cup" },
  short: { zh: "AI 杯", en: "AI Cup" },
  category: "ai",
  officialUrl: "https://example.org/ai-cup",
  saved: true,
};

const SITE = "https://atlas.example/";

describe("reminder channel payload formatting", () => {
  it("builds a generic JSON webhook payload with the reminders", () => {
    const built = buildReminderChannelRequest({
      channel: "generic",
      reminders: [reminder],
      lang: "zh",
      siteUrl: SITE,
      webhookUrl: "https://hooks.example.com/atlas",
    });
    assert.ok(built && built.channel === "generic");
    assert.equal(built.request.method, "POST");
    assert.equal(built.request.url, "https://hooks.example.com/atlas");
    assert.match(built.request.headers["Content-Type"], /application\/json/);
    const body = JSON.parse(built.request.body);
    assert.equal(body.event, "contest_atlas.reminders");
    assert.equal(body.lang, "zh");
    assert.equal(body.siteUrl, "https://atlas.example");
    assert.equal(body.count, 1);
    assert.equal(body.reminders[0].slug, "ai-cup");
    assert.equal(body.reminders[0].category, "ai");
    assert.equal(body.reminders[0].date, "2026-10-05");
  });

  it("builds Bark, Feishu and Telegram bodies for the same reminder", () => {
    const bark = buildReminderChannelRequest({
      channel: "bark",
      reminders: [reminder],
      lang: "zh",
      siteUrl: SITE,
      webhookUrl: "https://api.day.app/device-key",
    });
    assert.ok(bark && bark.channel === "bark");
    const barkBody = JSON.parse(bark.request.body);
    assert.equal(barkBody.title, "赛图 · 即将截止的赛程（1）");
    assert.match(barkBody.body, /AI 数据科学杯/);
    assert.equal(barkBody.url, "https://atlas.example");

    const feishu = buildReminderChannelRequest({
      channel: "feishu",
      reminders: [reminder],
      lang: "en",
      siteUrl: SITE,
      webhookUrl: "https://open.feishu.cn/open-apis/bot/v2/hook/abc",
    });
    assert.ok(feishu && feishu.channel === "feishu");
    const feishuBody = JSON.parse(feishu.request.body);
    assert.equal(feishuBody.msg_type, "text");
    assert.match(feishuBody.content.text, /AI Data Cup/);
    assert.match(feishuBody.content.text, /sign-up closes/);

    const telegram = buildReminderChannelRequest({
      channel: "telegram",
      reminders: [reminder],
      lang: "zh",
      siteUrl: SITE,
      webhookUrl: "https://api.telegram.org/bot123:secret-token",
      telegramChatId: "-100123456",
    });
    assert.ok(telegram && telegram.channel === "telegram");
    assert.equal(telegram.request.url, "https://api.telegram.org/bot123:secret-token/sendMessage");
    const telegramBody = JSON.parse(telegram.request.body);
    assert.equal(telegramBody.chat_id, "-100123456");
    assert.equal(telegramBody.disable_web_page_preview, true);
    assert.match(telegramBody.text, /AI 数据科学杯/);
  });

  it("builds the mail digest and refuses empty digests", () => {
    const mail = buildReminderChannelRequest({
      channel: "mail",
      reminders: [reminder],
      lang: "zh",
      siteUrl: SITE,
      email: "reader@example.com",
    });
    assert.ok(mail && mail.channel === "mail");
    assert.equal(mail.mail.to, "reader@example.com");
    assert.match(mail.mail.subject, /未来 1 个/);
    assert.match(mail.mail.text, /AI 数据科学杯/);
    assert.match(mail.mail.text, /2026-10-05/);

    assert.equal(
      buildReminderChannelRequest({
        channel: "mail",
        reminders: [],
        lang: "zh",
        siteUrl: SITE,
        email: "reader@example.com",
      }),
      null,
    );
  });

  it("requires a telegram chat id", () => {
    assert.throws(
      () =>
        buildReminderChannelRequest({
          channel: "telegram",
          reminders: [reminder],
          lang: "zh",
          siteUrl: SITE,
          webhookUrl: "https://api.telegram.org/bot123:secret-token",
        }),
      (err: unknown) => err instanceof ReminderChannelError && err.code === "missing-telegram-chat-id",
    );
  });
});

describe("reminder webhook SSRF validation", () => {
  it("accepts ordinary public https endpoints", () => {
    const ok = validateReminderWebhook("https://hooks.example.com/atlas?x=1");
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.url.hostname, "hooks.example.com");
    assert.equal(validateReminderWebhook("https://api.telegram.org/bot123/sendMessage").ok, true);
  });

  it("refuses loopback, private ranges, metadata, credentials and non-http(s)", () => {
    for (const url of [
      "http://localhost:3000/hook",
      "https://localhost/hook",
      "http://127.0.0.1:9000/hook",
      "https://127.0.0.1/hook",
      "https://[::1]/hook",
      "https://[fc00::1]/hook",
      "https://10.0.0.5/hook",
      "https://192.168.1.1/hook",
      "https://172.16.0.1/hook",
      "https://169.254.169.254/latest/meta-data/",
      "https://metadata.google.internal/v1",
      "https://hooks.internal/hook",
      "https://redis.local/hook",
      "http://hooks.example.com/hook",
      "file:///etc/passwd",
      "gopher://example.com/",
      "https://user:pass@hooks.example.com/hook",
      "not a url",
      "",
    ]) {
      assert.equal(validateReminderWebhook(url).ok, false, `expected ${url} to be rejected`);
    }
  });

  it("buildReminderChannelRequest refuses an unsafe webhook before any fetch", () => {
    assert.throws(
      () =>
        buildReminderChannelRequest({
          channel: "generic",
          reminders: [reminder],
          lang: "zh",
          siteUrl: SITE,
          webhookUrl: "https://169.254.169.254/latest/meta-data/",
        }),
      (err: unknown) => err instanceof ReminderChannelError && err.code === "invalid-webhook-url",
    );
  });

  it("formats test pushes and redacts URLs for logs", () => {
    const test = buildReminderWebhookTestRequest({
      channel: "telegram",
      webhookUrl: "https://api.telegram.org/bot123:secret-token",
      telegramChatId: "42",
      lang: "en",
      siteUrl: SITE,
    });
    assert.match(test.url, /\/sendMessage$/);
    const body = JSON.parse(test.body);
    assert.equal(body.chat_id, "42");
    assert.match(body.text, /test message/i);

    const generic = buildReminderWebhookTestRequest({
      channel: "generic",
      webhookUrl: "https://hooks.example.com/atlas?token=topsecret",
      lang: "zh",
      siteUrl: SITE,
    });
    assert.equal(JSON.parse(generic.body).event, "contest_atlas.test");

    const safe = redactReminderTarget("https://api.telegram.org/bot123:secret-token/sendMessage");
    assert.equal(safe, "api.telegram.org");
    assert.equal(safe.includes("secret-token"), false);
    assert.equal(redactReminderTarget("not a url"), "(invalid)");
    assert.equal(redactReminderTarget(""), "(none)");
    assert.equal(normalizeWebhookChannel("bogus"), "generic");
    assert.equal(normalizeWebhookChannel("feishu"), "feishu");
  });
});
