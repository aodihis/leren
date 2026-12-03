import { REPLY_PLACEHOLDER, countReplyPlaceholders, sanitizeEmailTemplate } from "@leren/inbox";
import { z } from "zod";

import type { EmailTemplateView } from "./service";

const MAX_BODY_LENGTH = 20_000;

export const emailTemplateSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(100),
  body: z
    .string()
    .max(MAX_BODY_LENGTH)
    .transform(sanitizeEmailTemplate)
    .refine((body) => countReplyPlaceholders(body) === 1, {
      message: `The email template must contain ${REPLY_PLACEHOLDER} exactly once`,
    }),
});

export const emailTemplateParamsSchema = z.object({ id: z.uuid() });

export type EmailTemplateInput = z.infer<typeof emailTemplateSchema>;

export const emailTemplateResponseSchema = z.object({
  emailTemplate: z
    .custom<EmailTemplateView>()
    .meta({ type: "object", description: "The email template." }),
});

export const emailTemplateListResponseSchema = z.object({
  emailTemplates: z.array(z.custom<EmailTemplateView>().meta({ type: "object" })),
});
