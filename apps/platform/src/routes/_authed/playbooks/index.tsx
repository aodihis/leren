import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@leren/ui";
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { api } from "../../../modules/api/api-client";
import { DeleteDialog } from "../../../modules/layout/components/delete-dialog";
import { PlaybookStatusBadge } from "../../../modules/playbooks/components/playbook-status-badge";
import { getPlaybookStatus, hasNoMailbox } from "../../../modules/playbooks/status";
import { loadChannelAccounts } from "../../../modules/channels/load-channel-accounts";
import { SenderFilter } from "../../../modules/list-filters/components/sender-filter";
import type { LoadSenderSuggestions } from "../../../modules/list-filters/components/sender-filter";
import type { Playbook } from "../../../modules/playbooks/types";
import {
  hasActiveFilters,
  listActiveFilters,
  parsePlaybooksSearch,
  suggestWiderSearch,
} from "./-filters";
import type { PlaybooksFilters } from "./-filters";
import { FiltersSheet } from "./-filters-sheet";

const SEARCH_DELAY_MS = 300;

/** Loads the sender entries of the user's playbooks that contain `search`. */
const loadSenderSuggestions: LoadSenderSuggestions = async (search) => {
  const response = await api.api.playbooks.senders.$get({ query: { q: search } });

  return response.ok ? response.json() : null;
};

export const Route = createFileRoute("/_authed/playbooks/")({
  validateSearch: parsePlaybooksSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [response, activeAccountIds] = await Promise.all([
      api.api.playbooks.$get({ query: deps }),
      loadActiveAccountIds(),
    ]);

    if (!response.ok) {
      throw new Error("Could not load your playbooks.");
    }

    const { playbooks } = await response.json();

    return { playbooks, activeAccountIds };
  },
  component: PlaybooksPage,
});

/**
 * Loads the ids of the user's active accounts, or `null` when they cannot be loaded, so that the
 * list still opens and then flags only a playbook that names no account.
 */
async function loadActiveAccountIds(): Promise<ReadonlySet<string> | null> {
  try {
    const { accounts } = await loadChannelAccounts();

    return new Set(accounts.filter((account) => account.status === "active").map((a) => a.id));
  } catch {
    return null;
  }
}

/**
 * Describes the period of a playbook in its own timezone, or says that it has no bounds.
 */
function describePeriod(playbook: Playbook): string {
  if (!playbook.startsAt && !playbook.endsAt) {
    return "Always";
  }

  const format = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(undefined, {
          timeZone: playbook.timezone,
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "open";

  return `${format(playbook.startsAt)} to ${format(playbook.endsAt)} (${playbook.timezone})`;
}

/** Whether the period of a playbook has an end that has passed, which is when it has a report. */
function hasEnded(playbook: Playbook): boolean {
  return playbook.endsAt !== null && new Date(playbook.endsAt) <= new Date();
}

interface NoPlaybooksProps {
  filters: PlaybooksFilters;
}

/**
 * Explains why the list is empty. Without a filter, the user has no playbook yet. With filters, it
 * gives a hint that fits them and offers to clear them.
 */
function NoPlaybooks({ filters }: NoPlaybooksProps) {
  if (!hasActiveFilters(filters)) {
    return (
      <p className="text-muted-foreground">
        You have no playbooks yet. Add what the assistant may say and when it replies.
      </p>
    );
  }

  return (
    <Empty role="status" className="border">
      <EmptyHeader>
        <EmptyTitle>No playbook matches these filters.</EmptyTitle>
        <EmptyDescription>{suggestWiderSearch(filters)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild variant="outline">
          <Link to="/playbooks">Show all playbooks</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

interface TopicSearchProps {
  value: string;
  onSearch: (value: string) => void;
}

/**
 * A search field for the topic. The list follows the text a moment after the user stops typing. A
 * change of the value from outside, such as clearing the filters, replaces the text.
 */
function TopicSearch({ value, onSearch }: TopicSearchProps) {
  const [text, setText] = useState(value);
  const applied = useRef(value);
  const latest = useRef(onSearch);

  useEffect(() => {
    latest.current = onSearch;
  });

  useEffect(() => {
    if (value !== applied.current) {
      applied.current = value;
      setText(value);
    }
  }, [value]);

  useEffect(() => {
    const search = text.trim();

    if (search === applied.current) {
      return;
    }

    const timer = setTimeout(() => {
      applied.current = search;
      latest.current(search);
    }, SEARCH_DELAY_MS);

    return () => clearTimeout(timer);
  }, [text]);

  return (
    <Input
      type="search"
      aria-label="Search topics"
      placeholder="Search topics"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
}

function PlaybooksPage() {
  const { playbooks, activeAccountIds } = Route.useLoaderData();
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const activeFilters = listActiveFilters(filters);
  const setFilters = (next: PlaybooksFilters) => navigate({ search: next });
  const [failure, setFailure] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Playbook | null>(null);

  async function handleToggle(playbook: Playbook) {
    const enabled = !playbook.enabled;

    const response = await api.api.playbooks[":id"].$patch({
      param: { id: playbook.id },
      json: { enabled },
    });

    const failed = `Could not ${enabled ? "enable" : "disable"} the playbook`;

    if (response.status === 400) {
      const body = await response.json().catch(() => null);
      const reason = body?.fieldErrors?.channelAccountId?.[0];

      setFailure(reason ?? failed);

      return;
    }

    setFailure(response.ok ? null : failed);

    if (response.ok) {
      toast.success(`Playbook ${enabled ? "enabled" : "disabled"}`);
      await router.invalidate();
    }
  }

  async function handleDeleted() {
    setDeleting(null);
    setFailure(null);
    toast.success("Playbook deleted");
    await router.invalidate();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Playbooks</h1>
        <Button asChild>
          <Link to="/playbooks/new">New playbook</Link>
        </Button>
      </div>
      {failure && (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-1 text-sm sm:max-w-xs">
          Topic
          <TopicSearch
            value={filters.q ?? ""}
            onSearch={(q) =>
              navigate({ search: (previous) => ({ ...previous, q: q || undefined }) })
            }
          />
        </div>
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
            <Link to="/playbooks">Clear all filters</Link>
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
      {playbooks.length === 0 ? (
        <NoPlaybooks filters={filters} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Topic</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Period</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {playbooks.map((playbook) => (
              <TableRow key={playbook.id}>
                <TableCell className="min-w-48 font-medium whitespace-normal">
                  <Link
                    to="/playbooks/$playbookId"
                    params={{ playbookId: playbook.id }}
                    title={playbook.topic}
                    className="line-clamp-2 rounded-sm break-words underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {playbook.topic}
                  </Link>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <PlaybookStatusBadge status={getPlaybookStatus(playbook)} />
                    {hasNoMailbox(playbook, activeAccountIds) ? (
                      <Badge
                        variant="secondary"
                        className="bg-warning-soft text-warning"
                        title="This playbook answers no email until you choose an email account on its Rules tab."
                      >
                        No mailbox
                      </Badge>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell className="min-w-40 whitespace-normal text-muted-foreground">
                  {describePeriod(playbook)}
                </TableCell>
                <TableCell className="space-x-2 text-right">
                  {hasEnded(playbook) ? (
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to="/playbooks/$playbookId/report"
                        params={{ playbookId: playbook.id }}
                        aria-label={`Report for ${playbook.topic}`}
                      >
                        Report
                      </Link>
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    className={
                      playbook.enabled
                        ? "border-warning/40 bg-warning-soft text-warning hover:bg-warning-soft/70 hover:text-warning dark:border-warning/40 dark:bg-warning-soft dark:hover:bg-warning-soft/70"
                        : undefined
                    }
                    aria-label={`${playbook.enabled ? "Disable" : "Enable"} ${playbook.topic}`}
                    onClick={() => handleToggle(playbook)}
                  >
                    {playbook.enabled ? "Disable" : "Enable"}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    aria-label={`Delete ${playbook.topic}`}
                    onClick={() => setDeleting(playbook)}
                  >
                    Delete
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {deleting && (
        <DeleteDialog
          title={`Delete ${deleting.topic}?`}
          description="The assistant stops using this playbook. This cannot be undone."
          confirmLabel="Delete playbook"
          failureMessage="Could not delete the playbook"
          onDelete={() => api.api.playbooks[":id"].$delete({ param: { id: deleting.id } })}
          onClose={() => setDeleting(null)}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
}
