import { formatTime } from "../../../modules/emails/format-time";
import { parseInstant, parseSenders } from "../../../modules/list-filters/list-filters";
import type { PlaybookStatus } from "../../../modules/playbooks/status";

/** What happens to a reply that a playbook writes. */
export type ReplyMode = "draft" | "send";

/**
 * The filters of the list that the address holds. `q` is a part of the topic, and `sender` holds
 * addresses or `@domain` entries. A playbook matches when its period overlaps the range, where
 * `since` is inclusive and `until` is exclusive.
 */
export interface PlaybooksFilters {
  q?: string;
  status?: PlaybookStatus;
  replyMode?: ReplyMode;
  since?: string;
  until?: string;
  sender?: string[];
}

const MAX_QUERY_LENGTH = 200;

/** How each status is named in the filter, in the order of a playbook's life. */
export const STATUS_OPTIONS: { value: PlaybookStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "scheduled", label: "Scheduled" },
  { value: "expired", label: "Expired" },
  { value: "disabled", label: "Disabled" },
];

/** How each reply mode is named in the filter. */
export const REPLY_OPTIONS: { value: ReplyMode; label: string }[] = [
  { value: "draft", label: "Saved as a draft" },
  { value: "send", label: "Sent without approval" },
];

/**
 * The filters that are one choice from a short list. The sheet renders a select for each entry, so a
 * filter of this kind is added here and in `PlaybooksFilters`.
 */
export const SELECT_FILTERS = [
  { key: "status", label: "Status", options: STATUS_OPTIONS },
  { key: "replyMode", label: "Replies", options: REPLY_OPTIONS },
] as const;

/**
 * Reads the filters from an address and drops what the API would reject, so a hand-edited address
 * never makes the list fail. An end that is not after the start is dropped.
 */
export function parsePlaybooksSearch(search: Record<string, unknown>): PlaybooksFilters {
  const since = parseInstant(search.since);
  const until = parseInstant(search.until);
  const q = typeof search.q === "string" ? search.q.trim().slice(0, MAX_QUERY_LENGTH) : "";

  return {
    q: q || undefined,
    status: STATUS_OPTIONS.find((option) => option.value === search.status)?.value,
    replyMode: REPLY_OPTIONS.find((option) => option.value === search.replyMode)?.value,
    since,
    until: until && (!since || Date.parse(since) < Date.parse(until)) ? until : undefined,
    sender: parseSenders(search.sender),
  };
}

/** Reports whether any filter narrows the list. */
export function hasActiveFilters(filters: PlaybooksFilters): boolean {
  return Object.values(filters).some((value) => value !== undefined);
}

/** An active filter as a label, with the filters that remain once the user removes it. */
interface ActiveFilter {
  label: string;
  remove: PlaybooksFilters;
}

/**
 * Lists the active filters other than the search and the sender, which their own fields already
 * show. Each entry names the filter in words, such as `Status: Active`.
 */
export function listActiveFilters(filters: PlaybooksFilters): ActiveFilter[] {
  const active: ActiveFilter[] = [];

  const add = (label: string, key: keyof PlaybooksFilters) =>
    active.push({ label, remove: { ...filters, [key]: undefined } });

  for (const filter of SELECT_FILTERS) {
    const option = filter.options.find((candidate) => candidate.value === filters[filter.key]);

    if (option) {
      add(`${filter.label}: ${option.label}`, filter.key);
    }
  }

  if (filters.since) {
    add(`Period from ${formatTime(filters.since)}`, "since");
  }

  if (filters.until) {
    add(`Period until ${formatTime(filters.until)}`, "until");
  }

  return active;
}

/** Suggests how to widen a search that found nothing, for the filters that are set. */
export function suggestWiderSearch(filters: PlaybooksFilters): string {
  const hints: string[] = [];

  if (filters.q) {
    hints.push("Check the spelling of the topic.");
  }

  if (filters.sender) {
    hints.push(
      "Check the spelling of the sender, or use @domain to match every address of a domain.",
    );
  }

  if (filters.since || filters.until) {
    hints.push("Try a wider period.");
  }

  return hints.length > 0 ? hints.join(" ") : "Try removing a filter.";
}
