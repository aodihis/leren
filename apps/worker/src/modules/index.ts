import type { Db } from "@leren/db";
import type { QueueClient } from "@leren/queue";

import type { JobDefinition } from "../job";
import { createEmailCleanupJob } from "./email-cleanup/job";
import { createEmailGateJob } from "./email-gate/job";
import { createEmailPollJob } from "./email-poll/job";
import type { EmailPollJobDependencies } from "./email-poll/job";
import { createKnowledgeDriftJob, createKnowledgeIndexJob } from "./knowledge-index/job";
import type { KnowledgeIndexDependencies } from "./knowledge-index/service";
import { createReplyDeliverJob } from "./reply-deliver/job";
import type { ReplyDeliverDependencies } from "./reply-deliver/service";
import { createReplyRunJob } from "./reply-run/job";
import type { ReplyRunJobDependencies } from "./reply-run/job";
import { runAgentJob } from "./run-agent/job";

/** What the jobs need, grouped by the role that needs it (decision 0045). */
export type JobDependencies = {
  db: Db;
  queue: Pick<QueueClient, "publish">;
  listener?: Pick<EmailPollJobDependencies, "channels" | "pollIntervalMs"> | undefined;
  processor?:
    | {
        reply?: ReplyRunJobDependencies | undefined;
        deliver: Pick<ReplyDeliverDependencies, "channels">;
        retentionDays: number;
      }
    | undefined;
  indexer?: Pick<KnowledgeIndexDependencies, "store" | "embedder"> | undefined;
};

/**
 * Builds the jobs of the roles that the dependencies name. Jobs that need collaborators receive
 * them here, so tests and the entry point choose the database, the vector store, the embedder and
 * the queue.
 */
export function createJobs({
  db,
  queue,
  listener,
  processor,
  indexer,
}: JobDependencies): JobDefinition[] {
  const jobs: JobDefinition[] = [];

  if (listener) {
    jobs.push(createEmailPollJob({ db, queue, ...listener }));
  }

  if (processor) {
    jobs.push(
      runAgentJob,
      createEmailGateJob({ db, queue }),
      createReplyDeliverJob({ db, ...processor.deliver }),
      createEmailCleanupJob({
        db,
        queue,
        retentionDays: processor.retentionDays,
        requeueStuck: processor.reply !== undefined,
      }),
    );

    if (processor.reply) {
      jobs.push(createReplyRunJob(processor.reply));
    }
  }

  if (indexer) {
    const dependencies = { db, ...indexer };

    jobs.push(createKnowledgeIndexJob(dependencies), createKnowledgeDriftJob(dependencies));
  }

  return jobs;
}
