import { CLIENT_STREAM_PROTOCOL, agentToClientStream } from "@anvia/client";
import type { MemoryScope, Message } from "@anvia/core";
import type { DrizzleMemoryStore } from "@anvia/memory-drizzle";
import type { ClientResumableEvent, ResumableStreamStore } from "@anvia/server";
import { FAILED_NOTE, INTERRUPTED_NOTE, STOPPED_NOTE } from "@leren/chat-runs";
import type { ChatRun, ChatRunRegistry } from "@leren/chat-runs";
import type { Logger } from "@leren/logger";

import type { Agent } from "./agent";
import { closeUnfinishedTurn } from "./service";

/** How often a run restarts its expiry in the registry, well within the registry's expiry. */
const HEARTBEAT_MS = 60 * 1000;

/** The abort reason of a run that a shutdown of its process stopped, not its user. */
const SHUTDOWN = "shutdown";

/** The note that ends the history of a run that ended without an answer, by how it ended. */
function unfinishedNote(signal: AbortSignal): string {
  if (!signal.aborted) {
    return FAILED_NOTE;
  }

  return signal.reason === SHUTDOWN ? INTERRUPTED_NOTE : STOPPED_NOTE;
}

/** The runs that this process owns, so that a shutdown can stop them while Redis is reachable. */
export type LocalChatRuns = {
  /** Whether the process is shutting down, so it must not start a run. */
  closed(): boolean;
  /** Counts `starting` as a run in progress until it settles, so a shutdown waits for it. */
  starting<T>(starting: Promise<T>): Promise<T>;
  /** Tracks a run until `done` settles. A run tracked after `stopAll` is stopped at once. */
  track(controller: AbortController, done: Promise<void>): void;
  /** Stops every run of this process, including starting ones, and settles once none is left. */
  stopAll(): Promise<void>;
};

export function createLocalChatRuns(): LocalChatRuns {
  const runs = new Map<AbortController, Promise<void>>();
  const startups = new Set<Promise<unknown>>();
  const state = { closed: false };

  return {
    closed: () => state.closed,
    starting(starting) {
      startups.add(starting);
      void starting.then(
        () => startups.delete(starting),
        () => startups.delete(starting),
      );

      return starting;
    },
    track(controller, done) {
      runs.set(controller, done);
      void done.finally(() => runs.delete(controller));

      if (state.closed) {
        controller.abort(SHUTDOWN);
      }
    },
    async stopAll() {
      state.closed = true;

      while (runs.size > 0 || startups.size > 0) {
        for (const controller of runs.keys()) {
          controller.abort(SHUTDOWN);
        }

        await Promise.allSettled([...runs.values(), ...startups]);
      }
    },
  };
}

/** How long a run stops writing events after a write fails, so a down Redis cannot slow it. */
const WRITE_PAUSE_MS = 5000;

/**
 * A store of the client events of runs. `keepAlive`, when the store has it, restarts the expiry of
 * a running stream, so the stream of a crashed process ends with its run.
 */
export type ChatStreamStore = ResumableStreamStore<ClientResumableEvent> & {
  keepAlive?(input: { streamId: string }): Promise<void>;
};

/** Where the runs of the chat are registered, where their events are written and who owns them. */
export type ChatRunStores = {
  registry: ChatRunRegistry;
  streams: ChatStreamStore;
  local: LocalChatRuns;
};

export type ChatRunInput = {
  messages: readonly Message[];
  timezone: string | undefined;
  session: MemoryScope & { userId: string };
};

/**
 * The id of the resumable stream of a run. It starts with the user and the conversation, so a
 * resume request can be checked against them without a lookup.
 */
export function streamIdOf(run: Pick<ChatRun, "userId" | "sessionId" | "id">): string {
  return `${run.userId}:${run.sessionId}:${run.id}`;
}

/** Whether `streamId` is the stream of a run of this user's conversation. */
export function isStreamOf(streamId: string, userId: string, sessionId: string): boolean {
  return streamId.startsWith(`${userId}:${sessionId}:`);
}

/**
 * Opens the stream of a registered run, then runs the Assistant Agent in the background, writing
 * its client events to the stream. A failed write never stops the agent. A run that ends without
 * an answer ends its history with a note, and the run leaves the registry when done.
 */
export async function startChatRun(
  {
    agent,
    stores,
    memory,
    logger,
  }: {
    agent: Agent;
    stores: ChatRunStores;
    memory: DrizzleMemoryStore;
    logger: Logger;
  },
  run: ChatRun,
  input: ChatRunInput,
): Promise<void> {
  const streamId = streamIdOf(run);
  const controller = new AbortController();
  const runLogger = logger.child({ userId: run.userId, sessionId: run.sessionId });

  await stores.streams.open({ streamId });

  async function* agentEvents() {
    try {
      for await (const event of agent({
        userId: run.userId,
        messages: input.messages,
        timezone: input.timezone,
        memory: { store: memory, session: input.session },
        abortSignal: controller.signal,
      })) {
        if (event.type === "error" && !controller.signal.aborted) {
          runLogger.error("The assistant run reported an error", { error: event.error });
        }

        yield event;
      }
    } catch (error) {
      if (controller.signal.aborted) {
        runLogger.info("The assistant run was cancelled");

        return;
      }

      runLogger.error("The assistant run failed", { error });

      throw error;
    }
  }

  const produce = async () => {
    const unwatch = stores.registry.watchStop(run.id, () => controller.abort());

    const heartbeat = setInterval(() => {
      Promise.all([stores.registry.refresh(run), stores.streams.keepAlive?.({ streamId })]).catch(
        (error: unknown) => {
          runLogger.error("Could not refresh the assistant run", { error });
        },
      );
    }, HEARTBEAT_MS);

    let status: "completed" | "error" = "completed";
    let answered = false;
    let writes = Promise.resolve();
    let pausedUntil = 0;
    let lostEvents = 0;

    /** Queues a write in order without blocking the agent, and drops writes while paused. */
    const write = (event: ClientResumableEvent["event"]) => {
      writes = writes.then(async () => {
        if (Date.now() < pausedUntil) {
          lostEvents += 1;

          return;
        }

        try {
          await stores.streams.append({
            streamId,
            event: { protocol: CLIENT_STREAM_PROTOCOL, event },
          });
        } catch (error) {
          lostEvents += 1;
          pausedUntil = Date.now() + WRITE_PAUSE_MS;
          runLogger.error("Could not write an event of the assistant run", { error, lostEvents });
        }
      });
    };

    try {
      for await (const event of agentToClientStream({ events: agentEvents() })) {
        write(event);

        if (
          event.type === "run_end" &&
          event.status === "completed" &&
          !controller.signal.aborted
        ) {
          answered = true;
          await stores.registry.finish(run).catch((error: unknown) => {
            runLogger.error("Could not finish the assistant run", { error });
          });
        }
      }
    } catch {
      status = "error";
    } finally {
      clearInterval(heartbeat);
      unwatch();
      await writes;

      if (!answered) {
        const note = unfinishedNote(controller.signal);

        await closeUnfinishedTurn(memory, input.session, run, note).catch((error: unknown) => {
          runLogger.error("Could not save the end of an unfinished run", { error });
        });
      }

      await stores.streams.close({ streamId, status }).catch((error: unknown) => {
        runLogger.error("Could not close the stream of the assistant run", { error });
      });
      await stores.registry.finish(run).catch((error: unknown) => {
        runLogger.error("Could not finish the assistant run", { error });
      });
    }
  };

  stores.local.track(controller, produce());
}
