import { randomUUID } from "node:crypto";

import { createMemoryResumableStreamStore } from "@anvia/server";
import type { ClientResumableEvent } from "@anvia/server";
import { runAgent } from "@leren/assistant-agent";
import {
  FAILED_NOTE,
  INTERRUPTED_NOTE,
  STOPPED_NOTE,
  createMemoryChatRunRegistry,
} from "@leren/chat-runs";
import { createFakeModel } from "@leren/agents/testing";
import type { FakeStep } from "@leren/agents/testing";
import { users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { eq } from "drizzle-orm";
import { createInMemoryEmailSender } from "@leren/email/testing";
import type { InMemoryEmailSender } from "@leren/email/testing";
import type { Logger } from "@leren/logger";
import { createNoopObserver } from "@leren/observability";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createAuth } from "../auth/service";
import type { Agent } from "./agent";
import { createLocalChatRuns } from "./run";
import { closeUnfinishedTurn, createMemoryStore, scopeFor } from "./service";
import type { ChatRunStores } from "./run";

const ORIGIN = "http://localhost:5173";

type StreamEvent = { type: string; delta?: string; status?: string };

const chatPath = (sessionId: string) => `/api/assistant/chat?sessionId=${sessionId}`;

const conversationPath = (sessionId: string) => `/api/assistant/conversations/${sessionId}`;

const userMessage = (text: string, title?: string) => ({
  type: "messages",
  messages: [{ role: "user", content: text, metadata: title ? { title } : undefined }],
});

function createSilentLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    child: () => logger,
  };

  return logger;
}

/** Reads the events of a framed JSONL chat response. */
async function readEvents(response: Response): Promise<StreamEvent[]> {
  const lines = (await response.text()).split("\n").filter(Boolean);

  return lines
    .map((line) => JSON.parse(line) as { type: string; event?: StreamEvent })
    .flatMap((frame) => (frame.type === "stream_event" && frame.event ? [frame.event] : []));
}

/**
 * Reads the id of the resumable stream from the first frame of a chat response, then disconnects
 * from it as a client that leaves the page does.
 */
async function readStreamIdAndLeave(response: Response): Promise<string> {
  if (!response.body) {
    throw new Error("The response has no body");
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";

  while (!text.includes("\n")) {
    const { value, done } = await reader.read();

    if (done) {
      break;
    }

    text += value;
  }

  await reader.cancel();

  const frame = JSON.parse(text.split("\n")[0] ?? "{}") as { streamId?: string };

  if (!frame.streamId) {
    throw new Error("The response did not start with a stream");
  }

  return frame.streamId;
}

/** Reads a framed JSONL chat response until its `run_end` event, without waiting for its end. */
async function readUntilRunEnd(response: Response): Promise<void> {
  if (!response.body) {
    throw new Error("The response has no body");
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";

  while (!text.includes('"type":"run_end"')) {
    const { value, done } = await reader.read();

    if (done) {
      throw new Error("The response ended without run_end");
    }

    text += value;
  }
}

function textOf(events: StreamEvent[]): string {
  return events.flatMap((event) => (event.type === "text_delta" ? [event.delta] : [])).join("");
}

/** An agent that runs the real Assistant Agent against a scripted model. */
function createScriptedAgent(steps: readonly FakeStep[]): Agent {
  const model = createFakeModel(steps);

  return (input) =>
    runAgent({
      instructions: "Help with rules.",
      model,
      observer: createNoopObserver(),
      messages: input.messages,
      memory: input.memory,
      abortSignal: input.abortSignal,
    });
}

const STOPPED = { role: "assistant", content: [{ type: "text", text: STOPPED_NOTE }] };

const INTERRUPTED = { role: "assistant", content: [{ type: "text", text: INTERRUPTED_NOTE }] };

/** A registry read that fails as it does while Redis is unreachable. */
function unreachable(): Promise<never> {
  return Promise.reject(new Error("Redis is down"));
}

/** The stores of the chat runs of one or more test API processes, kept in memory. */
function createChatRuns(): ChatRunStores {
  return {
    registry: createMemoryChatRunRegistry(),
    streams: createMemoryResumableStreamStore<ClientResumableEvent>(),
    local: createLocalChatRuns(),
  };
}

/** A promise that a test settles by calling `resolve`. */
function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  const handle: { resolve?: () => void } = {};

  const promise = new Promise<void>((resolve) => {
    handle.resolve = resolve;
  });

  return { promise, resolve: () => handle.resolve?.() };
}

/**
 * A scripted agent that waits until `release` is called before it starts, so a test can act while
 * the run is in progress. A cancelled run ends without answering.
 */
function createGatedAgent(steps: readonly FakeStep[]): { agent: Agent; release: () => void } {
  const scripted = createScriptedAgent(steps);
  const gate = createDeferred();

  return {
    agent: async function* (input) {
      input.abortSignal?.addEventListener("abort", gate.resolve);
      await gate.promise;

      if (!input.abortSignal?.aborted) {
        yield* scripted(input);
      }
    },
    release: gate.resolve,
  };
}

describe("assistant chat API", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let auth: ReturnType<typeof createAuth>;

  const buildApp = (
    agent?: Agent,
    logger: Logger = createSilentLogger(),
    chatRuns?: ChatRunStores,
  ) =>
    createApp({
      auth,
      db: database.db,
      logger,
      requestKnowledgeIndex: vi.fn(),
      assistant: agent,
      chatRuns,
      mcp: { secret: "an-mcp-test-secret-of-at-least-32-chars" },
    });

  type TestApp = ReturnType<typeof buildApp>;

  const send = (app: TestApp, path: string, body: unknown, cookie = "") =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    });

  const get = (app: TestApp, path: string, cookie: string) =>
    app.request(path, { headers: { cookie } });

  const signIn = async (app: TestApp, email: string) => {
    await send(app, "/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });

    const otp = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];
    const response = await send(app, "/api/auth/sign-in/email-otp", { email, otp });

    return response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    sender = createInMemoryEmailSender();

    auth = createAuth({
      db: database.db,
      emailSender: sender,
      logger: createSilentLogger(),
      secret: "test-secret-test-secret-test-secret-1234",
      baseURL: "http://localhost:3000",
      trustedOrigins: [ORIGIN],
    });
  });

  afterAll(async () => {
    await database.drop();
  });

  it("requires a session", async () => {
    const app = buildApp();

    expect((await app.request("/api/assistant")).status).toBe(401);
    expect((await send(app, chatPath(randomUUID()), userMessage("Hi"))).status).toBe(401);
  });

  it("reports the assistant as unavailable without an agent", async () => {
    const app = buildApp();
    const cookie = await signIn(app, "off@example.com");

    expect(await (await get(app, "/api/assistant", cookie)).json()).toEqual({
      available: false,
      conversations: [],
    });
    expect((await send(app, chatPath(randomUUID()), userMessage("Hi"), cookie)).status).toBe(503);
  });

  it("rejects a request that is not a chat message", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello" }]));
    const cookie = await signIn(app, "invalid@example.com");
    const path = chatPath(randomUUID());
    const fromAssistant = { type: "messages", messages: [{ role: "assistant", content: "Hi" }] };

    expect((await send(app, "/api/assistant/chat", userMessage("Hi"), cookie)).status).toBe(400);
    expect((await send(app, path, { nonsense: true }, cookie)).status).toBe(400);
    expect((await send(app, path, fromAssistant, cookie)).status).toBe(400);
    expect((await send(app, path, userMessage("x".repeat(4001)), cookie)).status).toBe(400);
  });

  it("rejects an oversized request body and a second run on a busy chat", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello" }, { text: "Again" }]));
    const cookie = await signIn(app, "limits@example.com");
    const sessionId = randomUUID();
    const huge = userMessage("x".repeat(300_000));

    expect((await send(app, chatPath(sessionId), huge, cookie)).status).toBe(413);

    const first = await send(app, chatPath(sessionId), userMessage("Hi"), cookie);
    const second = await send(app, chatPath(sessionId), userMessage("Hi again"), cookie);

    expect(second.status).toBe(409);

    await readEvents(first);

    expect((await send(app, chatPath(sessionId), userMessage("Hi again"), cookie)).status).toBe(
      200,
    );
  });

  it("logs a run that fails after the response has started", async () => {
    const logger = createSilentLogger();
    const failure = new Error("The MCP server is unreachable");

    const app = buildApp(async function* () {
      yield* [];

      throw failure;
    }, logger);

    const cookie = await signIn(app, "failing@example.com");
    const response = await send(app, chatPath(randomUUID()), userMessage("Hi"), cookie);

    expect(response.status).toBe(200);

    await response.text();

    expect(logger.error).toHaveBeenCalledWith("The assistant run failed", { error: failure });
  });

  it("warns when an answer is cut off at its output token limit", async () => {
    const logger = createSilentLogger();

    const app = buildApp(
      createScriptedAgent([{ text: "Your playbooks are", truncated: true }]),
      logger,
    );

    const cookie = await signIn(app, "truncated@example.com");
    const response = await send(app, chatPath(randomUUID()), userMessage("Hi"), cookie);

    await response.text();

    expect(logger.warn).toHaveBeenCalledWith(
      "An answer of the assistant was cut off at its output token limit",
    );
  });

  it("answers a message and keeps the conversation as history", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello there" }, { text: "Again" }]));
    const cookie = await signIn(app, "chat@example.com");
    const sessionId = randomUUID();

    const first = await readEvents(
      await send(app, chatPath(sessionId), userMessage("Hi", "Greeting"), cookie),
    );

    expect(textOf(first)).toBe("Hello there");
    expect(first.at(-1)).toMatchObject({ type: "run_end", status: "completed" });

    const history = [
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello there" },
      { role: "user", content: "And again", metadata: { title: "Greeting" } },
    ];

    const second = await send(
      app,
      chatPath(sessionId),
      { type: "messages", messages: history },
      cookie,
    );

    expect(textOf(await readEvents(second))).toBe("Again");

    const stored = await (await get(app, conversationPath(sessionId), cookie)).json();

    expect(stored.messages.map((message: { role: string }) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);

    const list = await (await get(app, "/api/assistant", cookie)).json();

    expect(list.conversations).toEqual([
      { id: sessionId, title: "Greeting", updatedAt: expect.any(String), running: false },
    ]);
  });

  it("finishes and saves a run after the client disconnects", async () => {
    const { agent, release } = createGatedAgent([{ text: "Done" }]);
    const app = buildApp(agent);
    const cookie = await signIn(app, "disconnect@example.com");
    const sessionId = randomUUID();

    const response = await send(app, chatPath(sessionId), userMessage("Hi"), cookie);

    await response.body?.cancel();
    release();

    await vi.waitFor(async () => {
      const stored = await (await get(app, conversationPath(sessionId), cookie)).json();

      expect(stored).toMatchObject({ running: false });
      expect(stored.messages).toMatchObject([
        { role: "user", content: "Hi" },
        { role: "assistant" },
      ]);
    });
  });

  it("reports a run in progress with its prompt until the run saves it", async () => {
    const { agent, release } = createGatedAgent([{ text: "Done" }]);
    const app = buildApp(agent);
    const cookie = await signIn(app, "in-progress@example.com");
    const sessionId = randomUUID();

    const response = await send(app, chatPath(sessionId), userMessage("Hi", "Greeting"), cookie);

    expect(await (await get(app, conversationPath(sessionId), cookie)).json()).toEqual({
      messages: [{ role: "user", content: "Hi" }],
      running: true,
      streamId: expect.any(String),
      runStatusKnown: true,
    });
    expect((await (await get(app, "/api/assistant", cookie)).json()).conversations).toEqual([
      { id: sessionId, title: "Greeting", updatedAt: expect.any(String), running: true },
    ]);

    release();
    await readEvents(response);

    const stored = await (await get(app, conversationPath(sessionId), cookie)).json();

    expect(stored.running).toBe(false);
    expect(stored.messages.map((message: { role: string }) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect((await (await get(app, "/api/assistant", cookie)).json()).conversations).toEqual([
      { id: sessionId, title: "Greeting", updatedAt: expect.any(String), running: false },
    ]);
  });

  it("reports the chat as idle once its answer is saved, while the run still cleans up", async () => {
    const scripted = createScriptedAgent([{ text: "Done" }]);
    const cleanup = createDeferred();

    const app = buildApp(async function* (input) {
      try {
        yield* scripted(input);
      } finally {
        await cleanup.promise;
      }
    });

    const cookie = await signIn(app, "cleanup@example.com");
    const sessionId = randomUUID();
    const response = await send(app, chatPath(sessionId), userMessage("Hi"), cookie);

    await readUntilRunEnd(response);

    const stored = await (await get(app, conversationPath(sessionId), cookie)).json();

    expect(stored.running).toBe(false);
    expect(stored.messages).toHaveLength(2);

    cleanup.resolve();
  });

  it("passes a known browser timezone to the run and drops an unknown one", async () => {
    const timezones: (string | undefined)[] = [];
    const scripted = createScriptedAgent([{ text: "One" }, { text: "Two" }]);

    const app = buildApp((input) => {
      timezones.push(input.timezone);

      return scripted(input);
    });

    const cookie = await signIn(app, "timezone@example.com");

    for (const timezone of ["Asia/Jakarta", "Not/AZone"]) {
      const body = {
        type: "messages",
        messages: [{ role: "user", content: "Hi", metadata: { title: "Hours", timezone } }],
      };

      await readEvents(await send(app, chatPath(randomUUID()), body, cookie));
    }

    expect(timezones).toEqual(["Asia/Jakarta", undefined]);
  });

  it("reports a failed run without exposing the error and notes that it failed", async () => {
    const app = buildApp(createScriptedAgent([]));
    const cookie = await signIn(app, "broken@example.com");
    const sessionId = randomUUID();

    const events = await readEvents(
      await send(app, chatPath(sessionId), userMessage("Hi"), cookie),
    );

    expect(events.at(-1)).toMatchObject({ type: "run_end", status: "error" });
    expect(JSON.stringify(events)).not.toContain("no scripted step");

    await vi.waitFor(async () => {
      expect((await (await get(app, conversationPath(sessionId), cookie)).json()).messages).toEqual(
        [
          { role: "user", content: "Hi" },
          { role: "assistant", content: [{ type: "text", text: FAILED_NOTE }] },
        ],
      );
    });
  });

  it("keeps conversations private to their user", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello" }, { text: "Hi other" }]));
    const owner = await signIn(app, "owner@example.com");
    const other = await signIn(app, "other@example.com");
    const sessionId = randomUUID();

    await readEvents(await send(app, chatPath(sessionId), userMessage("Secret plan"), owner));

    expect(await (await get(app, conversationPath(sessionId), other)).json()).toEqual({
      messages: [],
      running: false,
      streamId: null,
      runStatusKnown: true,
    });
    expect((await (await get(app, "/api/assistant", other)).json()).conversations).toEqual([]);

    await readEvents(await send(app, chatPath(sessionId), userMessage("Hello"), other));

    const stored = await (await get(app, conversationPath(sessionId), other)).json();

    expect(JSON.stringify(stored)).not.toContain("Secret plan");

    await app.request(conversationPath(sessionId), {
      method: "DELETE",
      headers: { cookie: other },
    });

    expect((await get(app, conversationPath(sessionId), owner)).status).toBe(200);
  });

  it("stops a running chat for its owner only and keeps the question", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);
    const app = buildApp(agent);
    const cookie = await signIn(app, "stopper@example.com");
    const other = await signIn(app, "not-the-owner@example.com");
    const sessionId = randomUUID();
    const stopPath = `${conversationPath(sessionId)}/stop`;

    const response = await send(app, chatPath(sessionId), userMessage("Hi", "Greeting"), cookie);

    expect((await send(app, stopPath, {}, other)).status).toBe(204);
    expect((await (await get(app, conversationPath(sessionId), cookie)).json()).running).toBe(true);

    expect((await send(app, stopPath, {}, cookie)).status).toBe(204);
    expect((await readEvents(response)).at(-1)).toMatchObject({ type: "run_end" });
    expect((await send(app, stopPath, {}, cookie)).status).toBe(204);

    expect(await (await get(app, conversationPath(sessionId), cookie)).json()).toMatchObject({
      messages: [{ role: "user", content: "Hi" }, STOPPED],
      running: false,
    });
    expect((await (await get(app, "/api/assistant", cookie)).json()).conversations).toEqual([
      { id: sessionId, title: "Greeting", updatedAt: expect.any(String), running: false },
    ]);
  });

  it("keeps a conversation deleted when it is stopped and deleted at the same time", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);
    const app = buildApp(agent);
    const cookie = await signIn(app, "stop-and-delete@example.com");
    const sessionId = randomUUID();

    const response = await send(app, chatPath(sessionId), userMessage("Hi"), cookie);

    await response.body?.cancel();

    const [stopped, deleted] = await Promise.all([
      send(app, `${conversationPath(sessionId)}/stop`, {}, cookie),
      app.request(conversationPath(sessionId), { method: "DELETE", headers: { cookie } }),
    ]);

    expect([stopped.status, deleted.status]).toEqual([204, 204]);
    expect(await (await get(app, conversationPath(sessionId), cookie)).json()).toEqual({
      messages: [],
      running: false,
      streamId: null,
      runStatusKnown: true,
    });
    expect((await (await get(app, "/api/assistant", cookie)).json()).conversations).toEqual([]);
  });

  it("resumes an answer after the client disconnected, from its last event", async () => {
    const { agent, release } = createGatedAgent([{ text: "Done" }]);
    const app = buildApp(agent);
    const cookie = await signIn(app, "resumer@example.com");
    const sessionId = randomUUID();

    const streamId = await readStreamIdAndLeave(
      await send(app, chatPath(sessionId), userMessage("Hi"), cookie),
    );

    release();

    const resumed = await send(
      app,
      chatPath(sessionId),
      { ...userMessage("Hi"), resume: { streamId, after: 0 } },
      cookie,
    );

    const events = await readEvents(resumed);

    expect(textOf(events)).toBe("Done");
    expect(events.at(-1)).toMatchObject({ type: "run_end", status: "completed" });
  });

  it("refuses to resume the answer of another conversation", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello" }]));
    const owner = await signIn(app, "stream-owner@example.com");
    const other = await signIn(app, "stream-other@example.com");
    const sessionId = randomUUID();

    const streamId = await readStreamIdAndLeave(
      await send(app, chatPath(sessionId), userMessage("Hi"), owner),
    );

    const resume = { ...userMessage("Hi"), resume: { streamId, after: 0 } };

    expect((await send(app, chatPath(sessionId), resume, other)).status).toBe(404);
    expect((await send(app, chatPath(randomUUID()), resume, owner)).status).toBe(404);
  });

  it("lets another API process see and stop a run through the shared stores", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);

    const chatRuns = createChatRuns();

    const owner = buildApp(agent, createSilentLogger(), chatRuns);
    const other = buildApp(agent, createSilentLogger(), chatRuns);
    const cookie = await signIn(owner, "two-processes@example.com");
    const sessionId = randomUUID();

    const response = await send(owner, chatPath(sessionId), userMessage("Hi"), cookie);

    expect((await (await get(other, conversationPath(sessionId), cookie)).json()).running).toBe(
      true,
    );
    expect((await send(other, chatPath(sessionId), userMessage("Again"), cookie)).status).toBe(409);

    expect((await send(other, `${conversationPath(sessionId)}/stop`, {}, cookie)).status).toBe(204);
    expect((await readEvents(response)).at(-1)).toMatchObject({ type: "run_end" });
    expect(await (await get(owner, conversationPath(sessionId), cookie)).json()).toMatchObject({
      messages: [{ role: "user", content: "Hi" }, STOPPED],
      running: false,
    });
  });

  it("finishes and saves an answer whose events cannot be written", async () => {
    const chatRuns = createChatRuns();
    const logger = createSilentLogger();

    chatRuns.streams = {
      ...chatRuns.streams,
      append: () => Promise.reject(new Error("Redis is slow")),
    };

    const app = buildApp(createScriptedAgent([{ text: "Done" }]), logger, chatRuns);
    const cookie = await signIn(app, "lost-events@example.com");
    const sessionId = randomUUID();

    await (await send(app, chatPath(sessionId), userMessage("Hi"), cookie)).text();

    await vi.waitFor(async () => {
      expect(
        (await (await get(app, conversationPath(sessionId), cookie)).json()).messages,
      ).toMatchObject([{ role: "user" }, { role: "assistant" }]);
    });
    expect(logger.error).toHaveBeenCalledWith(
      "Could not write an event of the assistant run",
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });

  it("keeps a conversation that is still stopping when it is deleted", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);
    const chatRuns = createChatRuns();

    chatRuns.registry = { ...chatRuns.registry, stop: async () => "running" as const };

    const app = buildApp(agent, createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "slow-stop@example.com");
    const sessionId = randomUUID();

    await readStreamIdAndLeave(await send(app, chatPath(sessionId), userMessage("Hi"), cookie));

    const deleted = await app.request(conversationPath(sessionId), {
      method: "DELETE",
      headers: { cookie },
    });

    expect(deleted.status).toBe(409);
    expect((await (await get(app, conversationPath(sessionId), cookie)).json()).running).toBe(true);
  });

  it("says so when a run does not stop in time", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);
    const chatRuns = createChatRuns();

    chatRuns.registry = { ...chatRuns.registry, stop: async () => "running" as const };

    const app = buildApp(agent, createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "stuck-stop@example.com");
    const sessionId = randomUUID();

    await readStreamIdAndLeave(await send(app, chatPath(sessionId), userMessage("Hi"), cookie));

    expect((await send(app, `${conversationPath(sessionId)}/stop`, {}, cookie)).status).toBe(409);
  });

  it("ends the stream of a run that a stop removed because its owner is gone", async () => {
    const { agent } = createGatedAgent([{ text: "Never" }]);
    const chatRuns = createChatRuns();
    const { registry } = chatRuns;

    chatRuns.registry = {
      ...registry,
      watchStop: () => () => undefined,
      stop: async (run) => {
        await registry.finish(run);

        return "removed" as const;
      },
    };

    const app = buildApp(agent, createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "gone-owner@example.com");
    const sessionId = randomUUID();

    const streamId = await readStreamIdAndLeave(
      await send(app, chatPath(sessionId), userMessage("Hi"), cookie),
    );

    expect((await send(app, `${conversationPath(sessionId)}/stop`, {}, cookie)).status).toBe(204);

    const status = await chatRuns.streams.status({ streamId });

    expect(status.status).toBe("error");
    expect((await (await get(app, conversationPath(sessionId), cookie)).json()).messages).toEqual([
      { role: "user", content: "Hi" },
      STOPPED,
    ]);
  });

  it("adds no stopped note to a conversation whose answer was already saved", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Done" }]));
    const cookie = await signIn(app, "late-stop@example.com");
    const sessionId = randomUUID();

    await (await send(app, chatPath(sessionId), userMessage("Hi"), cookie)).text();

    const [{ id: userId } = { id: "" }] = await database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "late-stop@example.com"));

    await closeUnfinishedTurn(
      createMemoryStore(database.db),
      scopeFor(userId, sessionId),
      { id: randomUUID(), prompt: "Hi", storedCount: 0 },
      STOPPED_NOTE,
    );

    expect(
      (await (await get(app, conversationPath(sessionId), cookie)).json()).messages,
    ).toHaveLength(2);
  });

  it("says the assistant is unavailable when a run cannot be registered", async () => {
    const chatRuns = createChatRuns();

    chatRuns.registry = { ...chatRuns.registry, start: unreachable };

    const app = buildApp(createScriptedAgent([{ text: "Hello" }]), createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "redis-down-send@example.com");

    expect((await send(app, chatPath(randomUUID()), userMessage("Hi"), cookie)).status).toBe(503);
  });

  it("starts no run while the process shuts down", async () => {
    const chatRuns = createChatRuns();
    const app = buildApp(createScriptedAgent([{ text: "Hello" }]), createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "closing@example.com");

    await chatRuns.local.stopAll();

    expect((await send(app, chatPath(randomUUID()), userMessage("Hi"), cookie)).status).toBe(503);
  });

  it("resumes only the current run of a conversation that is answering", async () => {
    const first = createGatedAgent([{ text: "First" }]);
    const second = createGatedAgent([{ text: "Second" }]);
    const agents = [first.agent, second.agent];
    const app = buildApp((input) => (agents.shift() ?? second.agent)(input));
    const cookie = await signIn(app, "old-stream@example.com");
    const sessionId = randomUUID();

    const oldStreamId = await readStreamIdAndLeave(
      await send(app, chatPath(sessionId), userMessage("Hi"), cookie),
    );

    first.release();

    await vi.waitFor(async () => {
      expect((await (await get(app, conversationPath(sessionId), cookie)).json()).running).toBe(
        false,
      );
    });
    await readStreamIdAndLeave(await send(app, chatPath(sessionId), userMessage("Again"), cookie));

    const resumed = await send(
      app,
      chatPath(sessionId),
      { ...userMessage("Hi"), resume: { streamId: oldStreamId, after: 0 } },
      cookie,
    );

    expect(resumed.status).toBe(404);
  });

  it("loads saved conversations while the run registry is unreachable", async () => {
    const chatRuns = createChatRuns();
    const app = buildApp(createScriptedAgent([{ text: "Hello" }]), createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "redis-down@example.com");
    const sessionId = randomUUID();

    await (await send(app, chatPath(sessionId), userMessage("Hi"), cookie)).text();

    chatRuns.registry = { ...chatRuns.registry, get: unreachable, list: unreachable };

    const conversation = await get(app, conversationPath(sessionId), cookie);
    const history = await get(app, "/api/assistant", cookie);

    expect(conversation.status).toBe(200);
    expect(await conversation.json()).toMatchObject({ running: false, runStatusKnown: false });
    expect((await history.json()).conversations).toHaveLength(1);
  });

  it("says the assistant is unavailable when a stop or a delete cannot reach the registry", async () => {
    const chatRuns = createChatRuns();

    chatRuns.registry = { ...chatRuns.registry, get: unreachable };

    const app = buildApp(createScriptedAgent([{ text: "Hello" }]), createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "redis-down-stop@example.com");
    const sessionId = randomUUID();

    const stopped = await send(app, `${conversationPath(sessionId)}/stop`, {}, cookie);

    const deleted = await app.request(conversationPath(sessionId), {
      method: "DELETE",
      headers: { cookie },
    });

    expect([stopped.status, deleted.status]).toEqual([503, 503]);
  });

  it("refuses to resume the answer of a deleted conversation", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello" }]));
    const cookie = await signIn(app, "resume-deleted@example.com");
    const sessionId = randomUUID();
    const response = await send(app, chatPath(sessionId), userMessage("Hi"), cookie);
    const [frame] = (await response.text()).split("\n");
    const { streamId } = JSON.parse(frame ?? "{}") as { streamId: string };

    await app.request(conversationPath(sessionId), { method: "DELETE", headers: { cookie } });

    const resumed = await send(
      app,
      chatPath(sessionId),
      { ...userMessage("Hi"), resume: { streamId, after: 0 } },
      cookie,
    );

    expect(resumed.status).toBe(404);
  });

  it("stops the runs of the process on shutdown and marks them as interrupted", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);
    const chatRuns = createChatRuns();
    const app = buildApp(agent, createSilentLogger(), chatRuns);
    const cookie = await signIn(app, "shutdown@example.com");
    const sessionId = randomUUID();

    await readStreamIdAndLeave(await send(app, chatPath(sessionId), userMessage("Hi"), cookie));
    await chatRuns.local.stopAll();

    expect(await (await get(app, conversationPath(sessionId), cookie)).json()).toMatchObject({
      messages: [{ role: "user", content: "Hi" }, INTERRUPTED],
      running: false,
    });
  });

  it("cancels the run of a conversation that is deleted while it answers", async () => {
    const { agent } = createGatedAgent([{ text: "Too late" }]);
    const app = buildApp(agent);
    const cookie = await signIn(app, "delete-running@example.com");
    const sessionId = randomUUID();

    const response = await send(app, chatPath(sessionId), userMessage("Hi"), cookie);

    await response.body?.cancel();

    const deleted = await app.request(conversationPath(sessionId), {
      method: "DELETE",
      headers: { cookie },
    });

    expect(deleted.status).toBe(204);
    expect(await (await get(app, conversationPath(sessionId), cookie)).json()).toEqual({
      messages: [],
      running: false,
      streamId: null,
      runStatusKnown: true,
    });
    expect((await (await get(app, "/api/assistant", cookie)).json()).conversations).toEqual([]);
  });

  it("deletes a conversation with its history", async () => {
    const app = buildApp(createScriptedAgent([{ text: "Hello" }]));
    const cookie = await signIn(app, "deleter@example.com");
    const sessionId = randomUUID();

    await readEvents(await send(app, chatPath(sessionId), userMessage("Hi"), cookie));

    const deleted = await app.request(conversationPath(sessionId), {
      method: "DELETE",
      headers: { cookie },
    });

    expect(deleted.status).toBe(204);
    expect(await (await get(app, conversationPath(sessionId), cookie)).json()).toEqual({
      messages: [],
      running: false,
      streamId: null,
      runStatusKnown: true,
    });
    expect((await (await get(app, "/api/assistant", cookie)).json()).conversations).toEqual([]);
  });
});
