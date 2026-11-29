import { messages } from "@leren/db";
import type { Db } from "@leren/db";
import { and, eq, inArray, isNull, lt } from "drizzle-orm";

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

/** The number of records that one statement deletes, so no delete holds its locks for long. */
const BATCH_SIZE = 1000;

/** How long a message may stay `queued` before the gate is asked to look at it again. */
const STUCK_AFTER_MILLISECONDS = 60 * 60 * 1000;

/** The instant before which an email recorded is deleted, `retentionDays` before `now`. */
export function retentionCutoff(retentionDays: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - retentionDays * DAY_IN_MILLISECONDS);
}

/**
 * Deletes every message recorded before `before`, whatever its status (decision 0074). It reads the
 * time Leren recorded the email, not the date of the email, which a sender can set in the past. One
 * statement per batch, `SKIP LOCKED`, so overlapping runs share the rows. Decisions cascade.
 */
export async function deleteExpiredEmails(
  db: Db,
  before: Date,
  batchSize: number = BATCH_SIZE,
): Promise<number> {
  let deleted = 0;
  let removed: number;

  do {
    const batch = db
      .select({ id: messages.id })
      .from(messages)
      .where(lt(messages.createdAt, before))
      .limit(batchSize)
      .for("update", { skipLocked: true });

    removed = (
      await db.delete(messages).where(inArray(messages.id, batch)).returning({ id: messages.id })
    ).length;
    deleted += removed;
  } while (removed === batchSize);

  return deleted;
}

/**
 * Returns the ids of the messages that have been `queued` for longer than an hour before `now` and
 * were never sent to the gate again (decision 0074). The caller sends them to the gate and then
 * calls `markRequeued`, so each message is sent again at most once.
 */
export async function findStuckQueuedEmails(
  db: Db,
  now: Date = new Date(),
  limit: number = BATCH_SIZE,
): Promise<string[]> {
  const rows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.status, "queued"),
        lt(messages.statusChangedAt, new Date(now.getTime() - STUCK_AFTER_MILLISECONDS)),
        isNull(messages.requeuedAt),
      ),
    )
    .limit(limit);

  return rows.map((row) => row.id);
}

/** Records that the messages `messageIds` were sent to the gate again at `now`. */
export async function markRequeued(
  db: Db,
  messageIds: readonly string[],
  now: Date = new Date(),
): Promise<void> {
  if (messageIds.length === 0) {
    return;
  }

  await db
    .update(messages)
    .set({ requeuedAt: now })
    .where(inArray(messages.id, [...messageIds]));
}
