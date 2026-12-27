import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { dictionary } from "./dictionary.ts";

/**
 * Static guard for the owner-reported copy bug: every form submit button on
 * /account rendered the bookmark label `收藏` because the forms reused
 * `t.save` (which is for saving a contest, not saving a form).
 *
 * Keep `t.save` / `t.saved` / `t.saveLocked` strictly for contest bookmarking.
 */

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

function sourceFiles(): string[] {
  const files = [join(ROOT, "src/routes/account.tsx")];
  const adminDir = join(ROOT, "src/routes/admin-console");
  for (const entry of readdirSync(adminDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".tsx")) {
      files.push(join(adminDir, entry.name));
    }
  }
  return files;
}

test("account and admin-console forms do not reuse contest-bookmark t.save keys", () => {
  const offenders: string[] = [];
  for (const file of sourceFiles()) {
    const text = readFileSync(file, "utf8");
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (/\bt\.(save|saved|saveLocked)\b/.test(line)) {
        offenders.push(`${file.replace(`${ROOT}/`, "")}:${index + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, [], offenders.join("\n"));
});

test("account forms use semantic save labels, not the bookmark label", () => {
  const account = readFileSync(join(ROOT, "src/routes/account.tsx"), "utf8");
  assert.match(account, /\bt\.saveEmail\b/);
  assert.match(account, /\bt\.savePassword\b/);
  assert.equal(dictionary.zh.save, "收藏");
  assert.equal(dictionary.en.save, "Save");
  assert.equal(dictionary.zh.saveEmail, "更新邮箱");
  assert.equal(dictionary.en.saveEmail, "Update email");
  assert.equal(dictionary.zh.savePassword, "保存新密码");
  assert.equal(dictionary.en.savePassword, "Update password");
  assert.notEqual(dictionary.zh.saveEmail, dictionary.zh.save);
  assert.notEqual(dictionary.zh.savePassword, dictionary.zh.save);
});
