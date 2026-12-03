/** An assistant chat run in progress. */
export type ChatRun = {
  id: string;
  userId: string;
  sessionId: string;
  title: string;
  prompt: string;
  startedAt: string;
  storedCount: number | null;
};

/** How a stop ended: finished by its owner, removed as orphaned, or still running. */
export type StopResult = "finished" | "removed" | "running";

/** The runs in progress, shared by every API process. */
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
