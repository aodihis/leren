import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@leren/ui";
import { Link, createFileRoute } from "@tanstack/react-router";

import { api } from "../../modules/api/api-client";
import { Stat } from "../../modules/layout/components/stat";
import { OUTCOME_LABELS, STATUS_LABELS } from "../../modules/pipelines/labels";

export const Route = createFileRoute("/_admin/")({
  loader: async () => {
    const response = await api.api.admin.overview.$get();

    if (!response.ok) {
      throw new Error("Could not load the overview.");
    }

    return response.json();
  },
  component: OverviewPage,
});

/** Lists each key of `labels` with its count, so a status without emails still shows a zero. */
function countsOf<Key extends string>(
  labels: Record<Key, string>,
  counts: Partial<Record<Key, number>>,
) {
  return (Object.keys(labels) as Key[]).map((key) => ({
    key,
    label: labels[key],
    value: counts[key] ?? 0,
  }));
}

/**
 * Leren at a glance: users, mailboxes, playbooks and the reply pipeline. Every number is a count,
 * and email counts cover the three months of mail that Leren keeps (product decision 0009).
 */
function OverviewPage() {
  const { users, mailboxes, emails, playbooks } = Route.useLoaderData();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Overview</h1>
        <p className="text-body-sm text-ink-muted">
          Email counts cover the three months of mail that Leren keeps.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Users</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Total" value={users.total} />
              <Stat label="New in 7 days" value={users.newLast7Days} />
              <Stat label="New in 30 days" value={users.newLast30Days} />
              <Stat label="Banned" value={users.banned} />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Emails now</CardTitle>
            <CardDescription>
              An email is stuck when it has waited or been in progress for over an hour.{" "}
              <Link to="/pipelines" className="underline">
                See the pipelines
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Received" value={emails.byStatus.received ?? 0} />
              <Stat label="Waiting" value={emails.byStatus.queued ?? 0} />
              <Stat label="In progress" value={emails.byStatus.processing ?? 0} />
              <Stat label="Stuck" value={emails.stuck} />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Emails by status</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {countsOf(STATUS_LABELS, emails.byStatus).map(({ key, label, value }) => (
                <Stat key={key} label={label} value={value} />
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Replies</CardTitle>
            <CardDescription>
              What the reply pipeline decided, and failed deliveries.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {countsOf(OUTCOME_LABELS, emails.byOutcome).map(({ key, label, value }) => (
                <Stat key={key} label={label} value={value} />
              ))}
              <Stat label="Not delivered" value={emails.deliveryFailed} />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Playbooks</CardTitle>
            <CardDescription>Active playbooks are on and inside their period.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-3 gap-4">
              <Stat label="Total" value={playbooks.total} />
              <Stat label="On" value={playbooks.enabled} />
              <Stat label="Active" value={playbooks.active} />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Mailboxes</CardTitle>
          </CardHeader>
          <CardContent>
            {mailboxes.length === 0 ? (
              <p className="text-body-sm text-ink-muted">No mailbox is connected.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Provider</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead className="text-right">Mailboxes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mailboxes.map((row) => (
                    <TableRow key={`${row.provider}-${row.status}`}>
                      <TableCell className="capitalize">{row.provider}</TableCell>
                      <TableCell>{row.status === "active" ? "Active" : "Revoked"}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.total}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
