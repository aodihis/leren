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
  handler(payload: T, context: JobContext): Promise<void>;
};

export function defineJob<T>(job: JobDefinition<T>): JobDefinition<T> {
  return job;
}
