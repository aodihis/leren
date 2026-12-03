import { z } from "zod";

/** The most sender entries that a list request accepts. */
export const MAX_SENDER_ENTRIES = 20;

/**
 * One sender filter entry, written like an entry of a sender allowlist: a full address, or
 * `@domain` for every address of a domain. It is lowercased, and a value of any other shape is
 * rejected.
 */
export const SENDER_ENTRY = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .regex(/^(@[^@\s]+|[^@\s]+@[^@\s]+)$/, "Use an address or @domain");

/** A query parameter that may be repeated, as a list. A single value is a list of one. */
export const repeatable = <Schema extends z.ZodType>(schema: Schema, max: number) =>
  z.preprocess(
    (value) => (value === undefined || Array.isArray(value) ? value : [value]),
    z.array(schema).max(max),
  );
