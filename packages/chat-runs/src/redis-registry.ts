import { Redis } from "ioredis";

import { listen, notify, waitUntilFinished } from "./listeners";
import type { Listeners } from "./listeners";
import type { ChatRun, ChatRunRegistry } from "./types";

const DEFAULT_RUN_TTL_MS = 10 * 60 * 1000;
const DEFAULT_STALE_AFTER_MS = 2 * 60 * 1000;
const DEFAULT_STOP_TIMEOUT_MS = 10 * 1000;
const STOP_KEY_TTL_MS = 60 * 1000;
const STOP_POLL_MS = 1000;
const FINISH_POLL_MS = 200;

/** Registers a run unless its conversation has one, and adds it to its user's set. */
const START_SCRIPT = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  redis.call('SADD', KEYS[2], ARGV[3])
  redis.call('PEXPIRE', KEYS[2], ARGV[2])
  return 1
end
return 0
`;

/** Stores a run and restarts its expiry when the registered run has the id `ARGV[1]`. */
const REFRESH_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if value and cjson.decode(value)['id'] == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[3], 'PX', ARGV[2])
  redis.call('PEXPIRE', KEYS[2], ARGV[2])
  return 1
end
return 0
`;

/** Removes a run when the registered run has the id `ARGV[1]`. */
const FINISH_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if value and cjson.decode(value)['id'] == ARGV[1] then
  redis.call('DEL', KEYS[1])
  redis.call('SREM', KEYS[2], ARGV[2])
  return 1
end
return 0
`;

type Signal = { type: "stop" | "finished"; runId: string };

function parseSignal(message: string): Signal | undefined {
  try {
    const value = JSON.parse(message) as Partial<Signal>;

    return (value.type === "stop" || value.type === "finished") && typeof value.runId === "string"
      ? { type: value.type, runId: value.runId }
      : undefined;
  } catch {
    return undefined;
  }
}

export type RedisChatRunRegistryOptions = {
  url: string;
  /** Prefixes every key and the signal channel, so other uses of the same Redis do not collide. */
  prefix?: string;
  /** How long a run stays registered without a refresh. */
  runTtlMs?: number;
  /** How long without a refresh before a stop may remove a run whose owner does not answer. */
  staleAfterMs?: number;
};

/**
 * Creates a registry whose runs live in Redis, so every API process sees them. Stops and finished
 * runs are announced on one channel for speed. Pub/sub can lose a message, so a stop also leaves a
 * key that the owner polls, and the stopper polls for the run to leave.
 */
export function createRedisChatRunRegistry({
  url,
  prefix = "chat-runs",
  runTtlMs = DEFAULT_RUN_TTL_MS,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
}: RedisChatRunRegistryOptions): ChatRunRegistry {
  const redis = new Redis(url, { maxRetriesPerRequest: 1, commandTimeout: 1000 });
  const subscriber = redis.duplicate();
  const channel = `${prefix}:signals`;
  const stopListeners: Listeners = new Map();
  const finishWaiters: Listeners = new Map();

  redis.on("error", () => undefined);
  subscriber.on("error", () => undefined);

  subscriber.on("message", (_channel: string, message: string) => {
    const signal = parseSignal(message);

    if (signal) {
      notify(signal.type === "stop" ? stopListeners : finishWaiters, signal.runId);
    }
  });

  const subscribe = async () => {
    await subscriber.subscribe(channel);
  };

  const runKey = (userId: string, sessionId: string) => `${prefix}:run:${userId}:${sessionId}`;
  const userKey = (userId: string) => `${prefix}:user:${userId}`;
  const stopKey = (runId: string) => `${prefix}:stop:${runId}`;
  const publish = (signal: Signal) => redis.publish(channel, JSON.stringify(signal));

  const get = async (userId: string, sessionId: string) => {
    const value = await redis.get(runKey(userId, sessionId));

    return value ? (JSON.parse(value) as ChatRun) : undefined;
  };

  const finish = async (run: ChatRun) => {
    await redis.eval(
      FINISH_SCRIPT,
      2,
      runKey(run.userId, run.sessionId),
      userKey(run.userId),
      run.id,
      run.sessionId,
    );
    await publish({ type: "finished", runId: run.id });
  };

  /** Whether the owner of `run` has refreshed it within `staleAfterMs`. */
  const isRefreshed = async (run: ChatRun) => {
    const remaining = await redis.pttl(runKey(run.userId, run.sessionId));

    return remaining > runTtlMs - staleAfterMs;
  };

  const isRegistered = async (run: ChatRun) =>
    (await get(run.userId, run.sessionId))?.id === run.id;

  /** Settles with true once `run` has left the registry, or with false after `timeoutMs`. */
  const waitUntilGone = async (run: ChatRun, timeoutMs: number) => {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const announced = await waitUntilFinished(
        finishWaiters,
        run.id,
        Math.min(FINISH_POLL_MS, deadline - Date.now()),
      );

      if (announced || !(await isRegistered(run))) {
        return true;
      }
    }

    return false;
  };

  return {
    async start(run) {
      await subscribe();

      const started = await redis.eval(
        START_SCRIPT,
        2,
        runKey(run.userId, run.sessionId),
        userKey(run.userId),
        JSON.stringify(run),
        runTtlMs,
        run.sessionId,
      );

      return started === 1;
    },
    get,
    async list(userId) {
      const sessionIds = await redis.smembers(userKey(userId));

      if (sessionIds.length === 0) {
        return [];
      }

      const values = await redis.mget(sessionIds.map((sessionId) => runKey(userId, sessionId)));

      return values.flatMap((value) => (value ? [JSON.parse(value) as ChatRun] : []));
    },
    async refresh(run) {
      await redis.eval(
        REFRESH_SCRIPT,
        2,
        runKey(run.userId, run.sessionId),
        userKey(run.userId),
        run.id,
        runTtlMs,
        JSON.stringify(run),
      );
    },
    finish,
    async stop(run, timeoutMs = DEFAULT_STOP_TIMEOUT_MS) {
      await subscribe();

      if (!(await isRegistered(run))) {
        return "finished";
      }

      await redis.set(stopKey(run.id), "1", "PX", STOP_KEY_TTL_MS);
      await publish({ type: "stop", runId: run.id });

      if (await waitUntilGone(run, timeoutMs)) {
        return "finished";
      }

      if (!(await isRegistered(run))) {
        return "finished";
      }

      if (await isRefreshed(run)) {
        return "running";
      }

      await finish(run);

      return "removed";
    },
    watchStop(runId, onStop) {
      const state = { stopped: false };

      const stopOnce = () => {
        if (!state.stopped) {
          state.stopped = true;
          onStop();
        }
      };

      const unlisten = listen(stopListeners, runId, stopOnce);

      const checkStopKey = () => {
        redis.exists(stopKey(runId)).then(
          (count) => count > 0 && stopOnce(),
          () => undefined,
        );
      };

      checkStopKey();

      const poll = setInterval(checkStopKey, STOP_POLL_MS);

      return () => {
        clearInterval(poll);
        unlisten();
      };
    },
    async close() {
      await Promise.allSettled([subscriber.quit(), redis.quit()]);
    },
  };
}
