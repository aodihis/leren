import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@leren/ui";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import type { FormEvent } from "react";

import { api } from "../../../modules/api/api-client";
import { UserStatusBadge } from "../../../modules/users/components/user-status-badge";
import { formatTime } from "../../../modules/users/format-time";

const PAGE_SIZE = 25;

interface UsersSearch {
  search?: string;
  page?: number;
}

export const Route = createFileRoute("/_admin/users/")({
  validateSearch: (search: Record<string, unknown>): UsersSearch => {
    const page = Number(search.page);

    return {
      search: typeof search.search === "string" && search.search ? search.search : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
    };
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const response = await api.api.admin.users.$get({
      query: {
        search: deps.search,
        page: String(deps.page ?? 1),
        pageSize: String(PAGE_SIZE),
      },
    });

    if (!response.ok) {
      throw new Error("Could not load the users.");
    }

    return response.json();
  },
  component: UsersPage,
});

/**
 * Every user, newest first, with how much they use Leren. The search and the page are in the
 * address, so a view survives a reload. Admins see counts only (product decision 0012).
 */
function UsersPage() {
  const { users, total } = Route.useLoaderData();
  const { search, page = 1 } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const value = new FormData(event.currentTarget).get("search");

    void navigate({ search: { search: typeof value === "string" ? value.trim() : undefined } });
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Users</h1>
        <p className="text-body-sm text-ink-muted">
          Everyone who signed in to Leren. Email counts cover the three months of mail that Leren
          keeps.
        </p>
      </div>
      <form role="search" onSubmit={handleSearch} className="flex max-w-md gap-2">
        <Input
          key={search}
          name="search"
          type="search"
          aria-label="Search by email or name"
          placeholder="Search by email or name"
          defaultValue={search}
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {users.length === 0 && page > 1 && (
        <p className="text-ink-muted">
          This page has no users.{" "}
          <Link to="/users" search={{ search }} className="underline">
            Go to the first page
          </Link>
        </p>
      )}
      {users.length === 0 && page === 1 && (
        <p className="text-ink-muted">
          {search ? "No user matches this search." : "No user has signed in yet."}
        </p>
      )}
      {users.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Last sign-in</TableHead>
              <TableHead className="text-right">Mailboxes</TableHead>
              <TableHead className="text-right">Playbooks</TableHead>
              <TableHead className="text-right">Emails</TableHead>
              <TableHead className="text-right">Failed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell className="max-w-72">
                  <Link
                    to="/users/$userId"
                    params={{ userId: user.id }}
                    className="block truncate font-medium hover:underline"
                  >
                    {user.email}
                  </Link>
                  {user.name && <div className="truncate text-ink-muted">{user.name}</div>}
                </TableCell>
                <TableCell>
                  <UserStatusBadge banned={user.banned} />
                </TableCell>
                <TableCell className="text-ink-muted">{formatTime(user.createdAt)}</TableCell>
                <TableCell className="text-ink-muted">{formatTime(user.lastSignInAt)}</TableCell>
                <TableCell className="text-right tabular-nums">{user.mailboxes}</TableCell>
                <TableCell className="text-right tabular-nums">{user.playbooks}</TableCell>
                <TableCell className="text-right tabular-nums">{user.emails}</TableCell>
                <TableCell className="text-right tabular-nums">{user.failedEmails}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && (
            <Link to="/users" search={{ search, page: page - 1 }} className="underline">
              Previous page
            </Link>
          )}
          <span className="text-ink-muted">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link to="/users" search={{ search, page: page + 1 }} className="underline">
              Next page
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
