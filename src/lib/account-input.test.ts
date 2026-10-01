import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AccountInputError,
  assertCurrentPassword,
  assertDeleteConfirmation,
  assertEmailChange,
  assertNewPassword,
  DELETE_CONFIRM_PHRASE,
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
  it("accepts the exact phrase", () => {
    assert.doesNotThrow(() => assertDeleteConfirmation(`  ${DELETE_CONFIRM_PHRASE}  `, "a@b.co"));
  });

  it("rejects everything one character away from the phrase", () => {
    // A confirm button is not a confirmation for an irreversible delete. The
    // negative fixtures sit right against the boundary rather than being
    // obviously-wrong strings, which would pass even with a prefix check.
    const nearMisses = [
      DELETE_CONFIRM_PHRASE.slice(0, -1), // one character short
      `${DELETE_CONFIRM_PHRASE}好`, // one character long
      "删除我的帐号", // 帐/账 — visually near-identical, the realistic typo
      ` ${DELETE_CONFIRM_PHRASE} `, // padded: must still be ACCEPTED
    ];
    for (const near of nearMisses.slice(0, 3)) {
      assert.throws(
        () => assertDeleteConfirmation(near, "a@b.co"),
        (err: unknown) => err instanceof AccountInputError && err.field === "confirm",
        JSON.stringify(near),
      );
    }
    // The padded form is whitespace, not content, and must still pass.
    assert.doesNotThrow(() => assertDeleteConfirmation(nearMisses[3], "a@b.co"));
  });

  it("rejects an empty confirmation", () => {
    assert.equal(fieldOf(() => assertDeleteConfirmation("   ", "a@b.co")), "confirm");
  });

  it("refuses to proceed when the account has no email to confirm against", () => {
    assert.equal(fieldOf(() => assertDeleteConfirmation(DELETE_CONFIRM_PHRASE, "")), "confirm");
  });
});
