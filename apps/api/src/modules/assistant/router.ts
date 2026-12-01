import { randomUUID } from "node:crypto";

import { parseClientStreamRequest } from "@anvia/client";
import type { Message } from "@anvia/core";
import { resumeClientStreamResponse } from "@anvia/server";
import { STOPPED_NOTE } from "@leren/chat-runs";
import type { ChatRun } from "@leren/chat-runs";
import type { Db } from "@leren/db";
import type { Logger } from "@leren/logger";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { validate } from "../../validation";
import { requireUser } from "../auth/middleware";
import type { AuthVariables } from "../auth/middleware";
import type { Auth } from "../auth/service";
import type { Agent } from "./agent";
import { isStreamOf, startChatRun, streamIdOf } from "./run";
import type { ChatRunStores } from "./run";
import {
  MAX_MESSAGE_LENGTH,
  chatMetadataSchema,
  chatQuerySchema,
  sessionParamsSchema,
} from "./schema";
import {
  closeUnfinishedTurn,
  conversationTitle,
  createMemoryStore,
  deleteConversation,
  listConversations,
  loadMessages,
  scopeFor,
} from "./service";

export type AssistantRouterDependencies = {
  auth: Auth;
  db: Db;
  logger: Logger;
  /** Runs the Assistant Agent. Without it the chat is unavailable and the other routes still work. */
  agent?: Agent | undefined;
  /** Where runs are registered and their events are kept, shared by every API process. */
  runs: ChatRunStores;
};

const MAX_BODY_BYTES = 256 * 1024;

const UNAVAILABLE = "The assistant is unavailable right now. Try again in a moment.";

/** The plain text of a message, or `null` when it has parts other than text. */
function textOf(content: Message["content"]): string | null {
  if (typeof content === "string") {
    return content;
  }

  const texts = content.map((part) => (part.type === "text" ? part.text : null));

  return texts.includes(null) ? null : texts.join("");
}

/**
 * Mounts the assistant chat routes under `/api/assistant`, each scoped to the signed-in user.
 * `POST /chat?sessionId=` speaks Anvia's resumable client stream protocol. A run outlives its
 * request, any API process can serve or stop it, and it ends early only through the stop and
 * delete routes (0081).
 */
export function createAssistantRouter({
  auth,
  db,
  logger,
  agent,
  runs,
}: AssistantRouterDependencies) {
  let memory: ReturnType<typeof createMemoryStore> | undefined;

  const getStore = () => (memory ??= createMemoryStore(db));

  /**
   * Reads the registry for a route that only shows data. When Redis is unreachable it reports no
   * run, so saved conversations still load.
   */
  const readRuns = async <T>(read: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await read();
    } catch (error) {
      logger.warn("Could not read the assistant runs", { error });

      return fallback;
    }
  };

  /**
   * Stops `run` and returns whether it no longer runs. A run that the registry removed because its
   * owner is gone gets the stopped ending of its history here, and its stream ends, so its readers
   * stop waiting.
   */
  const stopRun = async (run: ChatRun) => {
    const result = await runs.registry.stop(run);

    if (result === "removed") {
      await Promise.all([
        closeUnfinishedTurn(
          getStore(),
          scopeFor(run.userId, run.sessionId, run.title),
          run,
          STOPPED_NOTE,
        ),
        runs.streams.close({ streamId: streamIdOf(run), status: "error" }),
      ]).catch((error: unknown) => {
        logger.error("Could not end a removed chat run", { error });
      });
    }

    return result !== "running";
  };

  /**
   * Stops the run of a conversation, if any, and returns whether nothing runs any more, or
   * undefined when the registry is unreachable.
   */
  const stopConversation = async (userId: string, sessionId: string) => {
    try {
      const run = await runs.registry.get(userId, sessionId);

      return run ? await stopRun(run) : true;
    } catch (error) {
      logger.error("Could not stop a chat run", { error });

      return undefined;
    }
  };

  /**
   * Whether a resume of `streamId` may be served. While the conversation runs, only its current
   * run resumes. Otherwise the conversation must still exist, so a deleted chat is not replayed.
   */
  const canResume = async (userId: string, sessionId: string, streamId: string) => {
    if (!isStreamOf(streamId, userId, sessionId)) {
      return false;
    }

    const run = await runs.registry.get(userId, sessionId);

    return run
      ? streamIdOf(run) === streamId
      : (await loadMessages(getStore(), userId, sessionId)).length > 0;
  };

  return new Hono<{ Variables: AuthVariables }>()
    .use("/api/assistant/*", requireUser(auth))
    .use("/api/assistant", requireUser(auth))
    .get("/api/assistant", async (c) => {
      const userId = c.get("userId");

      const [stored, active] = await Promise.all([
        listConversations(getStore(), userId),
        readRuns(() => runs.registry.list(userId), []),
      ]);

      const storedIds = new Set(stored.map((conversation) => conversation.id));
      const runningIds = new Set(active.map((run) => run.sessionId));

      const unsaved = active.flatMap((run) =>
        storedIds.has(run.sessionId)
          ? []
          : [{ id: run.sessionId, title: run.title, updatedAt: run.startedAt, running: true }],
      );

      const conversations = [
        ...unsaved,
        ...stored.map((conversation) => ({
          ...conversation,
          running: runningIds.has(conversation.id),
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

        const [messages, read] = await Promise.all([
          loadMessages(getStore(), userId, sessionId),
          readRuns(async () => ({ run: await runs.registry.get(userId, sessionId) }), null),
        ]);

        const run = read?.run;

        if (run && (run.storedCount === null || run.storedCount === messages.length)) {
          messages.push({ role: "user", content: run.prompt });
        }

        return c.json(
          {
            messages,
            running: run !== undefined,
            runStatusKnown: read !== null,
            streamId: run ? streamIdOf(run) : null,
          },
          200,
        );
      },
    )
    .delete(
      "/api/assistant/conversations/:sessionId",
      validate("param", sessionParamsSchema),
      async (c) => {
        const userId = c.get("userId");
        const { sessionId } = c.req.valid("param");
        const stopped = await stopConversation(userId, sessionId);

        if (stopped === undefined) {
          return c.json({ error: UNAVAILABLE }, 503);
        }

        if (!stopped) {
          return c.json({ error: "This chat is still stopping. Try again in a moment." }, 409);
        }

        await deleteConversation(getStore(), userId, sessionId);

        return c.body(null, 204);
      },
    )
    .post(
      "/api/assistant/conversations/:sessionId/stop",
      validate("param", sessionParamsSchema),
      async (c) => {
        const stopped = await stopConversation(c.get("userId"), c.req.valid("param").sessionId);

        if (stopped === undefined) {
          return c.json({ error: UNAVAILABLE }, 503);
        }

        if (!stopped) {
          return c.json({ error: "The answer did not stop. Try again in a moment." }, 409);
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

        const userId = c.get("userId");
        const { sessionId } = c.req.valid("query");

        if (body.resume) {
          const { streamId } = body.resume;

          const allowed = await canResume(userId, sessionId, streamId).catch((error: unknown) => {
            logger.error("Could not check a chat resume", { error });

            return undefined;
          });

          if (allowed === undefined) {
            return c.json({ error: UNAVAILABLE }, 503);
          }

          if (!allowed) {
            return c.json({ error: "This answer cannot be resumed" }, 404);
          }

          return resumeClientStreamResponse({ ...body.resume, store: runs.streams });
        }

        const last = body.messages.at(-1);
        const text = last?.role === "user" ? textOf(last.content) : null;

        if (!last || text === null || !text.trim() || text.length > MAX_MESSAGE_LENGTH) {
          return c.json({ error: "Send a text message of at most 4000 characters" }, 400);
        }

        if (runs.local.closed()) {
          return c.json({ error: "The assistant is restarting. Try again in a moment." }, 503);
        }

        const { title, timezone } = chatMetadataSchema.safeParse(last.metadata ?? {}).data ?? {};

        const run: ChatRun = {
          id: randomUUID(),
          userId,
          sessionId,
          title: conversationTitle(title),
          prompt: text,
          startedAt: new Date().toISOString(),
          storedCount: null,
        };

        const started = await runs.local
          .starting(
            (async () => {
              if (!(await runs.registry.start(run))) {
                return false;
              }

              try {
                run.storedCount = (await loadMessages(getStore(), userId, sessionId)).length;
                await runs.registry.refresh(run);

                await startChatRun({ agent, stores: runs, memory: getStore(), logger }, run, {
                  messages: body.messages,
                  timezone,
                  session: scopeFor(userId, sessionId, title),
                });
              } catch (error) {
                await runs.registry.finish(run).catch((cleanupError: unknown) => {
                  logger.error("Could not release a chat run that failed to start", {
                    error: cleanupError,
                  });
                });

                throw error;
              }

              return true;
            })(),
          )
          .catch((error: unknown) => {
            logger.error("Could not start a chat run", { error });

            return undefined;
          });

        if (started === undefined) {
          return c.json({ error: UNAVAILABLE }, 503);
        }

        if (!started) {
          return c.json({ error: "This chat is already answering" }, 409);
        }

        return resumeClientStreamResponse({
          streamId: streamIdOf(run),
          after: 0,
          store: runs.streams,
        });
      },
    );
}
