import { emailConditionsSchema, isTimezone } from "@leren/auto-reply";
import { z } from "zod";

import type { PlaybookView } from "./service";

/**
 * The reply conditions of one channel. Only the channels in this union are accepted, so a request
 * for any other channel is rejected. A channel added later is a new member of this union, with its
 * own settings, and needs no change to the tables.
 */
export const replyConditionsSchema = z.discriminatedUnion("channel", [emailConditionsSchema], {
  error: "Only the email channel is supported",
});

export type ReplyConditionsInput = z.infer<typeof replyConditionsSchema>;

/**
 * The body of a request that creates or replaces a playbook. The bounds are ISO 8601 instants with
 * an offset, a null bound is open, and the end may not precede the start. `conditions` holds one
 * entry per channel. An empty `instruction` leaves only the user's default instruction (decision
 * 0051).
 */
export const playbookSchema = z
  .object({
    enabled: z.boolean(),
    topic: z.string().trim().min(1, "Enter a topic").max(200),
    information: z.string().trim().min(1, "Enter the information").max(5000),
    instruction: z.string().trim().max(2000),
    startsAt: z.iso.datetime({ offset: true }).nullable(),
    endsAt: z.iso.datetime({ offset: true }).nullable(),
    timezone: z.string().refine(isTimezone, "Choose a valid timezone"),
    conditions: z.array(replyConditionsSchema).min(1, "Choose at least one channel"),
    /** Null removes the email template, and a missing value keeps it (decision 0072). */
    emailTemplateId: z.uuid().nullable().optional(),
  })
  .refine(
    (playbook) =>
      new Set(playbook.conditions.map((entry) => entry.channel)).size ===
      playbook.conditions.length,
    { path: ["conditions"], message: "Give each channel only once" },
  )
  .refine(
    (playbook) =>
      !playbook.startsAt ||
      !playbook.endsAt ||
      new Date(playbook.startsAt) <= new Date(playbook.endsAt),
    { path: ["endsAt"], message: "The end must not be before the start" },
  );

export const playbookParamsSchema = z.object({ id: z.uuid() });

export const playbookEnabledSchema = z.object({ enabled: z.boolean() });

/**
 * The filters of the list route. `enabled` keeps only the enabled or only the disabled playbooks,
 * and `usable=true` keeps only the playbooks that the assistant may use now.
 */
export const playbookListQuerySchema = z.object({
  enabled: z.enum(["true", "false"]).optional(),
  usable: z.enum(["true"]).optional(),
});

export type PlaybookInput = z.infer<typeof playbookSchema>;

export type PlaybookListQuery = z.infer<typeof playbookListQuerySchema>;

/**
 * The body of an answer that carries one playbook. The playbook is typed from the service, so the
 * platform infers it through Hono RPC, and it is described in the OpenAPI document as an object.
 */
export const playbookResponseSchema = z.object({
  playbook: z.custom<PlaybookView>().meta({ type: "object", description: "The playbook." }),
});

/** The body of an answer that lists playbooks. */
export const playbookListResponseSchema = z.object({
  playbooks: z.array(z.custom<PlaybookView>().meta({ type: "object" })),
});
