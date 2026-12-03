import { Redis } from "ioredis";

/** The key prefix of the verification codes that Better Auth would otherwise cache. */
const VERIFICATION_PREFIX = "verification:";

/**
 * Adds one to a counter and sets its expiry only when the counter is created, in one step, so a
 * crash between the two can never leave a counter that does not expire.
 */
const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`;

/** Verification codes stay in Postgres, so their keys are never cached. */
const isCached = (key: string) => !key.startsWith(VERIFICATION_PREFIX);

/** The key-value interface that Better Auth's `secondaryStorage` option expects. */
export type SessionStorage = {
  get(key: string): Promise<string | null>;
  getAndDelete(key: string): Promise<string | null>;
  increment(key: string, ttlSeconds: number): Promise<number>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** Rejects when Redis cannot be reached. */
  ping(): Promise<void>;
  close(): Promise<void>;
};

export type RedisSessionStorageOptions = {
  url: string;
  /** Prefixes every key, so the storage does not collide with other uses of the same Redis. */
  prefix?: string;
  /** Receives each failure that the storage absorbs, so the caller can log it. */
  onError?: (error: unknown) => void;
};

/**
 * Creates the storage that caches login sessions in Redis. A failed read is a miss and a failed
 * write is dropped, so Postgres answers instead. Reads and writes fail at once while Redis is
 * not connected. A failed delete throws, because a cached session must never outlive its revocation.
 */
export function createRedisSessionStorage({
  url,
  prefix = "sessions",
  onError = () => undefined,
}: RedisSessionStorageOptions): SessionStorage {
  const redis = new Redis(url, { maxRetriesPerRequest: 1, commandTimeout: 1000 });

  redis.on("error", () => undefined);

  const keyOf = (key: string) => `${prefix}:${key}`;

  const whenConnected = <T>(command: () => Promise<T>): Promise<T> =>
    redis.status === "ready" ? command() : Promise.reject(new Error("Redis is not connected"));

  return {
    async get(key) {
      if (!isCached(key)) {
        return null;
      }

      try {
        return await whenConnected(() => redis.get(keyOf(key)));
      } catch (error) {
        onError(error);

        return null;
      }
    },
    async getAndDelete(key) {
      if (!isCached(key)) {
        return null;
      }

      try {
        return await whenConnected(() => redis.getdel(keyOf(key)));
      } catch (error) {
        onError(error);

        return null;
      }
    },
    async increment(key, ttlSeconds) {
      return (await redis.eval(INCREMENT_SCRIPT, 1, keyOf(key), ttlSeconds)) as number;
    },
    async set(key, value, ttlSeconds) {
      if (!isCached(key)) {
        return;
      }

      try {
        await whenConnected(() =>
          ttlSeconds === undefined
            ? redis.set(keyOf(key), value)
            : redis.set(keyOf(key), value, "EX", Math.max(1, Math.floor(ttlSeconds))),
        );
      } catch (error) {
        onError(error);
      }
    },
    async delete(key) {
      if (isCached(key)) {
        await redis.del(keyOf(key));
      }
    },
    async ping() {
      await redis.ping();
    },
    async close() {
      await redis.quit();
    },
  };
}
