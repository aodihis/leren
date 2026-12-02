export { getAutoReplyStatus } from "./status";

export { isTimezone } from "./timezone";

export type { AutoReplyStatus, AutoReplyWindow } from "./status";

export { evaluateEmailConditions, isSenderAllowed } from "./conditions";

export type {
  EmailConditions,
  EmailFacts,
  EmailRecipient,
  EmailVerdict,
  HandleReason,
  MentionDetection,
  RecipientRole,
  SenderMode,
  SkipReason,
  ThreadMode,
} from "./conditions";

export { detectMention } from "./mention";

export { emailConditionsSchema } from "./conditions-schema";
