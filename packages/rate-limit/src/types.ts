/** How many calls a key may make in a window, and the window's length. */
export type RateLimitRule = {
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/** Counts calls in fixed windows; a caller can reach twice the limit across a boundary. */
export type RateLimiter = {
  consume(key: string, rule: RateLimitRule): Promise<RateLimitResult>;
  close(): Promise<void>;
};
