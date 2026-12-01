export {
  EMAIL_DELIVER_QUEUE,
  EMAIL_PROCESS_QUEUE,
  EMAIL_RECEIVED_QUEUE,
  MESSAGE_BODY_LIMIT,
  MESSAGE_SUBJECT_LIMIT,
  recordInboundEmail,
  truncate,
} from "./record";

export type { EmailReceivedMessage, InboundEmail, RecordResult } from "./record";

export {
  IN_PROGRESS_STATUSES,
  STUCK_AFTER_MILLISECONDS,
  canTransition,
  deleteUnhandledMessage,
  redactMessageText,
  transitionMessage,
} from "./status";

export type { MessageStatus } from "./status";

export { emailProcessMessageSchema, playbookVerdictSchema } from "./process";

export type { EmailProcessMessage } from "./process";

export { emailDeliverMessageSchema } from "./deliver";

export type { EmailDeliverMessage } from "./deliver";

export { renderEmailTemplate, sanitizeEmailTemplate } from "./email-template";

export { REPLY_PLACEHOLDER, countReplyPlaceholders } from "./email-template-rules";

export { formatDeliveryError, parseDeliveryError } from "./delivery-error";

export type { DeliveryError } from "./delivery-error";
