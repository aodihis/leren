import { listen, notify, waitUntilFinished } from "./listeners";
import type { Listeners } from "./listeners";
import type { ChatRun, ChatRunRegistry } from "./types";

const DEFAULT_STOP_TIMEOUT_MS = 10 * 1000;

function keyOf(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`;
}

/**
 * Creates a registry that holds the runs of one process in memory, for tests and a single process.
 * It has the semantics of the Redis registry except the expiry, because its runs never outlive it,
 * so a stop never removes a run that its owner did not finish.
 */
export function createMemoryChatRunRegistry(): ChatRunRegistry {
  const runs = new Map<string, ChatRun>();
  const stopRequested = new Set<string>();
  const stopListeners: Listeners = new Map();
  const finishWaiters: Listeners = new Map();

  const finish = async (run: ChatRun) => {
    const key = keyOf(run.userId, run.sessionId);

    if (runs.get(key)?.id === run.id) {
      runs.delete(key);
    }

    stopRequested.delete(run.id);
    notify(finishWaiters, run.id);
  };

  return {
    async start(run) {
      const key = keyOf(run.userId, run.sessionId);

      if (runs.has(key)) {
        return false;
      }

      runs.set(key, run);

      return true;
    },
    async get(userId, sessionId) {
      return runs.get(keyOf(userId, sessionId));
    },
    async list(userId) {
      return [...runs.values()].filter((run) => run.userId === userId);
    },
    async refresh(run) {
      const key = keyOf(run.userId, run.sessionId);

      if (runs.get(key)?.id === run.id) {
        runs.set(key, run);
      }
    },
    finish,
    async stop(run, timeoutMs = DEFAULT_STOP_TIMEOUT_MS) {
      if (runs.get(keyOf(run.userId, run.sessionId))?.id !== run.id) {
        return "finished";
      }

      const finished = waitUntilFinished(finishWaiters, run.id, timeoutMs);

      stopRequested.add(run.id);
      notify(stopListeners, run.id);

      return (await finished) ? "finished" : "running";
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

      if (stopRequested.has(runId)) {
        queueMicrotask(stopOnce);
      }

      return unlisten;
    },
    async close() {
      runs.clear();
    },
  };
}
