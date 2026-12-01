import { randomUUID } from "node:crypto";

import { agentToClientStream, parseClientStreamRequest } from "@anvia/client";
import { createClientStreamResponse } from "@anvia/server";
import type { MemoryScope, Message } from "@anvia/core";
import type { Db } from "@leren/db";
import type { Logger } from "@leren/logger";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { validate } from "../../validation";
import { requireUser } from "../auth/middleware";
import type { AuthVariables } from "../auth/middleware";
import type { Auth } from "../auth/service";
import type { Agent } from "./agent";
import { detach } from "./detach";
import {
  MAX_MESSAGE_LENGTH,
  chatMetadataSchema,
  chatQuerySchema,
  sessionParamsSchema,
} from "./schema";
import {
  conversationTitle,
  createMemoryStore,
  deleteConversation,
  listConversations,
  loadMessages,
  savePrompt,
  scopeFor,
} from "./service";

export type AssistantRouterDependencies = {
  auth: Auth;
  db: Db;
  logger: Logger;
  /** Runs the Assistant Agent. Without it the chat is unavailable and the other routes still work. */
  agent?: Agent | undefined;
};

const MAX_BODY_BYTES = 256 * 1024;

/**
 * A chat run in progress. `storedCount` is how many messages the conversation held when the run
 * started, undefined until counted. `stopped` settles when the run has stopped, has kept the question
 * of a cancelled run and has left the registry, so a delete that waits for it clears everything.
 */
type ActiveRun = {
  id: string;
  userId: string;
  sessionId: string;
  session: MemoryScope;
  title: string;
  prompt: string;
  startedAt: string;
  storedCount: number | undefined;
  controller: AbortController;
  stopped: Promise<void>;
};

/** Cancels a run and settles once it has stopped. */
async function stopRun(run: ActiveRun): Promise<void> {
  run.controller.abort();
  await run.stopped;
}

/** The plain text of a message, or `null` when it has parts other than text. */
function textOf(content: Message["content"]): string | null {
  if (typeof content === "string") {
    return content;
  }

  const texts = content.map((part) => (part.type === "text" ? part.text : null));

  return texts.includes(null) ? null : texts.join("");
}

function keyOf(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`;
}

/**
 * Mounts the assistant chat routes under `/api/assistant`, each scoped to the signed-in user.
 * `POST /chat?sessionId=` speaks Anvia's client stream protocol and answers 200 before the agent
 * runs, so failed runs are logged here. A run outlives its request and ends early only through the
 * stop and delete routes (0079, 0080).
 */
export function createAssistantRouter({ auth, db, logger, agent }: AssistantRouterDependencies) {
  const running = new Map<string, ActiveRun>();
  let memory: ReturnType<typeof createMemoryStore> | undefined;

  const getStore = () => (memory ??= createMemoryStore(db));

  return new Hono<{ Variables: AuthVariables }>()
    .use("/api/assistant/*", requireUser(auth))
    .use("/api/assistant", requireUser(auth))
    .get("/api/assistant", async (c) => {
      const userId = c.get("userId");
      const stored = await listConversations(getStore(), userId);
      const storedIds = new Set(stored.map((conversation) => conversation.id));

      const unsaved = [...running.values()].flatMap((run) =>
        run.userId === userId && !storedIds.has(run.sessionId)
          ? [{ id: run.sessionId, title: run.title, updatedAt: run.startedAt, running: true }]
          : [],
      );

      const conversations = [
        ...unsaved,
        ...stored.map((conversation) => ({
          ...conversation,
          running: running.has(keyOf(userId, conversation.id)),
        })),
      ];

      return c.json({ available: agent !== undefined, conversations }, 200);
    })
    .get(
      "/api/assistant/conversations/:sessionId",
      validate("param", sessionParamsSchema),
      async (c) => {
        const userId = c.get("userId");
        const { sessionId } = c.req.valid("param");
        const messages = await loadMessages(getStore(), userId, sessionId);
        const run = running.get(keyOf(userId, sessionId));

        if (run && (run.storedCount === undefined || run.storedCount === messages.length)) {
          messages.push({ role: "user", content: run.prompt });
        }

        return c.json({ messages, running: run !== undefined }, 200);
      },
    )
    .delete(
      "/api/assistant/conversations/:sessionId",
      validate("param", sessionParamsSchema),
      async (c) => {
        const userId = c.get("userId");
        const { sessionId } = c.req.valid("param");
        const run = running.get(keyOf(userId, sessionId));

        if (run) {
          await stopRun(run);
        }

        await deleteConversation(getStore(), userId, sessionId);

        return c.body(null, 204);
      },
    )
    .post(
      "/api/assistant/conversations/:sessionId/stop",
      validate("param", sessionParamsSchema),
      async (c) => {
        const userId = c.get("userId");
        const { sessionId } = c.req.valid("param");
        const run = running.get(keyOf(userId, sessionId));

        if (run) {
          await stopRun(run);
        }

        return c.body(null, 204);
      },
    )
    .post(
      "/api/assistant/chat",
      bodyLimit({
        maxSize: MAX_BODY_BYTES,
        onError: (c) => c.json({ error: "The request is too large" }, 413),
      }),
      validate("query", chatQuerySchema),
      async (c) => {
        if (!agent) {
          return c.json({ error: "The assistant is not available" }, 503);
        }

        const body = await c.req
          .json()
          .then(parseClientStreamRequest)
          .catch(() => null);

        if (body?.type !== "messages") {
          return c.json({ error: "This endpoint accepts chat messages only" }, 400);
        }

        const last = body.messages.at(-1);
        const text = last?.role === "user" ? textOf(last.content) : null;

        if (!last || text === null || !text.trim() || text.length > MAX_MESSAGE_LENGTH) {
          return c.json({ error: "Send a text message of at most 4000 characters" }, 400);
        }

        const userId = c.get("userId");
        const { sessionId } = c.req.valid("query");
        const { title, timezone } = chatMetadataSchema.safeParse(last.metadata ?? {}).data ?? {};

        const key = keyOf(userId, sessionId);
        const runLogger = logger.child({ userId, sessionId });

        if (running.has(key)) {
          return c.json({ error: "This chat is already answering" }, 409);
        }

        const session = scopeFor(userId, sessionId, title);
        const stop: { settle?: () => void } = {};

        const active: ActiveRun = {
          id: randomUUID(),
          userId,
          sessionId,
          session,
          title: conversationTitle(title),
          prompt: text,
          startedAt: new Date().toISOString(),
          storedCount: undefined,
          controller: new AbortController(),
          stopped: new Promise<void>((resolve) => {
            stop.settle = resolve;
          }),
        };

        running.set(key, active);

        try {
          active.storedCount = (await loadMessages(getStore(), userId, sessionId)).length;
        } catch (error) {
          running.delete(key);
          stop.settle?.();

          throw error;
        }

        const { messages } = body;
        const run = agent;

        const end = () => {
          if (running.get(key) === active) {
            running.delete(key);
          }
        };

        /**
         * Saves the question of a stopped run that has not saved it, before the run leaves the
         * registry, so no later run of the chat starts in between.
         */
        const keepStoppedPrompt = async () => {
          try {
            const stored = await loadMessages(getStore(), userId, sessionId);

            if (stored.length === active.storedCount) {
              await savePrompt(getStore(), session, active);
            }
          } catch (error) {
            runLogger.error("Could not keep the question of a stopped run", { error });
          }
        };

        async function* untilDone() {
          try {
            for await (const event of run({
              userId,
              messages,
              timezone,
              memory: { store: getStore(), session },
              abortSignal: active.controller.signal,
            })) {
              if (event.type === "error" && !active.controller.signal.aborted) {
                runLogger.error("The assistant run reported an error", { error: event.error });
              }

              yield event;
            }
          } catch (error) {
            if (active.controller.signal.aborted) {
              runLogger.info("The assistant run was cancelled");

              return;
            }

            runLogger.error("The assistant run failed", { error });

            throw error;
          } finally {
            if (active.controller.signal.aborted) {
              await keepStoppedPrompt();
            }

            end();
            stop.settle?.();
          }
        }

        /**
         * Anvia's agent stream stops the run when its reader stops, so `detach` keeps reading it.
         * A finished run's entry ends at `run_end`, which Anvia emits after it saves the turn, and a
         * cancelled run's entry ends in `untilDone`. Only this run's entry is removed.
         */
        async function* endAtRunEnd() {
          for await (const event of agentToClientStream({ events: untilDone() })) {
            if (event.type === "run_end" && !active.controller.signal.aborted) {
              end();
            }

            yield event;
          }
        }

        const events = detach(endAtRunEnd());

        return createClientStreamResponse({ events });
      },
    );
}
