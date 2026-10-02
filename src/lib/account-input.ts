// Relative import, not `@/`: exercised by `node --test` via
// `account-input.test.ts`.

/**
 * Input rules for the account self-service forms.
 *
 * The account page used to be read-only, so these paths had no validation at
 * all. They are pulled out of the server functions so each rule can be pinned by
 * a test rather than discovered by a reader submitting a bad form.
 *
 * Lengths are deliberately generous but bounded: an email column and a password
 * field are both attacker-controlled here, and an unbounded string that reaches
 * Better Auth (or the mail relay) is a denial-of-service vector.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_EMAIL_LENGTH = 254; // RFC 5321 practical maximum

/**
 * Deliberately conservative address check.
 *
 * Not RFC 5322 — that grammar accepts addresses no real mailbox has. What this
 * rejects is what actually causes harm here: a missing or doubled `@`, a
 * whitespace or newline (mail-header injection into the reset mail), and an
 * empty or dot-only domain.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export type FieldError = { field: string; message: string };

export class AccountInputError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "AccountInputError";
    this.field = field;
  }
}

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(value: string): boolean {
  return value.length > 0 && value.length <= MAX_EMAIL_LENGTH && EMAIL_RE.test(value);
}

/**
 * Validate a requested email change.
 *
 * Rejects a no-op (same address) explicitly rather than letting Better Auth
 * handle it: the caller renders "已是当前邮箱" and an account page that appears
 * to accept a change and then reports nothing is the exact silent-no-op failure
 * this whole work item is about.
 */
export function assertEmailChange(newEmail: string, currentEmail: string): string {
  const email = normalizeEmail(newEmail);
  if (!isValidEmail(email)) throw new AccountInputError("newEmail", "邮箱格式不正确 / Invalid email address");
  if (email === normalizeEmail(currentEmail)) {
    throw new AccountInputError("newEmail", "新邮箱与当前邮箱相同 / Same as the current email");
  }
  return email;
}

export function assertNewPassword(value: unknown): string {
  if (typeof value !== "string") throw new AccountInputError("newPassword", "请输入新密码 / Enter a new password");
  const password = value;
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AccountInputError(
      "newPassword",
      `密码至少 ${MIN_PASSWORD_LENGTH} 位 / Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new AccountInputError("newPassword", "密码太长 / Password is too long");
  }
  return password;
}

export function assertCurrentPassword(value: unknown): string {
  if (typeof value !== "string" || !value) {
    throw new AccountInputError("currentPassword", "请输入当前密码 / Enter your current password");
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    throw new AccountInputError("currentPassword", "密码太长 / Password is too long");
  }
  return value;
}

/**
 * The reader must type this account's own email address to delete it.
 *
 * A confirm *button* is not a confirmation for an irreversible action, and this one
 * removes every saved contest and note with no undo. It also has to be something the
 * reader cannot produce without reading the screen, which rules out a fixed phrase:
 * a constant printed on the page is typeable from memory after one visit, and the
 * first version of this file did exactly that while its own comment claimed the
 * opposite. The address is per-account, so it is both a memoryless check and a
 * confirmation that you are acting on the account you think you are.
 *
 * Compared case-insensitively: addresses are normalised to lower case on the way in
 * (`normalizeEmail`) but a reader may well paste their address as they registered
 * it, capitals and all.
 */
export function assertDeleteConfirmation(typed: unknown, email: string): void {
  const expected = normalizeEmail(email);
  if (!expected) {
    throw new AccountInputError("confirm", "账号缺少邮箱，无法确认 / Account has no email to confirm");
  }
  const value = normalizeEmail(typed);
  if (!value) throw new AccountInputError("confirm", "请输入你的邮箱以确认 / Type your email address to confirm");
  if (value !== expected) {
    throw new AccountInputError("confirm", "邮箱不匹配，请输入本账号的邮箱 / That is not this account\u2019s address");
  }
}
