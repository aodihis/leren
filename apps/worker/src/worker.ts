import { DEFAULT_MAX_ATTEMPTS, NonRetryableError } from "@leren/queue";
import type { Consumer, QueueClient } from "@leren/queue";

import { isFinalFailure } from "./job";
import type { JobDefinition } from "./job";
import { logger } from "./logger";

export type WorkerOptions = {
  queue: QueueClient;
  jobs: JobDefinition[];
};

/**
 * Consumes the queue of every job and runs the job's handler for each message. A payload that does
 * not match the schema is dead-lettered without retries. Any other error is retried by the
 * job's policy. A retried or interrupted attempt logs a warning, and the final failure an error.
 */
export class Worker {
  private consumers: Consumer[] = [];

  constructor(private readonly options: WorkerOptions) {}

  async start(): Promise<void> {
    const { queue, jobs } = this.options;

    for (const job of jobs) {
      const consumer = await queue.consume(
        job.name,
        async (message, { signal }) => {
          const context = {
            jobId: message.id,
            attempt: message.attempt,
            idempotencyKey: message.idempotencyKey,
            signal,
          };

          try {
            const parsed = job.schema.safeParse(message.payload);

            if (!parsed.success) {
              throw new NonRetryableError(
                `Invalid payload for job "${job.name}": ${parsed.error.message}`,
              );
            }

            await job.handler(parsed.data, context);
          } catch (error) {
            const final = isFinalFailure(error, context, job.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);

            const log = logger.child({ job: job.name, jobId: message.id });
            const metadata = { error, attempt: message.attempt, final };

            if (final) {
              log.error("Job failed", metadata);
            } else {
              log.warn("Job attempt failed and will be retried", metadata);
            }

            throw error;
          }
        },
        { maxAttempts: job.maxAttempts, backoff: job.backoff, concurrency: job.concurrency },
      );

      this.consumers.push(consumer);
    }
  }

  async stop(): Promise<void> {
    const consumers = this.consumers;

    this.consumers = [];
    await Promise.all(consumers.map((consumer) => consumer.stop()));
  }
}
