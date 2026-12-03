/** The most sender entries that the API accepts in one request. */
export const MAX_SENDER_ENTRIES = 20;

/** The longest sender entry that the API accepts. */
export const MAX_SENDER_LENGTH = 320;

/** The shape of a sender entry that the API accepts: an address or `@domain`. */
export const SENDER_ENTRY = /^(@[^@\s]+|[^@\s]+@[^@\s]+)$/;

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * Returns `value` when it is an ISO instant that the API accepts and `undefined` otherwise, so a
 * malformed address is dropped instead of making the list fail.
 */
export function parseInstant(value: unknown): string | undefined {
  return typeof value === "string" && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value))
    ? value
    : undefined;
}

/** Keeps the sender entries that the API accepts, in lower case and without repeats. */
export function parseSenders(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const entries = value.flatMap((entry: unknown) => {
    const normalized = typeof entry === "string" ? entry.trim().toLowerCase() : "";

    return normalized.length <= MAX_SENDER_LENGTH && SENDER_ENTRY.test(normalized)
      ? [normalized]
      : [];
  });

  const unique = [...new Set(entries)].slice(0, MAX_SENDER_ENTRIES);

  return unique.length > 0 ? unique : undefined;
}

/** Formats an instant for a `datetime-local` input, in the time zone of the browser. */
export function toLocalInput(value: string | undefined): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

/** Reads the value of a `datetime-local` input as an instant, or `undefined` when it is empty. */
export function fromLocalInput(value: string): string | undefined {
  const date = new Date(value);

  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}
