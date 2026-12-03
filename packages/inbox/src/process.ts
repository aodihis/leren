import { z } from "zod";

export const playbookVerdictSchema = z.object({
  playbookId: z.uuid(),
  verdict: z.enum(["handle", "check_mention"]),
});

export const emailProcessMessageSchema = z.object({
  messageId: z.uuid(),
  playbooks: z.array(playbookVerdictSchema).min(1),
});

export type EmailProcessMessage = z.infer<typeof emailProcessMessageSchema>;
