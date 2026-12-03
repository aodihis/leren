import { z } from "zod";

export const MAX_SENDER_ENTRIES = 20;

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
