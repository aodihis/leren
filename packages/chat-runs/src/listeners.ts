/** Callbacks by run id, for the stop requests and the finished runs that a registry announces. */
export type Listeners = Map<string, Set<() => void>>;

/** Adds `listener` for `runId` and returns the function that removes it. */
export function listen(listeners: Listeners, runId: string, listener: () => void): () => void {
  const set = listeners.get(runId) ?? new Set();

  set.add(listener);
  listeners.set(runId, set);

  return () => {
    set.delete(listener);

    if (set.size === 0) {
      listeners.delete(runId);
    }
  };
}

/** Calls every listener for `runId`. */
export function notify(listeners: Listeners, runId: string): void {
  for (const listener of listeners.get(runId) ?? []) {
    listener();
  }
}

/** Settles with true when `runId` is announced as finished, or with false after `timeoutMs`. */
export function waitUntilFinished(
  finishWaiters: Listeners,
  runId: string,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      unlisten();
      resolve(false);
    }, timeoutMs);

    const unlisten = listen(finishWaiters, runId, () => {
      clearTimeout(timer);
      unlisten();
      resolve(true);
    });
  });
}
