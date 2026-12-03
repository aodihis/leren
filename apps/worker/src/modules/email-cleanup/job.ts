import type { Db } from "@leren/db";
import { EMAIL_RECEIVED_QUEUE } from "@leren/inbox";
import type { QueueClient } from "@leren/queue";

import { defineJob } from "../../job";
import { logger } from "../../logger";
import { emailCleanupPayloadSchema } from "./schema";
import {
  deleteExpiredEmails,
  findStuckQueuedEmails,
  markRequeued,
  retentionCutoff,
} from "./service";

export const EMAIL_CLEANUP_QUEUE = "email.cleanup";

export type EmailCleanupJobDependencies = {
  db: Db;
  queue: Pick<QueueClient, "publish">;
  retentionDays: number;
  requeueStuck: boolean;
};

/**
 * Deletes the email data that is older than the retention period, and sends every message that is
 * stuck in `queued` to the gate again, at most once for each message. A repeated run deletes nothing
 * more, and the gate handles a message that it sees twice once.
 */
export function createEmailCleanupJob({
  db,
  queue,
  retentionDays,
  requeueStuck,
}: EmailCleanupJobDependencies) {
  return defineJob({
    name: EMAIL_CLEANUP_QUEUE,
    schema: emailCleanupPayloadSchema,
    maxAttempts: 3,
    async handler(_payload, context) {
      const before = retentionCutoff(retentionDays);
      const deleted = await deleteExpiredEmails(db, before);
      const stuck = requeueStuck ? await findStuckQueuedEmails(db) : [];

      for (const messageId of stuck) {
        await queue.publish(EMAIL_RECEIVED_QUEUE, { messageId }, { idempotencyKey: messageId });
      }

      await markRequeued(db, stuck);

      logger.child({ job: EMAIL_CLEANUP_QUEUE, jobId: context.jobId }).info("Email data cleaned", {
        before: before.toISOString(),
        deleted,
        requeued: stuck.length,
      });
    },
  });
}
