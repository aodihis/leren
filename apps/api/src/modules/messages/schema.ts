import { MESSAGE_OUTCOMES, MESSAGE_STATUSES } from "@leren/mcp-definitions";
import { z } from "zod";

const MAX_PAGE_SIZE = 100;
const MAX_RECIPIENTS = 50;
const ADDRESS = z.string().trim().toLowerCase().min(3).max(320);
const MAX_SENDER_ENTRIES = 20;
const DELIVERY_STATES = ["pending", "started", "completed", "failed"] as const;

/**
 * One sender filter entry, written like an entry of a rule's sender allowlist: a full address, or
 * `@domain` for every address of a domain. It is lowercased, and a value of any other shape is
 * rejected.
 */
const SENDER_ENTRY = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .regex(/^(@[^@\s]+|[^@\s]+@[^@\s]+)$/, "Use an address or @domain");

/** A query parameter that may be repeated, as a list. A single value is a list of one. */
const repeatable = <Schema extends z.ZodType>(schema: Schema, max: number) =>
  z.preprocess(
    (value) => (value === undefined || Array.isArray(value) ? value : [value]),
    z.array(schema).max(max),
  );

export type Cursor = { receivedAt: Date; id: string };

/** Encodes the position after a message as an opaque string for the next page. */
export function encodeCursor({ receivedAt, id }: Cursor): string {
  return Buffer.from(`${receivedAt.toISOString()}|${id}`).toString("base64url");
}

/** Decodes a cursor. Returns `null` for a string that `encodeCursor` could not have produced. */
export function decodeCursor(value: string): Cursor | null {
  const [instant, id, ...rest] = Buffer.from(value, "base64url").toString().split("|");
  const receivedAt = new Date(instant ?? "");

  if (
    rest.length > 0 ||
    !id ||
    Number.isNaN(receivedAt.getTime()) ||
    !z.uuid().safeParse(id).success
  ) {
    return null;
  }

  return { receivedAt, id };
}

/**
 * The filters and the page of the list route. `since` is inclusive and `until` is exclusive.
 * `sender` may be repeated, and a message matches when its sender matches any entry. `cursor` is
 * the `nextCursor` of the previous page.
 */
export const messageListQuerySchema = z
  .object({
    status: z.enum(MESSAGE_STATUSES).optional(),
    outcome: z.enum(MESSAGE_OUTCOMES).optional(),
    failed: z.literal("true").optional(),
    since: z.iso.datetime().pipe(z.coerce.date()).optional(),
    until: z.iso.datetime().pipe(z.coerce.date()).optional(),
    sender: repeatable(SENDER_ENTRY, MAX_SENDER_ENTRIES).optional(),
    deliveryState: z.enum(DELIVERY_STATES).optional(),
    channel: z.string().min(1).max(50).optional(),
    channelAccountId: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
    cursor: z
      .string()
      .max(200)
      .transform((value, context) => {
        const cursor = decodeCursor(value);

        if (!cursor) {
          context.addIssue({ code: "custom", message: "Invalid cursor" });

          return z.NEVER;
        }

        return cursor;
      })
      .optional(),
  })
  .refine(({ since, until }) => !since || !until || since < until, {
    message: "since must be before until",
    path: ["until"],
  });

export type MessageListQuery = z.infer<typeof messageListQuerySchema>;

/** The search of the sender suggestions. `q` is a part of an address or a domain. */
export const senderSuggestionsQuerySchema = z.object({
  q: z.string().trim().toLowerCase().max(100).default(""),
});

export const messageParamsSchema = z.object({ id: z.uuid() });

/**
 * The body of a request that records an email as if a development provider had delivered it. The
 * recipients default to the connected account, and the provider's message id defaults to a new
 * random value, so each request records one new message unless the caller repeats an id.
 */
export const simulateEmailSchema = z.object({
  from: ADDRESS,
  to: z.array(ADDRESS).max(MAX_RECIPIENTS).optional(),
  cc: z.array(ADDRESS).max(MAX_RECIPIENTS).default([]),
  subject: z.string().max(1000).default(""),
  body: z.string().max(200_000),
  isReply: z.boolean().default(false),
  isBulk: z.boolean().default(false),
  providerMessageId: z.string().min(1).max(200).optional(),
  providerThreadId: z.string().min(1).max(200).nullable().optional(),
});

export type SimulateEmailInput = z.infer<typeof simulateEmailSchema>;
