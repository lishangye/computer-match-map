import { getRequest } from "@tanstack/react-start/server";
import { auth } from "./server";

/**
 * Bridge from a server function to Better Auth's own server API (server-only).
 *
 * `changePassword`, `setPassword`, `changeEmail` and `deleteUser` are Better Auth
 * endpoints, not app tables. They authenticate from the incoming request headers
 * — the session cookie, or the live-preview bearer token — and each owns the
 * rules that must not be reimplemented here: password hashing, session
 * revocation, re-authentication, the `user` table's own bookkeeping.
 *
 * Hand-rolling those against the `account` table would be the classic mistake:
 * a write that looks right, stores a hash in a format Better Auth cannot read,
 * and locks the account out permanently. So the only thing this module does is
 * hand Better Auth the same credentials the session was verified with.
 */

/**
 * Headers to present to `auth.api.*`.
 *
 * Empty when there is no ambient request (a background job, say) — Better Auth
 * then runs unauthenticated and rejects the call, which is the correct outcome
 * rather than a silent success against no session.
 */
export async function selfAuthHeaders(bearerToken?: string): Promise<Headers> {
  const request = getRequest();
  const headers = new Headers(request?.headers);
  if (bearerToken) headers.set("Authorization", `Bearer ${bearerToken}`);
  return headers;
}

/**
 * True when the signed-in identity owns a password credential.
 *
 * The site federates sign-in through the Grok broker, so most readers arrive
 * with an OAuth account and NO password at all. `changePassword` rejects those
 * and `setPassword` is the right call instead — the account page has to know
 * which one to offer, and getting it wrong shows a reader a form whose submit
 * always fails.
 */
export async function hasPasswordCredential(bearerToken?: string): Promise<boolean> {
  const headers = await selfAuthHeaders(bearerToken);
  const accounts = await auth.api
    .listUserAccounts({ headers })
    .then((rows: Array<{ providerId?: string }>) => rows ?? [])
    .catch(() => [] as Array<{ providerId?: string }>);
  return accounts.some((row: { providerId?: string }) => row?.providerId === "credential");
}

/**
 * Normalize a Better Auth error into something safe to show a reader.
 *
 * Better Auth returns `APIError` with a stable `body.code`. The messages are
 * mapped rather than passed through because the raw ones leak whether an email
 * exists ("USER_ALREADY_EXISTS") on a flow that must not answer that question.
 */
export function describeSelfServiceError(err: unknown): string {
  const code =
    err && typeof err === "object" && "body" in err
      ? ((err as { body?: { code?: string } }).body?.code ?? "")
      : "";
  switch (code) {
    case "INVALID_PASSWORD":
      return "当前密码不正确 / Current password is incorrect";
    case "PASSWORD_TOO_SHORT":
      return "新密码太短，至少 8 位 / New password is too short (min 8)";
    case "PASSWORD_TOO_LONG":
      return "新密码太长 / New password is too long";
    case "USER_NOT_FOUND":
      return "账号不存在 / Account not found";
    case "CREDENTIAL_ACCOUNT_NOT_FOUND":
      return "这个账号还没有设置密码 / This account has no password yet";
    case "EMAIL_NOT_VERIFIED":
      return "邮箱尚未验证 / Email is not verified";
    default:
      return "操作失败，请稍后重试 / Something went wrong, please try again";
  }
}
