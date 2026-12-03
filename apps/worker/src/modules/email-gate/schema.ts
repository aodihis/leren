import { z } from "zod";

export const emailGatePayloadSchema = z.object({ messageId: z.uuid() });

export type EmailGatePayload = z.infer<typeof emailGatePayloadSchema>;

export const emailSettingsSchema = z.object({
  senderMode: z.enum(["any", "allowlist"]),
  senderAllowlist: z.array(z.string()),
  replyWhenCc: z.boolean(),
  replyWhenBcc: z.boolean(),
  requireSoleRecipient: z.boolean(),
  mentionOverrides: z.boolean(),
  mentionDetection: z.enum(["alias", "alias_then_llm"]),
  mentionAliases: z.array(z.string()),
  threadMode: z.enum(["new", "reply", "both"]),
  skipBulkMail: z.boolean(),
});
