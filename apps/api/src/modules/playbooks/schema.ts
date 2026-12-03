import { emailConditionsSchema, isTimezone } from "@leren/auto-reply";
import { z } from "zod";

import { MAX_SENDER_ENTRIES, SENDER_ENTRY, repeatable } from "../../sender-filter";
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

/** The statuses that a playbook shows: disabled, or the status of its period when it is enabled. */
export const PLAYBOOK_STATUSES = ["disabled", "active", "scheduled", "expired"] as const;

/**
 * The filters of the list route. `enabled` and `usable` keep the playbooks that are on or usable
 * now. A playbook matches when its period overlaps `since` (inclusive) and `until` (exclusive),
 * and when its allowlist has any repeated `sender` entry.
 */
export const playbookListQuerySchema = z
  .object({
    enabled: z.enum(["true", "false"]).optional(),
    usable: z.enum(["true"]).optional(),
    q: z.string().trim().max(200).optional(),
    status: z.enum(PLAYBOOK_STATUSES).optional(),
    replyMode: z.enum(["draft", "send"]).optional(),
    since: z.iso.datetime().pipe(z.coerce.date()).optional(),
    until: z.iso.datetime().pipe(z.coerce.date()).optional(),
    sender: repeatable(SENDER_ENTRY, MAX_SENDER_ENTRIES).optional(),
  })
  .refine(({ since, until }) => !since || !until || since < until, {
    message: "since must be before until",
    path: ["until"],
  });

/** The search of the sender suggestions. `q` is a part of an address or a domain. */
export const playbookSenderSuggestionsQuerySchema = z.object({
  q: z.string().trim().toLowerCase().max(100).default(""),
});

/** The body of an answer that lists the sender entries of the user's playbooks. */
export const playbookSenderSuggestionsResponseSchema = z.object({
  addresses: z.array(z.object({ value: z.string(), count: z.number() })),
  domains: z.array(z.object({ value: z.string(), count: z.number() })),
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
