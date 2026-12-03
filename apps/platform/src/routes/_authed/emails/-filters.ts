import {
  DELIVERY_LABELS,
  DELIVERY_STATES,
  OUTCOME_FILTERS,
  OUTCOME_LABELS,
  STATUS_FILTERS,
  STATUS_LABELS,
} from "../../../modules/emails/labels";
import { parseInstant, parseSenders } from "../../../modules/list-filters/list-filters";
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
