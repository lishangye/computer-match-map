/**
 * Client-side interpretation of `/api/mail-status`.
 *
 * The endpoint returns `{ ok: true, data: { configured: boolean } }`. Anything
 * else — a failed request, a proxy error page, an older response shape — must
 * stay `null` ("unknown") rather than guess that mail is broken: telling a
 * visitor "no email was sent" on a working deployment is worse than saying
 * nothing. Kept pure so the forgot-password notice logic can be tested without
 * a browser.
 */
export type MailConfigured = boolean | null;

export function parseMailStatus(payload: unknown): MailConfigured {
  if (!payload || typeof payload !== "object") return null;
  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object") return null;
  const configured = (data as { configured?: unknown }).configured;
  if (configured === true) return true;
  if (configured === false) return false;
  return null;
}

export type ForgotPasswordMailView = {
  /** Pre-submit warning shown as soon as the page learns mail is unconfigured. */
  showPreSubmitNotice: boolean;
  /** Post-submit explanation on a deployment with no mail provider. */
  showSentNoMail: boolean;
  /** Post-submit spam hint on a deployment that does send mail. */
  showSentSpam: boolean;
};

export function forgotPasswordMailView(mailOn: MailConfigured, sent: boolean): ForgotPasswordMailView {
  return {
    showPreSubmitNotice: !sent && mailOn === false,
    showSentNoMail: sent && mailOn === false,
    showSentSpam: sent && mailOn === true,
  };
}
