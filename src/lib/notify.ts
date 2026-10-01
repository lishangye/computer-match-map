// Relative import, not `@/`: exercised by `node --test` via `notify.test.ts`.
import type { Lang } from "../data/types.ts";
import { digestText, type Reminder } from "./reminders.ts";
import type { FieldChange } from "./admin/contest-diff.ts";

/**
 * Email bodies for the notification paths (pure — the transport is elsewhere).
 *
 * Two rules run through all of it:
 *
 *  1. **Never send an empty message.** A "no deadlines this week" email is how a
 *     sender teaches its readers to filter it out, and once they have, the one
 *     week that matters is filtered too.
 *  2. **Never leak a credential.** A contest-change mail says which dates moved,
 *     not what the reader's note says, and a reset mail is the only thing that
 *     ever carries a token.
 */

export type MailDraft = { to: string; subject: string; text: string } | null;

function site(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

/**
 * The deadline digest, or `null` when there is nothing to say.
 *
 * `null` rather than an empty draft so the caller cannot accidentally send a
 * subject line with no body.
 */
export function buildReminderDigestMail(
  to: string,
  reminders: readonly Reminder[],
  lang: Lang,
  siteUrl: string,
): MailDraft {
  const text = digestText(reminders, lang, site(siteUrl));
  if (!text) return null;
  return {
    to,
    subject:
      lang === "zh"
        ? `赛图：未来 ${reminders.length} 个报名/开赛节点`
        : `Contest Atlas: ${reminders.length} upcoming sign-up${reminders.length === 1 ? "" : "s"} and starts`,
    text,
  };
}

/**
 * A contest record changed — tell the readers who saved it.
 *
 * Only field LABELS and, for dates, the old and new values. Summaries, rules and
 * every other free-text field are omitted: a change-notification is forwarded
 * and forwarded again, and "what changed" is answered by a label, not by
 * republishing the whole record into inboxes.
 */
export function buildContestChangeMail(input: {
  to: string;
  nameZh: string;
  nameEn: string;
  slug: string;
  changes: readonly FieldChange[];
  lang: Lang;
  siteUrl: string;
}): MailDraft {
  if (input.changes.length === 0) return null;
  const zh = input.lang === "zh";
  const name = zh ? input.nameZh : input.nameEn;
  const lines = [
    zh ? `你收藏的赛事「${name}」的赛程信息有更新：` : `A contest you saved, “${name}”, has changed:`,
    "",
  ];
  for (const change of input.changes) {
    if (change.field === "season") {
      lines.push(zh ? "· 赛段：" : "· Season:");
      lines.push(...describeSeasonChange(change, zh));
    } else {
      lines.push(
        zh
          ? `· ${change.label}：${stringify(change.before)} → ${stringify(change.after)}`
          : `· ${change.field}: ${stringify(change.before)} → ${stringify(change.after)}`,
      );
    }
  }
  lines.push("", `${site(input.siteUrl)}/contest/${input.slug}`);
  return {
    to: input.to,
    subject: zh ? `赛图更新：${name}` : `Contest Atlas update: ${name}`,
    text: lines.join("\n"),
  };
}

type SeasonRow = { phase: string; start: string; end: string };

function isSeasonRow(value: unknown): value is SeasonRow {
  return Boolean(value) && typeof value === "object" && "phase" in (value as SeasonRow);
}

function phaseLabel(phase: string, zh: boolean): string {
  const labels: Record<string, [string, string]> = {
    registration: ["报名", "sign-up"],
    prelim: ["初赛", "prelim"],
    regional: ["区域赛", "regional"],
    final: ["决赛", "final"],
    contest: ["比赛", "contest"],
    workshop: ["训练营", "workshop"],
  };
  const entry = labels[phase];
  if (!entry) return phase;
  return zh ? entry[0] : entry[1];
}

/**
 * Line-level season diff, so a moved date is readable in a mail client.
 *
 * Phases are matched by their `phase` key, not by the whole row. Matching whole
 * rows is what makes a moved date come out as an ADD plus a REMOVE — the new row
 * is unmatched and the old row is unmatched — and it also makes the "moved" line
 * useless, because the printed range would be the one field that did not change.
 */
function describeSeasonChange(change: FieldChange, zh: boolean): string[] {
  const before = Array.isArray(change.before) ? change.before.filter(isSeasonRow) : [];
  const after = Array.isArray(change.after) ? change.after.filter(isSeasonRow) : [];
  const range = (row: SeasonRow) => (row.start === row.end ? row.start : `${row.start} ~ ${row.end}`);

  const beforeByPhase = new Map(before.map((row) => [row.phase, row]));
  const afterByPhase = new Map(after.map((row) => [row.phase, row]));
  const out: string[] = [];

  for (const [key, row] of afterByPhase) {
    const old = beforeByPhase.get(key);
    if (!old) {
      out.push(
        zh
          ? `  新增 ${phaseLabel(key, true)}：${range(row)}`
          : `  added ${phaseLabel(key, false)}: ${range(row)}`,
      );
    } else if (old.start !== row.start || old.end !== row.end) {
      out.push(
        zh
          ? `  ${phaseLabel(key, true)}：${range(old)} → ${range(row)}`
          : `  ${phaseLabel(key, false)}: ${range(old)} → ${range(row)}`,
      );
    }
  }
  for (const [key, row] of beforeByPhase) {
    if (afterByPhase.has(key)) continue;
    out.push(
      zh ? `  移除 ${phaseLabel(key, true)}：${range(row)}` : `  removed ${phaseLabel(key, false)}: ${range(row)}`,
    );
  }
  // An identical phase list cannot reach here (the diff would be empty), but a
  // defensive line beats emitting a bullet with nothing under it.
  return out.length > 0 ? out : [zh ? "  （赛段有变动）" : "  (season changed)"];
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value.length > 120 ? `${value.slice(0, 117)}…` : value;
  if (typeof value === "boolean") return value ? "是 / yes" : "否 / no";
  if (typeof value === "number") return String(value);
  return JSON.stringify(value).slice(0, 160);
}
