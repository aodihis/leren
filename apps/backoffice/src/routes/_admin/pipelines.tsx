import {
  Badge,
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
import { STATUS_LABELS } from "../../modules/pipelines/labels";
import { formatTime } from "../../modules/users/format-time";

/** What each failure reason means. A reason the backoffice does not know is shown as its code. */
const FAILURE_LABELS: Record<string, string> = {
  account_unavailable: "The mailbox could not be read",
  pipeline_error: "The reply pipeline stopped with an error",
  delivery_unavailable: "The mailbox cannot send or save drafts",
  delivery_refused: "Delivery was refused, to a mailing list or to the user's own address",
  delivery_unknown: "The provider did not confirm the delivery",
  delivery_error: "The provider returned an error",
  user_banned: "The user was banned when the email was handled",
};

export const Route = createFileRoute("/_admin/pipelines")({
  loader: async () => {
    const response = await api.api.admin.pipelines.$get();

    if (!response.ok) {
      throw new Error("Could not load the pipelines.");
    }

    return response.json();
  },
  component: PipelinesPage,
});

/**
 * The emails that are waiting or in progress across all users, and the failed emails grouped by
 * reason. Emails are named by their id only, so an admin never sees their content (0013).
 */
function PipelinesPage() {
  const { inProgress, inProgressTotal, failures } = Route.useLoaderData();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Pipelines</h1>
        <p className="text-body-sm text-ink-muted">
          Emails are named by their id. Their content stays private to the user.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-title-sm">Waiting and in progress</CardTitle>
          <CardDescription>
            {inProgressTotal > inProgress.length
              ? `The ${inProgress.length} oldest of ${inProgressTotal} emails. `
              : ""}
            An email is stuck when it has waited or been in progress for over an hour.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {inProgress.length === 0 ? (
            <p className="text-body-sm text-ink-muted">No email is waiting or in progress.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Since</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inProgress.map((email) => (
                  <TableRow key={email.id}>
                    <TableCell className="font-mono text-body-sm">{email.id}</TableCell>
                    <TableCell className="max-w-64">
                      <Link
                        to="/users/$userId"
                        params={{ userId: email.userId }}
                        className="block truncate hover:underline"
                      >
                        {email.userEmail}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {STATUS_LABELS[email.status]}
                        {email.stuck && (
                          <Badge variant="secondary" className="bg-danger-soft text-danger">
                            Stuck
                          </Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-ink-muted">{formatTime(email.since)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-title-sm">Failures by reason</CardTitle>
        </CardHeader>
        <CardContent>
          {failures.length === 0 ? (
            <p className="text-body-sm text-ink-muted">No email has failed.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reason</TableHead>
                  <TableHead className="text-right">Emails</TableHead>
                  <TableHead>Last failure</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failures.map((failure) => (
                  <TableRow key={failure.reason ?? "none"}>
                    <TableCell>
                      <div>{failureLabel(failure.reason)}</div>
                      {failure.reason && (
                        <div className="font-mono text-body-sm text-ink-muted">
                          {failure.reason}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{failure.total}</TableCell>
                    <TableCell className="text-ink-muted">{formatTime(failure.lastAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function failureLabel(reason: string | null): string {
  if (!reason) {
    return "No reason was recorded";
  }

  return FAILURE_LABELS[reason] ?? reason;
}
