import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@leren/ui";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { XIcon } from "lucide-react";

import { api } from "../../../modules/api/api-client";
import { formatTime } from "../../../modules/emails/format-time";
import { EmailStatusBadge } from "../../../modules/emails/components/email-status-badge";
import { DELIVERY_LABELS, OUTCOME_LABELS } from "../../../modules/emails/labels";
import {
  hasActiveFilters,
  listActiveFilters,
  parseEmailsSearch,
  suggestWiderSearch,
} from "./-filters";
import type { EmailsFilters } from "./-filters";
import { FiltersSheet } from "./-filters-sheet";
import { SenderFilter } from "../../../modules/list-filters/components/sender-filter";
import type { LoadSenderSuggestions } from "../../../modules/list-filters/components/sender-filter";

const PAGE_SIZE = "25";

/** Loads the senders of the user's mail that contain `search`. */
const loadSenderSuggestions: LoadSenderSuggestions = async (search) => {
  const response = await api.api.messages.senders.$get({ query: { q: search } });

  return response.ok ? response.json() : null;
};

export const Route = createFileRoute("/_authed/emails/")({
  validateSearch: parseEmailsSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const response = await api.api.messages.$get({
      query: {
        limit: PAGE_SIZE,
        status: deps.status,
        outcome: deps.outcome,
        deliveryState: deps.deliveryState,
        failed: deps.failed ? "true" : undefined,
        since: deps.since,
        until: deps.until,
        sender: deps.sender,
        cursor: deps.cursor,
      },
    });

    if (!response.ok) {
      throw new Error("Could not load your processed emails.");
    }

    return response.json();
  },
  component: EmailsPage,
});

interface NoEmailsProps {
  filters: EmailsFilters;
}

/**
 * Explains why the list is empty. Without a filter, no email has been processed yet. With filters,
 * it gives a hint that fits them and offers to clear them. The chips above the list name the filters.
 */
function NoEmails({ filters }: NoEmailsProps) {
  if (!hasActiveFilters(filters)) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No email has been processed yet.</EmptyTitle>
          <EmptyDescription>Emails appear here after the assistant receives them.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <Empty role="status" className="border">
      <EmptyHeader>
        <EmptyTitle>No email matches these filters.</EmptyTitle>
        <EmptyDescription>{suggestWiderSearch(filters)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild variant="outline">
          <Link to="/emails">Show all emails</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/**
 * Lists what the assistant did with each email, newest first. The filters and the page are in the
 * address, so a filtered view survives a reload and can be shared. The list is read-only
 * (decision 0046).
 */
function EmailsPage() {
  const { messages, nextCursor } = Route.useLoaderData();
  const { cursor, ...filters } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const activeFilters = listActiveFilters(filters);
  const setFilters = (next: EmailsFilters) => navigate({ search: next });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Processed emails</h1>
        <p className="text-body-sm text-ink-muted">
          What the assistant did with each email it received.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-64 flex-1 flex-col gap-1 text-sm sm:max-w-md">
          Sender
          <SenderFilter
            value={filters.sender ?? []}
            loadSuggestions={loadSenderSuggestions}
            onChange={(next) =>
              setFilters({ ...filters, sender: next.length > 0 ? next : undefined })
            }
          />
        </div>
        <FiltersSheet filters={filters} activeCount={activeFilters.length} onChange={setFilters} />
        {hasActiveFilters(filters) && (
          <Button asChild variant="ghost">
            <Link to="/emails">Clear all filters</Link>
          </Button>
        )}
      </div>
      {activeFilters.length > 0 && (
        <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
          {activeFilters.map((filter) => (
            <li key={filter.label}>
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Remove filter ${filter.label}`}
                onClick={() => setFilters(filter.remove)}
              >
                {filter.label}
                <XIcon aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {messages.length === 0 ? (
        <NoEmails filters={filters} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>From</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>Received</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead>Delivery</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {messages.map((email) => (
              <TableRow key={email.id}>
                <TableCell>{email.from}</TableCell>
                <TableCell className="max-w-64 truncate font-medium">
                  <Link to="/emails/$messageId" params={{ messageId: email.id }}>
                    {email.subject || "(no subject)"}
                  </Link>
                </TableCell>
                <TableCell className="text-ink-muted">{formatTime(email.receivedAt)}</TableCell>
                <TableCell>
                  <EmailStatusBadge status={email.status} />
                </TableCell>
                <TableCell>{email.outcome ? OUTCOME_LABELS[email.outcome] : "—"}</TableCell>
                <TableCell>
                  {email.deliveryState ? DELIVERY_LABELS[email.deliveryState] : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <nav aria-label="Pages" className="flex gap-4 text-sm">
        {cursor && (
          <Link to="/emails" search={{ ...filters }}>
            Newest emails
          </Link>
        )}
        {nextCursor && (
          <Link to="/emails" search={{ ...filters, cursor: nextCursor }}>
            Older emails
          </Link>
        )}
      </nav>
    </div>
  );
}
