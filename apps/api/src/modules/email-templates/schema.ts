import { REPLY_PLACEHOLDER, countReplyPlaceholders, sanitizeEmailTemplate } from "@leren/inbox";
import { z } from "zod";

import type { EmailTemplateView } from "./service";

const MAX_BODY_LENGTH = 20_000;

/**
 * The body of a request that creates or replaces an email template. The body is sanitized before
 * it is checked, so the placeholder must survive sanitizing and appear exactly once (decision 0072).
 */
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

/** The body of an answer that carries one email template. */
export const emailTemplateResponseSchema = z.object({
  emailTemplate: z
    .custom<EmailTemplateView>()
    .meta({ type: "object", description: "The email template." }),
});

/** The body of an answer that lists email templates. */
export const emailTemplateListResponseSchema = z.object({
  emailTemplates: z.array(z.custom<EmailTemplateView>().meta({ type: "object" })),
});
