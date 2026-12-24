import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AccountInputError,
  assertCurrentPassword,
  assertDeleteConfirmation,
  assertEmailChange,
  assertNewPassword,
  isValidEmail,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
} from "./account-input.ts";

function fieldOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof AccountInputError, `expected AccountInputError, got ${String(err)}`);
    return err.field;
  }
  throw new Error("expected a throw");
}

describe("normalizeEmail", () => {
  it("trims and lowercases, because addresses are compared case-insensitively", () => {
    assert.equal(normalizeEmail("  Foo@Example.COM "), "foo@example.com");
  });

  it("returns empty for non-strings instead of throwing", () => {
    assert.equal(normalizeEmail(undefined), "");
    assert.equal(normalizeEmail(42), "");
    assert.equal(normalizeEmail(null), "");
  });
});

describe("isValidEmail", () => {
  it("accepts ordinary addresses", () => {
    for (const ok of ["a@b.co", "first.last+tag@sub.example.com"]) {
      assert.equal(isValidEmail(ok), true, ok);
    }
  });

  it("rejects shapes that would break a mail header or a lookup", () => {
    for (const bad of [
      "",
      "no-at-sign",
      "@example.com",
      "user@",
      "user@localhost",
      "user@@example.com",
      "user name@example.com",
      // A newline in the field is mail-header injection into the reset mail.
      "user@example.com\nBcc: victim@example.com",
      "user@.com",
      "user@example.",
    ]) {
      assert.equal(isValidEmail(bad), false, JSON.stringify(bad));
    }
  });

  it("rejects an address past the practical maximum", () => {
    const long = `${"a".repeat(60)}@${"b".repeat(200)}.com`;
    assert.ok(long.length > MAX_EMAIL_LENGTH);
    assert.equal(isValidEmail(long), false);
  });
});

describe("assertEmailChange", () => {
  it("normalizes and returns the new address", () => {
    assert.equal(assertEmailChange(" NEW@Example.com ", "old@example.com"), "new@example.com");
  });

  it("rejects a no-op change instead of silently succeeding", () => {
    // An account page that accepts a change and then reports nothing is the
    // exact silent-no-op failure this work item exists to remove.
    assert.equal(fieldOf(() => assertEmailChange("Same@Example.com", "same@example.com")), "newEmail");
  });

  it("rejects an invalid address on the newEmail field", () => {
    assert.equal(fieldOf(() => assertEmailChange("nope", "old@example.com")), "newEmail");
  });
});

describe("assertNewPassword", () => {
  it("pins the documented 8-character floor", () => {
    // The server's Better Auth config and every guide promise 8 characters.
    // Deriving the fixtures from the constant alone would let all of them drift
    // down to 5 together without failing a test.
    assert.equal(MIN_PASSWORD_LENGTH, 8);
    assert.equal(assertNewPassword("12345678"), "12345678");
    assert.throws(() => assertNewPassword("1234567"));
  });

  it("accepts a password at the lower bound", () => {
    // Derived from the failing case by removing exactly one character, so an
    // off-by-one in the bound shows up here rather than in production.
    const exact = "x".repeat(MIN_PASSWORD_LENGTH);
    assert.equal(assertNewPassword(exact), exact);
    assert.throws(() => assertNewPassword("x".repeat(MIN_PASSWORD_LENGTH - 1)));
  });

  it("rejects a non-string", () => {
    assert.equal(fieldOf(() => assertNewPassword(undefined)), "newPassword");
    assert.equal(fieldOf(() => assertNewPassword(12345678)), "newPassword");
  });

  it("rejects a password past the cap", () => {
    assert.equal(fieldOf(() => assertNewPassword("x".repeat(MAX_PASSWORD_LENGTH + 1))), "newPassword");
  });
});

describe("assertCurrentPassword", () => {
  it("requires a non-empty string", () => {
    assert.equal(assertCurrentPassword("old-one"), "old-one");
    assert.equal(fieldOf(() => assertCurrentPassword("")), "currentPassword");
    assert.equal(fieldOf(() => assertCurrentPassword(undefined)), "currentPassword");
  });
});

describe("assertDeleteConfirmation", () => {
  const EMAIL = "reader@example.com";

  it("accepts the account's own address, case and surrounding space aside", () => {
    assert.doesNotThrow(() => assertDeleteConfirmation(EMAIL, EMAIL));
    assert.doesNotThrow(() => assertDeleteConfirmation(`  ${EMAIL}  `, EMAIL));
    assert.doesNotThrow(() => assertDeleteConfirmation(EMAIL.toUpperCase(), EMAIL));
  });

  it("rejects another account's address, including near misses", () => {
    // The negative fixtures sit right against the boundary rather than being
    // obviously-wrong strings, which would pass even with a prefix check.
    const nearMisses = [
      EMAIL.slice(0, -1), // one character short
      `${EMAIL}.`, // one character long
      "Reader@example.com ", // trailing space only — accepted, so use case instead
      "reader@example.co", // a different (real) domain
      "reader@evil-example.com", // the same local part at an attacker-controlled domain
    ];
    for (const near of nearMisses.slice(0, 2).concat(nearMisses.slice(3))) {
      assert.throws(
        () => assertDeleteConfirmation(near, EMAIL),
        (err: unknown) => err instanceof AccountInputError && err.field === "confirm",
        JSON.stringify(near),
      );
    }
    // Case is not content: a reader who pasted their address with capitals meant it.
    assert.doesNotThrow(() => assertDeleteConfirmation(nearMisses[2], EMAIL));
  });

  it("rejects a fixed phrase that used to be the answer", () => {
    // The phrase this check originally required was a constant printed on the same
    // page, so anyone who had read the form once could delete an account from
    // memory. The check is now per-account; this pins that the old value no longer
    // works, at zero distance from the trigger.
    assert.throws(
      () => assertDeleteConfirmation("删除我的账号", EMAIL),
      (err: unknown) => err instanceof AccountInputError && err.field === "confirm",
    );
    // …and neither does a near-identical constant, which is the shape a future
    // re-introduction would take.
    assert.throws(
      () => assertDeleteConfirmation("删除我的帐号", EMAIL),
      (err: unknown) => err instanceof AccountInputError && err.field === "confirm",
    );
  });

  it("rejects an empty confirmation", () => {
    assert.equal(fieldOf(() => assertDeleteConfirmation("   ", EMAIL)), "confirm");
  });

  it("refuses to proceed when the account has no email to confirm against", () => {
    assert.equal(fieldOf(() => assertDeleteConfirmation(EMAIL, "")), "confirm");
    // The dangerous inversion: an account with no address plus an empty field would
    // be two empty strings comparing equal, which is a delete button that is
    // enabled before the reader has typed anything.
    assert.equal(fieldOf(() => assertDeleteConfirmation("", "")), "confirm");
  });
});
