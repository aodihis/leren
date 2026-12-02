import { z } from "zod";

const MAX_LIST_ITEMS = 100;
const SENDER_ENTRY_PATTERN = /^(@[^@\s]+\.[^@\s]+|[^@\s]+@[^@\s]+\.[^@\s]+)$/;

/**
 * The conditions of the `email` channel. The sender allowlist holds full addresses and `@domain`
 * entries. `channelAccountId` is the account the playbook listens on, and the service enforces its
 * ownership and activity (decisions 0038 and 0044). A message to the user in To is always considered
 * (product decision 0011).
 */
export const emailConditionsSchema = z.object({
  channel: z.literal("email").describe("The channel that these conditions are for."),
  channelAccountId: z.uuid().nullable().optional(),
  replyMode: z
    .enum(["draft", "send"])
    .default("draft")
    .describe(
      "What happens to a reply: `draft` creates a draft in the user's mailbox, and `send` sends it at once without the user's approval.",
    ),
  senderMode: z
    .enum(["any", "allowlist"])
    .describe("Who may be answered: `any` sender, or only the senders in `senderAllowlist`."),
  senderAllowlist: z
    .array(
      z.string().trim().toLowerCase().regex(SENDER_ENTRY_PATTERN, "Enter an address or @domain"),
    )
    .max(MAX_LIST_ITEMS)
    .describe(
      "Full addresses or `@domain` entries. It is used only when `senderMode` is `allowlist`.",
    ),
  replyWhenCc: z.boolean().describe("Reply when the user was copied in Cc."),
  replyWhenBcc: z
    .boolean()
    .describe("Reply when the user's address is in neither To nor Cc, so the user was in Bcc."),
  requireSoleRecipient: z
    .boolean()
    .describe("Skip messages in To that are also sent to other people."),
  mentionOverrides: z
    .boolean()
    .describe(
      "Answer a message that names the user even when the user's role or the number of recipients would exclude it.",
    ),
  mentionDetection: z
    .enum(["alias", "alias_then_llm"])
    .describe(
      "How a mention is detected: by the aliases only, or by the aliases first and then by a model.",
    ),
  mentionAliases: z
    .array(z.string().trim().min(1).max(100))
    .max(MAX_LIST_ITEMS)
    .describe("The names that count as a mention of the user."),
  threadMode: z
    .enum(["new", "reply", "both"])
    .describe("Which messages are answered: only new conversations, only replies, or both."),
  skipBulkMail: z
    .boolean()
    .describe("Never reply to newsletters, list mail or messages sent by a machine."),
});
