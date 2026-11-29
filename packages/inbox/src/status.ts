import { messages } from "@leren/db";
import type { Db } from "@leren/db";
import { redactContactDetails } from "@leren/observability";
import { and, eq, inArray } from "drizzle-orm";

import type { GateSkipReason } from "./gate-reasons";

export type MessageStatus = (typeof messages.$inferSelect)["status"];

/**
 * The statuses that a message may move to from each status (decisions 0039, 0046 and 0073). An
 * empty list is final, and no path leads back. A skipped `received` message becomes
 * `not_applicable` only through `ignoreReceivedMessage`, which also empties its body.
 */
const TRANSITIONS: Record<MessageStatus, readonly MessageStatus[]> = {
  received: ["queued", "failed"],
  queued: ["processing", "failed"],
  processing: ["drafted", "sent", "escalated", "not_applicable", "failed"],
  not_applicable: [],
  drafted: ["sent", "failed"],
  sent: [],
  escalated: [],
  failed: [],
};

/**
 * The statuses that end the processing of a message's text, so entering one redacts its body.
 * `drafted` is not one, because the delivery still reads the text, and `redactMessageText`
 * is called when the delivery ends.
 */
const REDACTED_ON_ENTRY: readonly MessageStatus[] = [
  "not_applicable",
  "sent",
  "escalated",
  "failed",
];

/**
 * Replaces the email addresses and phone numbers in the body of a message with `[redacted]`
 * (decision 0073). The subject is kept as received, so the user can find the email, and so are the
 * addresses of the sender and the recipients. It is safe to call again.
 */
export async function redactMessageText(
  db: Pick<Db, "select" | "update">,
  messageId: string,
): Promise<void> {
  const [row] = await db
    .select({ body: messages.body })
    .from(messages)
    .where(eq(messages.id, messageId));

  if (!row) {
    return;
  }

  await db
    .update(messages)
    .set({ body: redactContactDetails(row.body) })
    .where(eq(messages.id, messageId));
}

/**
 * Keeps a message that the gate skips as `not_applicable` with `reason`, and empties its body in
 * the same conditional update (decision 0073). Only a `received` message changes, so a record that
 * another worker has already queued is left alone. Returns whether the message changed.
 */
export async function ignoreReceivedMessage(
  db: Db,
  messageId: string,
  reason: GateSkipReason,
): Promise<boolean> {
  const now = new Date();

  const changed = await db
    .update(messages)
    .set({
      status: "not_applicable",
      statusReason: reason,
      statusChangedAt: now,
      updatedAt: now,
      body: "",
      bodyTruncated: false,
    })
    .where(and(eq(messages.id, messageId), eq(messages.status, "received")))
    .returning({ id: messages.id });

  return changed.length > 0;
}

/** Reports whether a message in status `from` may move to status `to`. */
export function canTransition(from: MessageStatus, to: MessageStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Returns the statuses from which a message may move to `to`. */
function statusesBefore(to: MessageStatus): MessageStatus[] {
  return (Object.keys(TRANSITIONS) as MessageStatus[]).filter((from) => canTransition(from, to));
}

/**
 * Deletes a message that the user's own account sent (decision 0073), but only while its status is
 * `received`. The check and the delete are one conditional statement, so a record that another
 * worker has already queued is never deleted. Returns whether the record was deleted.
 */
export async function deleteReceivedMessage(db: Db, messageId: string): Promise<boolean> {
  const deleted = await db
    .delete(messages)
    .where(and(eq(messages.id, messageId), eq(messages.status, "received")))
    .returning({ id: messages.id });

  return deleted.length > 0;
}

/**
 * Moves a message to `to` with a reason in one conditional update, so races and late messages never
 * move a record backwards. Returns whether the status changed. `only` further limits the allowed
 * source statuses. Entering a status that ends text processing redacts the text in the same
 * transaction.
 */
export async function transitionMessage(
  db: Db,
  messageId: string,
  to: MessageStatus,
  reason: string | null = null,
  only?: readonly MessageStatus[],
): Promise<boolean> {
  const now = new Date();
  const allowed = statusesBefore(to).filter((from) => !only || only.includes(from));

  const move = async (executor: Pick<Db, "update">) =>
    executor
      .update(messages)
      .set({ status: to, statusReason: reason, statusChangedAt: now, updatedAt: now })
      .where(and(eq(messages.id, messageId), inArray(messages.status, allowed)))
      .returning({ id: messages.id });

  if (!REDACTED_ON_ENTRY.includes(to)) {
    return (await move(db)).length > 0;
  }

  return db.transaction(async (tx) => {
    const changed = await move(tx);

    if (changed.length > 0) {
      await redactMessageText(tx, messageId);
    }

    return changed.length > 0;
  });
}
