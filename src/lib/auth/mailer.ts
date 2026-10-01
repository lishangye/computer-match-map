/**
 * Outbound mail for account recovery.
 *
 * There is no SMTP provider wired into this project, so this module is the seam
 * rather than the transport: set `ATLAS_MAIL_WEBHOOK` to a URL that accepts
 * `{ to, subject, text }` and recovery mail goes out for real. With nothing
 * configured it does NOT silently pretend to have sent anything — it logs the
 * refusal, returns `delivered: false`, and the reset page says so to the
 * visitor instead of claiming "check your inbox".
 *
 * The reset token never reaches a log line by default. For local testing set
 * `ATLAS_MAIL_LOG_TOKEN=1`, which makes the un-redacted URL appear in the log —
 * an explicit, per-process opt-in rather than the default, because a log is
 * exactly the place a bearer credential should not quietly end up.
 */

export type Mail = { to: string; subject: string; text: string };

export type MailResult = {
  delivered: boolean;
  /** Why it was not delivered, for logging and for the UI copy. */
  reason: "sent" | "not-configured" | "failed";
};

const WEBHOOK_ENV = "ATLAS_MAIL_WEBHOOK";
const LOG_TOKEN_ENV = "ATLAS_MAIL_LOG_TOKEN";

function env(name: string): string | undefined {
  const value = typeof process !== "undefined" ? process.env[name] : undefined;
  return value && value.trim() ? value.trim() : undefined;
}

export function mailConfigured(): boolean {
  return Boolean(env(WEBHOOK_ENV));
}

/** True when the caller has explicitly opted into logging the un-redacted link. */
export function mailTokenLoggingEnabled(): boolean {
  const raw = env(LOG_TOKEN_ENV);
  return raw === "1" || raw?.toLowerCase() === "true";
}

/**
 * Hide the secret part of a reset URL so it is safe to write to a log that may
 * be shipped somewhere shared. Keeps enough to correlate with a user id.
 */
export function redactResetUrl(url: string): string {
  return url.replace(/([?&]token=)[^&]*/gi, "$1<redacted>");
}

/**
 * What to write for one mail attempt. Split out so the decision about whether a
 * token is safe to log lives in exactly one place.
 */
export function mailLogUrl(url: string): string {
  return mailTokenLoggingEnabled() ? url : redactResetUrl(url);
}

/**
 * Deliver one message. Never throws: a mail failure must not turn a password
 * reset into a 500 for the user.
 */
export async function sendMail(mail: Mail): Promise<MailResult> {
  const webhook = env(WEBHOOK_ENV);
  if (!webhook) {
    console.warn(
      `[mail] ${WEBHOOK_ENV} not set — message to ${mail.to} NOT delivered. subject=${mail.subject}`,
    );
    return { delivered: false, reason: "not-configured" };
  }
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(mail),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`[mail] webhook responded ${res.status} for ${mail.to}`);
      return { delivered: false, reason: "failed" };
    }
    return { delivered: true, reason: "sent" };
  } catch (err) {
    console.error(`[mail] webhook threw for ${mail.to}:`, err instanceof Error ? err.message : err);
    return { delivered: false, reason: "failed" };
  }
}
