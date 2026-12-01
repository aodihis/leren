import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@leren/ui";
import { Link, createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { api } from "../../../modules/api/api-client";
import { Stat } from "../../../modules/layout/components/stat";
import { OUTCOME_LABELS } from "../../../modules/pipelines/labels";
import { UserStatusBadge } from "../../../modules/users/components/user-status-badge";
import { formatTime } from "../../../modules/users/format-time";

type User = InferResponseType<(typeof api.api.admin.users)[":id"]["$get"], 200>;

const userApi = api.api.admin.users[":id"];

export const Route = createFileRoute("/_admin/users/$userId")({
  loader: async ({ params }) => {
    const response = await userApi.$get({ param: { id: params.userId } });

    if (response.status === 404) {
      throw notFound();
    }

    if (!response.ok) {
      throw new Error("Could not load this user.");
    }

    return response.json();
  },
  notFoundComponent: () => (
    <div className="space-y-3">
      <BackLink />
      <p className="text-ink-muted">This user does not exist. They may have been deleted.</p>
    </div>
  ),
  component: UserPage,
});

function BackLink() {
  return (
    <Link
      to="/users"
      className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink"
    >
      <ArrowLeftIcon className="size-4" strokeWidth={1.75} aria-hidden="true" />
      All users
    </Link>
  );
}

type PlaybookStats = User["playbooks"][number];

/** The status of a playbook's period, which decides whether the pipeline may use it. */
const PERIOD_LABELS = {
  scheduled: "Scheduled",
  active: "Active",
  expired: "Expired",
} as const satisfies Record<PlaybookStats["periodStatus"], string>;

/**
 * A playbook's period as its first and last day in the playbook's time zone, which is the zone its
 * user set the period in, or "Always" when it has neither bound.
 */
function formatPeriod({ startsAt, endsAt, timezone }: PlaybookStats): string {
  if (!startsAt && !endsAt) {
    return "Always";
  }

  const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: timezone });
  const format = (value: string | null) => (value ? day.format(new Date(value)) : "Open");

  return `${format(startsAt)} – ${format(endsAt)}`;
}

/** The outcomes of the emails that used a playbook, such as "2 answered, 1 escalated". */
function formatOutcomes(byOutcome: PlaybookStats["byOutcome"]): string {
  const parts = (Object.keys(OUTCOME_LABELS) as (keyof typeof OUTCOME_LABELS)[])
    .filter((outcome) => byOutcome[outcome])
    .map((outcome) => `${byOutcome[outcome]} ${OUTCOME_LABELS[outcome].toLowerCase()}`);

  return parts.length > 0 ? parts.join(", ") : "—";
}

/**
 * Sends a request and returns `null` when it does not reach the server, so a dialog shows an error
 * instead of staying busy.
 */
async function trySend<Result>(request: () => Promise<Result>): Promise<Result | null> {
  try {
    return await request();
  } catch {
    return null;
  }
}

type OpenDialog = "none" | "ban" | "unban" | "sign-out" | "delete";

/**
 * One user: their profile, usage and mailboxes, and the actions an admin can take. An admin cannot
 * act on their own account, so their own page has no actions (product decision 0013).
 */
function UserPage() {
  const user = Route.useLoaderData();
  const { user: admin } = Route.useRouteContext();
  const router = useRouter();
  const [dialog, setDialog] = useState<OpenDialog>("none");

  const close = () => setDialog("none");

  async function handleChanged(message: string) {
    close();
    toast.success(message);
    await router.invalidate();
  }

  return (
    <div className="space-y-5">
      <BackLink />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 truncate text-2xl font-semibold">{user.email}</h1>
        <UserStatusBadge banned={user.banned} />
      </div>
      {user.banned && (
        <Alert variant="destructive">
          <AlertDescription>Banned: {user.banReason}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-body-sm">
              <dt className="text-ink-muted">Name</dt>
              <dd>{user.name || "—"}</dd>
              <dt className="text-ink-muted">Role</dt>
              <dd>{user.role === "admin" ? "Admin" : "User"}</dd>
              <dt className="text-ink-muted">Joined</dt>
              <dd>{formatTime(user.createdAt)}</dd>
              <dt className="text-ink-muted">Last sign-in</dt>
              <dd>{formatTime(user.lastSignInAt)}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-title-sm">Usage</CardTitle>
            <CardDescription>
              Email counts cover the three months of mail that Leren keeps.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-3 gap-4">
              <Stat label="Playbooks" value={user.playbooks.length} />
              <Stat label="Emails" value={user.emails} />
              <Stat label="Failed emails" value={user.failedEmails} />
              <Stat label="Mailboxes" value={user.mailboxes.length} />
              <Stat label="Signed-in sessions" value={user.activeSessions} />
              <Stat label="Access tokens" value={user.accessTokens} />
            </dl>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-title-sm">Mailboxes</CardTitle>
        </CardHeader>
        <CardContent>
          {user.mailboxes.length === 0 ? (
            <p className="text-body-sm text-ink-muted">No mailbox is connected.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Connected</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.mailboxes.map((mailbox) => (
                  <TableRow key={mailbox.id}>
                    <TableCell className="capitalize">{mailbox.provider}</TableCell>
                    <TableCell className="capitalize">{mailbox.channel}</TableCell>
                    <TableCell>{mailbox.status === "active" ? "Active" : "Revoked"}</TableCell>
                    <TableCell className="text-ink-muted">
                      {formatTime(mailbox.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-title-sm">Playbooks</CardTitle>
          <CardDescription>
            How often the reply pipeline used each playbook, and what it decided. Only the topic is
            shown.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user.playbooks.length === 0 ? (
            <p className="text-body-sm text-ink-muted">No playbook yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Topic</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Uses</TableHead>
                  <TableHead>Outcomes</TableHead>
                  <TableHead>Last used</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.playbooks.map((playbook) => (
                  <TableRow key={playbook.id}>
                    <TableCell className="max-w-56 truncate font-medium">
                      {playbook.topic}
                    </TableCell>
                    <TableCell>
                      {playbook.enabled ? PERIOD_LABELS[playbook.periodStatus] : "Off"}
                    </TableCell>
                    <TableCell className="text-ink-muted">{formatPeriod(playbook)}</TableCell>
                    <TableCell className="text-right tabular-nums">{playbook.uses}</TableCell>
                    <TableCell className="text-ink-muted">
                      {formatOutcomes(playbook.byOutcome)}
                    </TableCell>
                    <TableCell className="text-ink-muted">
                      {formatTime(playbook.lastUsedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-title-sm">Actions</CardTitle>
          <CardDescription>Every action is recorded in the audit log.</CardDescription>
        </CardHeader>
        <CardContent>
          {user.id === admin.id ? (
            <p className="text-body-sm text-ink-muted">
              This is your account. Admins cannot act on their own account.
            </p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {user.banned ? (
                <Button variant="outline" onClick={() => setDialog("unban")}>
                  Unban user
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setDialog("ban")}>
                  Ban user
                </Button>
              )}
              <Button variant="outline" onClick={() => setDialog("sign-out")}>
                Sign out everywhere
              </Button>
              <Button variant="destructive" onClick={() => setDialog("delete")}>
                Delete user
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      {dialog === "ban" && (
        <BanDialog
          user={user}
          onClose={close}
          onDone={() => handleChanged(`Banned ${user.email}`)}
        />
      )}
      {dialog === "unban" && (
        <ConfirmDialog
          title={`Unban ${user.email}?`}
          description="They can sign in again, and Leren handles their new mail from now on. Mail that arrived during the ban is not handled, and revoked access tokens stay revoked."
          action="Unban user"
          onConfirm={() => userApi.unban.$post({ param: { id: user.id } })}
          onClose={close}
          onDone={() => handleChanged(`Unbanned ${user.email}`)}
        />
      )}
      {dialog === "sign-out" && (
        <ConfirmDialog
          title={`Sign ${user.email} out everywhere?`}
          description="Every browser session ends. They can sign in again, and their access tokens keep working."
          action="Sign out everywhere"
          onConfirm={() => userApi["sign-out"].$post({ param: { id: user.id } })}
          onClose={close}
          onDone={() => handleChanged(`Signed ${user.email} out everywhere`)}
        />
      )}
      {dialog === "delete" && <DeleteDialog user={user} onClose={close} />}
    </div>
  );
}

interface ConfirmDialogProps {
  title: string;
  description: string;
  action: string;
  onConfirm: () => Promise<Response>;
  onClose: () => void;
  onDone: () => Promise<void>;
}

function ConfirmDialog({
  title,
  description,
  action,
  onConfirm,
  onClose,
  onDone,
}: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleConfirm() {
    setPending(true);

    const response = await trySend(onConfirm);

    setPending(false);

    if (!response?.ok) {
      setFailed(true);

      return;
    }

    await onDone();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {failed && (
          <Alert variant="destructive">
            <AlertDescription>That did not work. Try again in a moment.</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface BanDialogProps {
  user: User;
  onClose: () => void;
  onDone: () => Promise<void>;
}

/** Asks for the reason of a ban. The API validates the reason, and its messages show on the field. */
function BanDialog({ user, onClose, onDone }: BanDialogProps) {
  const form = useForm<{ reason: string }>({ defaultValues: { reason: "" } });

  async function handleSubmit({ reason }: { reason: string }) {
    const response = await trySend(() =>
      userApi.ban.$post({ param: { id: user.id }, json: { reason } }),
    );

    if (response?.status === 400) {
      const { fieldErrors } = await response.json();

      form.setError("reason", { message: fieldErrors.reason?.[0] ?? "Enter a reason" });

      return;
    }

    if (!response?.ok) {
      form.setError("root", { message: "Could not ban this user. Try again in a moment." });

      return;
    }

    await onDone();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <Form {...form}>
          <form className="space-y-5" onSubmit={form.handleSubmit(handleSubmit)}>
            <DialogHeader>
              <DialogTitle>Ban {user.email}?</DialogTitle>
              <DialogDescription>
                They are signed out, cannot sign in, lose their access tokens, and Leren stops
                reading their mailboxes. You can unban them later.
              </DialogDescription>
            </DialogHeader>
            {form.formState.errors.root && (
              <Alert variant="destructive">
                <AlertDescription>{form.formState.errors.root.message}</AlertDescription>
              </Alert>
            )}
            <FormField
              control={form.control}
              name="reason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Reason</FormLabel>
                  <FormControl>
                    <Textarea rows={3} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={form.formState.isSubmitting}>
                Ban user
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteDialogProps {
  user: User;
  onClose: () => void;
}

/**
 * Deletes a user after the admin types their email address. The button stays disabled until the
 * address matches, and the API checks it again.
 */
function DeleteDialog({ user, onClose }: DeleteDialogProps) {
  const navigate = useNavigate();
  const form = useForm<{ confirmEmail: string }>({ defaultValues: { confirmEmail: "" } });
  const typed = useWatch({ control: form.control, name: "confirmEmail" }).trim().toLowerCase();

  async function handleSubmit({ confirmEmail }: { confirmEmail: string }) {
    const response = await trySend(() =>
      userApi.$delete({ param: { id: user.id }, json: { confirmEmail } }),
    );

    if (response?.status === 400) {
      const { fieldErrors } = await response.json();

      form.setError("confirmEmail", { message: fieldErrors.confirmEmail?.[0] });

      return;
    }

    if (!response?.ok) {
      form.setError("root", { message: "Could not delete this user. Try again in a moment." });

      return;
    }

    toast.success(`Deleted ${user.email}`);
    await navigate({ to: "/users" });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <Form {...form}>
          <form className="space-y-5" onSubmit={form.handleSubmit(handleSubmit)}>
            <DialogHeader>
              <DialogTitle>Delete {user.email}?</DialogTitle>
              <DialogDescription>
                Their account, mailboxes, playbooks, emails and chats are deleted for good. This
                cannot be undone.
              </DialogDescription>
            </DialogHeader>
            {form.formState.errors.root && (
              <Alert variant="destructive">
                <AlertDescription>{form.formState.errors.root.message}</AlertDescription>
              </Alert>
            )}
            <FormField
              control={form.control}
              name="confirmEmail"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Type {user.email} to confirm</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={typed !== user.email.toLowerCase() || form.formState.isSubmitting}
              >
                Delete user
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
