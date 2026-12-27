import type { Dict } from "../i18n/dictionary.ts";
import type {
  CommentTag,
  ContactChannel,
  ReportReason,
  TeamApplicationStatus,
  TeamGoal,
  TeamMode,
  TeamPostStatus,
  TeamRole,
} from "./community.ts";

/** Display labels for community enums. All copy comes from the bilingual dictionary. */
export const TEAM_ROLE_KEYS: Record<TeamRole, keyof Dict> = {
  ai_ml: "teamRoleAiMl",
  algorithm: "teamRoleAlgorithm",
  backend: "teamRoleBackend",
  frontend: "teamRoleFrontend",
  security: "teamRoleSecurity",
  systems: "teamRoleSystems",
  design: "teamRoleDesign",
  hardware: "teamRoleHardware",
  other: "teamRoleOther",
};

export function teamRoleLabel(role: TeamRole, t: Dict): string {
  return String(t[TEAM_ROLE_KEYS[role]] ?? role);
}

export function teamGoalLabel(goal: TeamGoal, t: Dict): string {
  const key: keyof Dict =
    goal === "portfolio" ? "teamGoalPortfolio" : goal === "award" ? "teamGoalAward" : "teamGoalLearn";
  return String(t[key]);
}

export function teamModeLabel(mode: TeamMode, t: Dict): string {
  return mode === "study_buddy" ? t.teamModeStudy : t.teamModeTeam;
}

export function teamPostStatusLabel(status: TeamPostStatus, t: Dict): string {
  return status === "full" ? t.teamStatusFull : status === "closed" ? t.teamStatusClosed : t.teamStatusOpen;
}

export function contactChannelLabel(channel: ContactChannel, t: Dict): string {
  switch (channel) {
    case "wechat":
      return t.contactWechat;
    case "discord":
      return t.contactDiscord;
    case "telegram":
      return t.contactTelegram;
    case "email":
      return t.contactEmail;
    case "github":
      return t.contactGithub;
    default:
      return t.contactOther;
  }
}

export function applicationStatusLabel(status: TeamApplicationStatus, t: Dict): string {
  switch (status) {
    case "accepted":
      return t.teamApplyAccepted;
    case "declined":
      return t.teamApplyDeclined;
    case "withdrawn":
      return t.teamApplyWithdrawn;
    default:
      return t.teamApplyPending;
  }
}

export function commentTagLabel(tag: CommentTag | null, t: Dict): string {
  switch (tag) {
    case "question":
      return t.commentTagQuestion;
    case "rules":
      return t.commentTagRules;
    case "experience":
      return t.commentTagExperience;
    case "resource":
      return t.commentTagResource;
    default:
      return t.commentTagAll;
  }
}

export function reportReasonLabel(reason: ReportReason, t: Dict): string {
  switch (reason) {
    case "harassment":
      return t.reportReasonHarassment;
    case "scam":
      return t.reportReasonScam;
    case "off_topic":
      return t.reportReasonOffTopic;
    case "other":
      return t.reportReasonOther;
    default:
      return t.reportReasonSpam;
  }
}
