import type {
  ResumableStreamRecord,
  ResumableStreamState,
  ResumableStreamStore,
} from "@anvia/server";
import { Redis } from "ioredis";

const DEFAULT_STREAM_TTL_MS = 15 * 60 * 1000;
const DEFAULT_RUNNING_TTL_MS = 10 * 60 * 1000;

/** Restarts the expiry of a stream while it is running. */
const KEEP_ALIVE_SCRIPT = `
if redis.call('GET', KEYS[2]) == 'running' then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  redis.call('PEXPIRE', KEYS[2], ARGV[1])
end
return 0
`;

const READ_BLOCK_MS = 1000;
const READ_COUNT = 100;

/** How many reads in a row may fail, a short Redis outage, before a reader gives up. */
const MAX_READ_FAILURES = 10;
const READ_RETRY_MS = 500;

/** Starts a stream unless one with the id is running, and drops the events of an earlier one. */
const OPEN_SCRIPT = `
if redis.call('GET', KEYS[2]) == 'running' then
  return redis.error_reply('running')
end
redis.call('DEL', KEYS[1])
redis.call('SET', KEYS[2], 'running', 'PX', ARGV[1])
return 0
`;

/** Appends an event to a running stream, numbered from 1, and restarts the expiry of both keys. */
const APPEND_SCRIPT = `
if redis.call('GET', KEYS[2]) ~= 'running' then
  return redis.error_reply('not running')
end
local eventId = redis.call('XLEN', KEYS[1]) + 1
redis.call('XADD', KEYS[1], '*', 'n', eventId, 'e', ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
redis.call('PEXPIRE', KEYS[2], ARGV[2])
return eventId
`;

/** Marks a stream as ended and keeps both keys for the expiry. */
const CLOSE_SCRIPT = `
redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return redis.call('XLEN', KEYS[1])
`;

type StreamEntry = [id: string, fields: string[]];

type ReadReply = [key: string, entries: StreamEntry[]][] | null;

export type RedisResumableStreamStoreOptions = {
  url: string;
  /** Prefixes every key, so other uses of the same Redis do not collide. */
  prefix?: string;
  /** How long a stream is kept after it ends. */
  streamTtlMs?: number;
  /**
   * How long a running stream is kept after its last event or `keepAlive`. Its owner keeps it
   * alive, so it bounds how long readers wait on the stream of a crashed process.
   */
  runningTtlMs?: number;
};

/**
 * A resumable stream store whose owner keeps a running stream alive with `keepAlive`, and whose
 * connection the API releases with `quit` on shutdown.
 */
export type RedisResumableStreamStore<TEvent> = ResumableStreamStore<TEvent> & {
  keepAlive(input: { streamId: string }): Promise<void>;
  quit(): Promise<void>;
};

function toRecord<TEvent>(
  streamId: string,
  [, fields]: StreamEntry,
): ResumableStreamRecord<TEvent> {
  const values = new Map<string, string>();

  for (let index = 0; index + 1 < fields.length; index += 2) {
    values.set(fields[index] ?? "", fields[index + 1] ?? "");
  }

  return {
    streamId,
    eventId: Number(values.get("n")),
    event: JSON.parse(values.get("e") ?? "null") as ResumableStreamRecord<TEvent>["event"],
  };
}

/**
 * Creates a store for Anvia's resumable streams in Redis, so any API process can serve a stream
 * that another one writes. Each stream is a Redis stream with a status key. A reader blocks on its
 * own connection until new events arrive or the stream ends.
 */
export function createRedisResumableStreamStore<TEvent>({
  url,
  prefix = "chat-streams",
  streamTtlMs = DEFAULT_STREAM_TTL_MS,
  runningTtlMs = DEFAULT_RUNNING_TTL_MS,
}: RedisResumableStreamStoreOptions): RedisResumableStreamStore<TEvent> {
  const redis = new Redis(url, { maxRetriesPerRequest: 1, commandTimeout: 1000 });

  redis.on("error", () => undefined);

  const eventsKey = (streamId: string) => `${prefix}:${streamId}:events`;
  const statusKey = (streamId: string) => `${prefix}:${streamId}:status`;

  const status = async (streamId: string): Promise<ResumableStreamState> => {
    const [value, length] = await Promise.all([
      redis.get(statusKey(streamId)),
      redis.xlen(eventsKey(streamId)),
    ]);

    return value === "running" || value === "completed" || value === "error"
      ? { status: value, lastEventId: length }
      : { status: "missing", lastEventId: 0 };
  };

  return {
    async open({ streamId }) {
      await redis.eval(OPEN_SCRIPT, 2, eventsKey(streamId), statusKey(streamId), runningTtlMs);

      return { status: "running", lastEventId: 0 };
    },
    async append({ streamId, event }) {
      const eventId = await redis.eval(
        APPEND_SCRIPT,
        2,
        eventsKey(streamId),
        statusKey(streamId),
        JSON.stringify(event),
        runningTtlMs,
      );

      return { streamId, eventId: Number(eventId), event, createdAt: new Date() };
    },
    subscribe({ streamId, after = 0 }) {
      return {
        async *[Symbol.asyncIterator]() {
          const reader = redis.duplicate({ commandTimeout: READ_BLOCK_MS + 2000 });

          reader.on("error", () => undefined);

          try {
            let cursor = "0-0";
            let failures = 0;

            for (;;) {
              let ended: boolean;
              let reply: ReadReply;

              try {
                ended = (await status(streamId)).status !== "running";
                reply = (await (ended
                  ? reader.xread("COUNT", READ_COUNT, "STREAMS", eventsKey(streamId), cursor)
                  : reader.xread(
                      "COUNT",
                      READ_COUNT,
                      "BLOCK",
                      READ_BLOCK_MS,
                      "STREAMS",
                      eventsKey(streamId),
                      cursor,
                    ))) as ReadReply;
                failures = 0;
              } catch (error) {
                failures += 1;

                if (failures > MAX_READ_FAILURES) {
                  throw error;
                }

                await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));

                continue;
              }

              const entries = reply?.[0]?.[1] ?? [];

              for (const entry of entries) {
                cursor = entry[0];

                const record = toRecord<TEvent>(streamId, entry);

                if (record.eventId > after) {
                  yield record;
                }
              }

              if (ended && entries.length === 0) {
                return;
              }
            }
          } finally {
            reader.disconnect();
          }
        },
      };
    },
    status: ({ streamId }) => status(streamId),
    async close({ streamId, status: final }) {
      const length = await redis.eval(
        CLOSE_SCRIPT,
        2,
        eventsKey(streamId),
        statusKey(streamId),
        final,
        streamTtlMs,
      );

      return { status: final, lastEventId: Number(length) };
    },
    async keepAlive({ streamId }) {
      await redis.eval(
        KEEP_ALIVE_SCRIPT,
        2,
        eventsKey(streamId),
        statusKey(streamId),
        runningTtlMs,
      );
    },
    async quit() {
      await redis.quit();
    },
  };
}
