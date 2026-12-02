import {
  DELIVERY_LABELS,
  DELIVERY_STATES,
  OUTCOME_FILTERS,
  OUTCOME_LABELS,
  STATUS_FILTERS,
  STATUS_LABELS,
} from "../../../modules/emails/labels";
import { formatTime } from "../../../modules/emails/format-time";
import type { EmailSummary } from "../../../modules/emails/types";

type DeliveryState = NonNullable<EmailSummary["deliveryState"]>;

/**
 * The filters of the list that the address holds. `sender` holds entries like those of a rule's
 * sender allowlist: a full address, or `@domain` for every address of a domain. `since` is
 * inclusive and `until` is exclusive.
 */
export interface EmailsSearch {
  status?: EmailSummary["status"];
  outcome?: NonNullable<EmailSummary["outcome"]>;
  deliveryState?: DeliveryState;
  failed?: true;
  since?: string;
  until?: string;
  sender?: string[];
  cursor?: string;
}

/** The filters without the page, which a change of filter starts again from the newest email. */
export type EmailsFilters = Omit<EmailsSearch, "cursor">;

/** The most sender entries that the API accepts in one request. */
export const MAX_SENDER_ENTRIES = 20;

/** The longest sender entry that the API accepts. */
export const MAX_SENDER_LENGTH = 320;

/** The shape of a sender entry that the API accepts: an address or `@domain`. */
export const SENDER_ENTRY = /^(@[^@\s]+|[^@\s]+@[^@\s]+)$/;

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * The filters that are one choice from a short list. The toolbar renders a select for each entry,
 * so a filter of this kind is added here and in `EmailsSearch`.
 */
export const SELECT_FILTERS = [
  {
    key: "status",
    label: "Status",
    options: STATUS_FILTERS.map((value) => ({ value, label: STATUS_LABELS[value].label })),
  },
  {
    key: "outcome",
    label: "Outcome",
    options: OUTCOME_FILTERS.map((value) => ({ value, label: OUTCOME_LABELS[value] })),
  },
  {
    key: "deliveryState",
    label: "Delivery",
    options: DELIVERY_STATES.map((value) => ({ value, label: DELIVERY_LABELS[value] })),
  },
] as const;

/**
 * Returns `value` when it is an ISO instant that the API accepts and `undefined` otherwise, so a
 * malformed address is dropped instead of making the list fail.
 */
function parseInstant(value: unknown): string | undefined {
  return typeof value === "string" && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value))
    ? value
    : undefined;
}

/** Keeps the sender entries that the API accepts, in lower case and without repeats. */
function parseSenders(value: unknown): string[] | undefined {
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

/**
 * Reads the filters and the page from an address and drops what the API would reject, so a
 * hand-edited address never makes the list fail. An end that is not after the start is dropped.
 */
export function parseEmailsSearch(search: Record<string, unknown>): EmailsSearch {
  const since = parseInstant(search.since);
  const until = parseInstant(search.until);

  return {
    status: STATUS_FILTERS.find((status) => status === search.status),
    outcome: OUTCOME_FILTERS.find((outcome) => outcome === search.outcome),
    deliveryState: DELIVERY_STATES.find((state) => state === search.deliveryState),
    failed: search.failed === true || search.failed === "true" ? true : undefined,
    since,
    until: until && (!since || Date.parse(since) < Date.parse(until)) ? until : undefined,
    sender: parseSenders(search.sender),
    cursor: typeof search.cursor === "string" && search.cursor ? search.cursor : undefined,
  };
}

/** Reports whether any filter narrows the list. */
export function hasActiveFilters(filters: EmailsFilters): boolean {
  return Object.values(filters).some((value) => value !== undefined);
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

/** An active filter as a label, with the filters that remain once the user removes it. */
interface ActiveFilter {
  label: string;
  remove: EmailsFilters;
}

/**
 * Lists the active filters other than the sender, which the sender field already shows as its own
 * choices. Each entry names the filter in words, such as `Status: Sent`.
 */
export function listActiveFilters(filters: EmailsFilters): ActiveFilter[] {
  const active: ActiveFilter[] = [];

  const add = (label: string, key: keyof EmailsFilters) =>
    active.push({ label, remove: { ...filters, [key]: undefined } });

  for (const filter of SELECT_FILTERS) {
    const option = filter.options.find((candidate) => candidate.value === filters[filter.key]);

    if (option) {
      add(`${filter.label}: ${option.label}`, filter.key);
    }
  }

  if (filters.since) {
    add(`Received from ${formatTime(filters.since)}`, "since");
  }

  if (filters.until) {
    add(`Received until ${formatTime(filters.until)}`, "until");
  }

  if (filters.failed) {
    add("Failed emails only", "failed");
  }

  return active;
}

/** Suggests how to widen a search that found nothing, for the filters that are set. */
export function suggestWiderSearch(filters: EmailsFilters): string {
  const hints: string[] = [];

  if (filters.sender) {
    hints.push(
      "Check the spelling of the sender, or use @domain to match every address of a domain.",
    );
  }

  if (filters.since || filters.until) {
    hints.push("Try a wider time range.");
  }

  return hints.length > 0 ? hints.join(" ") : "Try removing a filter.";
}
