import type { InferResponseType } from "hono/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leren/ui";
import { Link, createFileRoute } from "@tanstack/react-router";

import { api } from "../../modules/api/api-client";
import { Pager } from "../../modules/layout/components/pager";
import { parsePage } from "../../modules/layout/parse-page";
import { formatTime } from "../../modules/users/format-time";

const PAGE_SIZE = 50;

type Entry = InferResponseType<(typeof api.api.admin)["audit-log"]["$get"], 200>["entries"][number];

/** What each recorded action did. */
const ACTION_LABELS = {
  "admin.created_by_cli": "Created as admin from the command line",
  "admin.granted_by_cli": "Made admin from the command line",
  "user.banned": "Banned",
  "user.unbanned": "Unbanned",
  "user.signed_out": "Signed out everywhere",
  "user.deleted": "Deleted",
} satisfies Record<Entry["action"], string>;

/** How the actor of an entry is named when it is not an admin who still exists. */
const ACTOR_LABELS = {
  command_line: "Command line",
  deleted_admin: "A deleted admin",
} satisfies Record<Exclude<Entry["actor"], "admin">, string>;

interface AuditLogSearch {
  page?: number;
}

export const Route = createFileRoute("/_admin/audit-log")({
  validateSearch: (search: Record<string, unknown>): AuditLogSearch => ({
    page: parsePage(search.page),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const response = await api.api.admin["audit-log"].$get({
      query: { page: String(deps.page ?? 1), pageSize: String(PAGE_SIZE) },
    });

    if (!response.ok) {
      throw new Error("Could not load the audit log.");
    }

    return response.json();
  },
  component: AuditLogPage,
});

/** Every action that an admin took, and every admin that the command line created, newest first. */
function AuditLogPage() {
  const { entries, total } = Route.useLoaderData();
  const { page = 1 } = Route.useSearch();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <p className="text-body-sm text-ink-muted">
          Every action an admin took. A deleted user is still named by their email address.
        </p>
      </div>
      {entries.length === 0 ? (
        <p className="text-ink-muted">
          {page > 1 ? "This page has no entries." : "No admin has taken an action yet."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Admin</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="whitespace-nowrap text-ink-muted">
                  {formatTime(entry.createdAt)}
                </TableCell>
                <TableCell className="max-w-56 truncate">
                  {entry.actor === "admin" ? entry.adminEmail : ACTOR_LABELS[entry.actor]}
                </TableCell>
                <TableCell>{ACTION_LABELS[entry.action]}</TableCell>
                <TableCell className="max-w-56">
                  {entry.targetUserId ? (
                    <Link
                      to="/users/$userId"
                      params={{ userId: entry.targetUserId }}
                      className="block truncate hover:underline"
                    >
                      {entry.targetEmail}
                    </Link>
                  ) : (
                    <span className="block truncate text-ink-muted">{entry.targetEmail}</span>
                  )}
                </TableCell>
                <TableCell className="max-w-72 text-ink-muted">{entry.reason ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={page} pages={Math.ceil(total / PAGE_SIZE)} />
    </div>
  );
}
