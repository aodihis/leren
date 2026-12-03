/** Backoff between delivery attempts. */
export type BackoffPolicy = {
  initialDelayMs: number;
  factor: number;
  maxDelayMs: number;
};

export type PublishOptions = {
  idempotencyKey?: string;
};

export type ConsumeOptions = {
  maxAttempts?: number;
  backoff?: BackoffPolicy;
  concurrency?: number;
};

/** A message as seen by a handler. */
export type QueueMessage<T = unknown> = {
  id: string;
  queue: string;
  payload: T;
  attempt: number;
  idempotencyKey: string;
  lastError?: string;
};

export type HandlerContext = {
  signal: AbortSignal;
};

/** Handles one message. */
export type MessageHandler<T = unknown> = (
  message: QueueMessage<T>,
  context: HandlerContext,
) => Promise<void>;

export type Consumer = {
  /** Stops taking new messages and waits for the handlers that are running to settle. */
  stop(): Promise<void>;
};

/** Durable named queues with retries and dead-letter queues. */
export type QueueClient = {
  publish<T>(queue: string, payload: T, options?: PublishOptions): Promise<QueueMessage<T>>;
  consume<T = unknown>(
    queue: string,
    handler: MessageHandler<T>,
    options?: ConsumeOptions,
  ): Promise<Consumer>;
  close(): Promise<void>;
};
