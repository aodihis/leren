import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@leren/ui";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";

import { api } from "../../../modules/api/api-client";
import { formatTime } from "../../../modules/emails/format-time";
import { EmailStatusBadge } from "../../../modules/emails/components/email-status-badge";
import { DELIVERY_LABELS, OUTCOME_LABELS } from "../../../modules/emails/labels";
import {
  SELECT_FILTERS,
  fromLocalInput,
  hasActiveFilters,
  parseEmailsSearch,
  toLocalInput,
} from "./-filters";
import { SenderFilter } from "./-sender-filter";

const PAGE_SIZE = "25";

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

/**
 * Lists what the assistant did with each email, newest first. The filters and the page are in the
 * address, so a filtered view survives a reload and can be shared. The list is read-only
 * (decision 0046).
 */
function EmailsPage() {
  const { messages, nextCursor } = Route.useLoaderData();
  const { cursor, ...filters } = Route.useSearch();
  const { failed, since, until, sender } = filters;
  const navigate = useNavigate({ from: Route.fullPath });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Processed emails</h1>
        <p className="text-body-sm text-ink-muted">
          What the assistant did with each email it received.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {SELECT_FILTERS.map((filter) => (
          <label key={filter.key} className="flex flex-col gap-1 text-sm">
            {filter.label}
            <NativeSelect
              value={filters[filter.key] ?? ""}
              onChange={(event) =>
                navigate({
                  search: {
                    ...filters,
                    [filter.key]: filter.options.find(
                      (option) => option.value === event.target.value,
                    )?.value,
                  },
                })
              }
            >
              <NativeSelectOption value="">All</NativeSelectOption>
              {filter.options.map((option) => (
                <NativeSelectOption key={option.value} value={option.value}>
                  {option.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        ))}
        <label className="flex flex-col gap-1 text-sm">
          Received from
          <Input
            type="datetime-local"
            step={1}
            max={toLocalInput(until)}
            value={toLocalInput(since)}
            onChange={(event) =>
              navigate({ search: { ...filters, since: fromLocalInput(event.target.value) } })
            }
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Received until
          <Input
            type="datetime-local"
            step={1}
            min={toLocalInput(since)}
            value={toLocalInput(until)}
            onChange={(event) =>
              navigate({ search: { ...filters, until: fromLocalInput(event.target.value) } })
            }
          />
        </label>
        <div className="flex flex-col gap-1 text-sm">
          Sender
          <SenderFilter
            value={sender ?? []}
            onChange={(next) =>
              navigate({ search: { ...filters, sender: next.length > 0 ? next : undefined } })
            }
          />
        </div>
        {hasActiveFilters(filters) && (
          <Button asChild variant="ghost">
            <Link to="/emails">Clear filters</Link>
          </Button>
        )}
      </div>
      {failed || since ? (
        <p className="flex flex-wrap items-center gap-3 text-body-sm text-ink-muted">
          <span>
            Showing {failed ? "failed emails" : "emails"}
            {since ? ` received since ${formatTime(since)}` : ""}.
          </span>
          <Link
            to="/emails"
            search={{ ...filters, failed: undefined, since: undefined }}
            className="underline"
          >
            Show all emails
          </Link>
        </p>
      ) : null}
      {messages.length === 0 ? (
        <p className="text-muted-foreground">
          {hasActiveFilters(filters)
            ? "No email matches these filters."
            : "No email has been processed yet."}
        </p>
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
