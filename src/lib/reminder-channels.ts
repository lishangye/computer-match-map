/**
 * Pure formatting + validation for outbound DDL reminders.
 *
 * The dispatcher (`scripts/dispatch-reminders.mjs`) and the account page's
 * "send test" action share this module so a channel cannot be formatted one way
 * in the CLI and another way in the UI. It has no database or Vite alias
 * imports, so `node --test` can exercise every channel directly.
 *
 * URL safety: `validateWebhookUrl` in `agent/webhook-url.ts` is the base rule,
 * with one deliberate tightening for reader-supplied reminder targets: loopback
 * is refused too. That helper allows loopback for an operator testing a local
 * receiver on their own machine; a reminder dispatcher runs unattended against
 * reader-supplied URLs, so even loopback becomes an SSRF target there.
 */
import type { Lang } from "../data/types.ts";
import { digestText, WEBHOOK_CHANNELS, type Reminder, type WebhookChannel } from "./reminders.ts";
import { validateWebhookUrl } from "./agent/webhook-url.ts";

export { WEBHOOK_CHANNELS };

export type ReminderChannel = "mail" | WebhookChannel;

export type ReminderMailPayload = { to: string; subject: string; text: string };

export type ReminderHttpRequest = {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
};

export type ReminderChannelRequest =
  | { channel: "mail"; mail: ReminderMailPayload }
  | { channel: WebhookChannel; request: ReminderHttpRequest };

export type ReminderChannelErrorCode =
  | "missing-email"
  | "missing-telegram-chat-id"
  | "invalid-webhook-url"
  | "unknown-channel";

export class ReminderChannelError extends Error {
  readonly code: ReminderChannelErrorCode;
  constructor(code: ReminderChannelErrorCode, message: string) {
    super(message);
    this.name = "ReminderChannelError";
    this.code = code;
  }
}

export type ReminderWebhookCheck =
  | { ok: true; url: URL; href: string }
  | { ok: false; reason: string };

function ipv4Private(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if (![a, b, c, d].every((n) => n !== undefined && n >= 0 && n <= 255)) return false;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b! >= 16 && b! <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b! >= 64 && b! <= 127) return true; // carrier-grade NAT
  return false;
}

function forbiddenHostReason(host: string): string | null {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost")) return "loopback address is not allowed";
  if (ipv4Private(h)) {
    return h === "0.0.0.0" ? "private address is not allowed" : "private or loopback address is not allowed";
  }
  if (h === "::1" || h === "0:0:0:0:0:0:0:1") return "loopback address is not allowed";
  if (h === "::" || h === "0:0:0:0:0:0:0:0") return "private address is not allowed";
  // Unique-local (fc00::/7) and link-local (fe80::/10) IPv6 literals.
  if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return "private address is not allowed";
  if (/^fe[89ab][0-9a-f]?:/.test(h)) return "private address is not allowed";
  // IPv4-mapped IPv6 (`::ffff:127.0.0.1`, `::ffff:10.0.0.1`).
  if (h.startsWith("::ffff:")) {
    const tail = h.slice("::ffff:".length);
    if (ipv4Private(tail)) return "private or loopback address is not allowed";
  }
  return null;
}

/**
 * Validate a reader/SQL-supplied reminder webhook URL.
 *
 * Rejects non-http(s), embedded credentials, cloud metadata, private ranges,
 * `.internal` / `.local` hosts and loopback (unlike the Agent API's local test
 * exception). Returns the parsed URL so callers never fetch an unchecked string.
 */
export function validateReminderWebhook(raw: string): ReminderWebhookCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "webhook URL is empty" };
  if (trimmed.length > 2048) return { ok: false, reason: "webhook URL is too long" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "not a valid absolute URL" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: `protocol ${parsed.protocol} is not allowed` };
  }
  const hostReason = forbiddenHostReason(parsed.hostname);
  if (hostReason) return { ok: false, reason: hostReason };
  const base = validateWebhookUrl(trimmed);
  if (!base.ok) return { ok: false, reason: base.reason };
  return { ok: true, url: parsed, href: trimmed };
}

export function normalizeWebhookChannel(value: unknown): WebhookChannel {
  return typeof value === "string" && (WEBHOOK_CHANNELS as readonly string[]).includes(value)
    ? (value as WebhookChannel)
    : "generic";
}

export function isReminderChannel(value: unknown): value is ReminderChannel {
  return value === "mail" || normalizeWebhookChannel(value) === value;
}

function site(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

export type ReminderMessage = { title: string; body: string };

/** Human message shared by every channel; null when there is nothing to say. */
export function buildReminderMessage(
  reminders: readonly Reminder[],
  lang: Lang,
  siteUrl: string,
): ReminderMessage | null {
  if (reminders.length === 0) return null;
  const body = digestText(reminders, lang, site(siteUrl));
  if (!body) return null;
  const title =
    lang === "zh"
      ? `赛图 · 即将截止的赛程（${reminders.length}）`
      : `Contest Atlas · upcoming deadlines (${reminders.length})`;
  return { title, body };
}

function buildMailPayload(
  to: string,
  reminders: readonly Reminder[],
  lang: Lang,
  siteUrl: string,
): ReminderMailPayload | null {
  const message = buildReminderMessage(reminders, lang, siteUrl);
  if (!message) return null;
  return {
    to,
    subject:
      lang === "zh"
        ? `赛图：未来 ${reminders.length} 个报名/开赛节点`
        : `Contest Atlas: ${reminders.length} upcoming sign-up${reminders.length === 1 ? "" : "s"} and starts`,
    text: message.body,
  };
}

function telegramSendUrl(url: URL): string {
  const basePath = url.pathname.replace(/\/+$/, "");
  const path = /\/sendMessage$/i.test(basePath) ? basePath : `${basePath}/sendMessage`;
  return `${url.origin}${path}${url.search}`;
}

function webhookRequest(input: {
  channel: WebhookChannel;
  href: string;
  url: URL;
  telegramChatId?: string | null;
  title: string;
  body: string;
  lang: Lang;
  siteUrl: string;
  reminders?: readonly Reminder[];
}): ReminderHttpRequest {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "User-Agent": "ContestAtlas-Reminders/1",
    "X-Atlas-Channel": input.channel,
  };
  const cleanSite = site(input.siteUrl);

  if (input.channel === "bark") {
    const payload: Record<string, unknown> = {
      title: input.title,
      body: input.body,
      group: "Contest Atlas",
      url: cleanSite,
    };
    return {
      url: input.href,
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    };
  }

  if (input.channel === "feishu") {
    return {
      url: input.href,
      method: "POST",
      headers,
      body: JSON.stringify({
        msg_type: "text",
        content: { text: `${input.title}\n\n${input.body}` },
      }),
    };
  }

  if (input.channel === "telegram") {
    const chatId = input.telegramChatId?.trim() ?? "";
    if (!chatId || /\s/.test(chatId) || chatId.length > 64) {
      throw new ReminderChannelError("missing-telegram-chat-id", "telegram_chat_id is required for Telegram");
    }
    return {
      url: telegramSendUrl(input.url),
      method: "POST",
      headers,
      body: JSON.stringify({
        chat_id: chatId,
        text: `${input.title}\n\n${input.body}`,
        disable_web_page_preview: true,
      }),
    };
  }

  // Generic receiver: a stable JSON contract with no credentials.
  return {
    url: input.href,
    method: "POST",
    headers,
    body: JSON.stringify(
      input.reminders
        ? {
            event: "contest_atlas.reminders",
            lang: input.lang,
            siteUrl: cleanSite,
            count: input.reminders.length,
            reminders: input.reminders.map((reminder) => ({
              slug: reminder.slug,
              kind: reminder.kind,
              phase: reminder.phase,
              date: reminder.date,
              daysLeft: reminder.daysLeft,
              name: reminder.name,
              category: reminder.category,
              officialUrl: reminder.officialUrl,
            })),
          }
        : {
            event: "contest_atlas.test",
            lang: input.lang,
            siteUrl: cleanSite,
            message: input.body,
          },
    ),
  };
}

export type BuildReminderChannelInput = {
  channel: ReminderChannel;
  reminders: readonly Reminder[];
  lang: Lang;
  siteUrl: string;
  email?: string | null;
  webhookUrl?: string | null;
  telegramChatId?: string | null;
};

/**
 * Build the request/body for one delivery channel. Returns null when there are
 * no reminders to say anything about (the caller must not send an empty mail).
 */
export function buildReminderChannelRequest(
  input: BuildReminderChannelInput,
): ReminderChannelRequest | null {
  if (input.reminders.length === 0) return null;
  const channel = input.channel;
  if (channel === "mail") {
    const to = input.email?.trim() ?? "";
    if (!to) throw new ReminderChannelError("missing-email", "email address is required for mail");
    const mail = buildMailPayload(to, input.reminders, input.lang, input.siteUrl);
    if (!mail) return null;
    return { channel: "mail", mail };
  }
  if (!(WEBHOOK_CHANNELS as readonly string[]).includes(channel)) {
    throw new ReminderChannelError("unknown-channel", `unknown channel: ${String(channel)}`);
  }
  const checked = validateReminderWebhook(input.webhookUrl ?? "");
  if (!checked.ok) {
    throw new ReminderChannelError("invalid-webhook-url", checked.reason);
  }
  const message = buildReminderMessage(input.reminders, input.lang, input.siteUrl);
  if (!message) return null;
  return {
    channel,
    request: webhookRequest({
      channel,
      href: checked.href,
      url: checked.url,
      telegramChatId: input.telegramChatId,
      title: message.title,
      body: message.body,
      lang: input.lang,
      siteUrl: input.siteUrl,
      reminders: input.reminders,
    }),
  };
}

/** One-key test push from the account page. Uses the same validation path. */
export function buildReminderWebhookTestRequest(input: {
  channel: WebhookChannel;
  webhookUrl: string;
  telegramChatId?: string | null;
  lang: Lang;
  siteUrl: string;
}): ReminderHttpRequest {
  const channel = normalizeWebhookChannel(input.channel);
  const checked = validateReminderWebhook(input.webhookUrl);
  if (!checked.ok) {
    throw new ReminderChannelError("invalid-webhook-url", checked.reason);
  }
  const title = input.lang === "zh" ? "赛图 · 测试推送" : "Contest Atlas · test notification";
  const body =
    input.lang === "zh"
      ? "这是一条测试消息。收到它说明提醒渠道配置正确。"
      : "This is a test message. Receiving it means your reminder channel is configured.";
  return webhookRequest({
    channel,
    href: checked.href,
    url: checked.url,
    telegramChatId: input.telegramChatId,
    title,
    body,
    lang: input.lang,
    siteUrl: input.siteUrl,
  });
}

/**
 * Safe log/message label for a configured target: host only, never path/query
 * (which may carry a Bot token or receiver secret).
 */
export function redactReminderTarget(raw: string | null | undefined): string {
  if (!raw) return "(none)";
  try {
    return new URL(raw).hostname || "(invalid)";
  } catch {
    return "(invalid)";
  }
}
