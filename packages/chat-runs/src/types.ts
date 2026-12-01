/**
 * An assistant chat run in progress. `id` is unique per run. `storedCount` is how many messages the
 * conversation held when the run started, so a reader can tell whether the run has saved its prompt.
 * It is `null` until counted, which happens before the run saves anything.
 */
export type ChatRun = {
  id: string;
  userId: string;
  sessionId: string;
  title: string;
  prompt: string;
  startedAt: string;
  storedCount: number | null;
};

/**
 * How a stop ended: the owner finished the run, the registry removed a run whose owner is gone, or
 * the run is still running.
 */
export type StopResult = "finished" | "removed" | "running";

/**
 * The runs in progress, shared by every API process. A conversation has at most one run. A run
 * stays registered until it finishes or is not refreshed within the registry's expiry, which bounds
 * how long a run of a crashed process is reported. Owners refresh their runs every minute.
 */
export type ChatRunRegistry = {
  /**
   * Registers `run` and returns true, or returns false when its conversation already has a run.
   * Once it settles, `watchStop` in this registry receives the stop requests of every process.
   */
  start(run: ChatRun): Promise<boolean>;
  get(userId: string, sessionId: string): Promise<ChatRun | undefined>;
  list(userId: string): Promise<ChatRun[]>;
  /** Stores `run` and restarts its expiry when it is still the registered run. */
  refresh(run: ChatRun): Promise<void>;
  /** Removes `run` when it is still the registered run, and wakes the callers of `stop`. */
  finish(run: ChatRun): Promise<void>;
  /**
   * Asks the process that owns `run` to stop it and settles with `finished` once it has. After
   * `timeoutMs`, a run that its owner no longer refreshes is removed, which settles with `removed`,
   * and a run that is still refreshed stays, which settles with `running`.
   */
  stop(run: ChatRun, timeoutMs?: number): Promise<StopResult>;
  /**
   * Calls `onStop` once when any process asks to stop the run `runId`, including a request made
   * before this call. Returns the unsubscribe.
   */
  watchStop(runId: string, onStop: () => void): () => void;
  close(): Promise<void>;
};
