import { NonRetryableError } from "@leren/queue";
import type { BackoffPolicy } from "@leren/queue";
import type { ZodType } from "zod";

export type JobContext = {
  jobId: string;
  attempt: number;
  idempotencyKey: string;
  signal: AbortSignal;
};

/** A unit of background work. */
export type JobDefinition<T = unknown> = {
  name: string;
  schema: ZodType<T>;
  maxAttempts?: number;
  backoff?: BackoffPolicy;
  concurrency?: number;
  /** Delivery is at least once, so the handler must be safe to run again for the same message. */
  handler(payload: T, context: JobContext): Promise<void>;
};

/**
 * Whether a failure of this attempt ends the job: it cannot succeed on a retry, or it is the last
 * attempt. An attempt that the stopping worker aborted is never final, because the queue requeues it.
 */
export function isFinalFailure(error: unknown, context: JobContext, maxAttempts: number): boolean {
  return (
    !context.signal.aborted &&
    (error instanceof NonRetryableError || context.attempt >= maxAttempts)
  );
}

export function defineJob<T>(job: JobDefinition<T>): JobDefinition<T> {
  return job;
}
