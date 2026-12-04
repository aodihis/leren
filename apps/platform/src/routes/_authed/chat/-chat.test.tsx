import { agentToClientStream } from "@anvia/client";
import { Agent } from "@anvia/core";
import {
  createClientStreamResponse,
  createMemoryResumableStreamStore,
  resumeClientStreamResponse,
} from "@anvia/server";
import type { ClientResumableEvent } from "@anvia/server";
import { createFakeModel } from "@leren/agents/testing";
import { STOPPED_NOTE } from "@leren/chat-runs/notes";
import type { FakeStep } from "@leren/agents/testing";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authClient = vi.hoisted(() => ({ getSession: vi.fn() }));

const assistantApi = vi.hoisted(() => ({
  $get: vi.fn(),
  conversations: { ":sessionId": { $get: vi.fn(), $delete: vi.fn(), stop: { $post: vi.fn() } } },
}));

vi.mock("../../../modules/auth/auth-client", () => ({ authClient }));

vi.mock("../../../modules/api/api-client", () => ({ api: { api: { assistant: assistantApi } } }));

import { renderApp } from "../../../testing";

const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_ID = "44444444-4444-4444-8444-444444444444";

const history = [
  { id: SESSION_ID, title: "Vacation rules", updatedAt: "2026-11-21", running: false },
  { id: OTHER_ID, title: "Launch dates", updatedAt: "2026-11-20", running: false },
];

/**
 * Stands in for the API's chat endpoint: it runs a real agent over a scripted model and answers
 * with a real Anvia client stream, so the page is tested against the actual protocol.
 */
function stubChatEndpoint(steps: readonly FakeStep[]) {
  const agent = new Agent({
    id: "assistant",
    model: createFakeModel(steps),
    instructions: "Help.",
    maxTurns: 5,
  });

  const fetchStub = vi.fn(async (_url: string, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body));
    const { content } = messages.at(-1);

    const prompt: string = Array.isArray(content)
      ? content.map((part: { text: string }) => part.text).join("")
      : content;

    return createClientStreamResponse({
      events: agentToClientStream({ events: agent.stream({ prompt }) }),
    });
  });

  vi.stubGlobal("fetch", fetchStub);

  return fetchStub;
}

/** Agent events that never arrive, for an answer that is still being written. */
async function* endless(): AsyncGenerator<never> {
  yield* [];
  await new Promise<never>(() => {});
}

describe("chat page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    assistantApi.$get.mockImplementation(async () =>
      Response.json({ available: true, conversations: history }),
    );
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({ messages: [], running: false, runStatusKnown: true }),
    );
    authClient.getSession.mockResolvedValue({
      data: {
        user: { id: "u1", name: "Ada Lovelace", firstName: "Ada", email: "ada@example.com" },
      },
      error: null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts a new chat at an address of its own, with a welcome screen", async () => {
    const router = await renderApp("/chat");

    expect(router.state.location.pathname).toMatch(/^\/chat\/[\w-]{36}$/);
    expect(await screen.findByRole("heading", { name: "Hello, Ada" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a playbook" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "New chat" })).toBeTruthy();
  });

  it("lists the history under the menu and marks the open chat", async () => {
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({
        messages: [{ role: "user", content: "Which rules exist?" }],
        running: false,
        runStatusKnown: true,
      }),
    );

    await renderApp(`/chat/${SESSION_ID}`);

    const chats = await screen.findByRole("region", { name: "Chats" });
    const open = within(chats).getByRole("link", { name: "Vacation rules" });

    expect(within(chats).getByRole("link", { name: "Launch dates" })).toBeTruthy();
    expect(open.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "New chat" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "Playbooks" }).getAttribute("aria-current")).toBeNull();
    expect(await screen.findByText("Which rules exist?")).toBeTruthy();
  });

  it("streams an answer, sends the title and the timezone, and refreshes the history when the run ends", async () => {
    const user = userEvent.setup();
    const fetchStub = stubChatEndpoint([{ text: "Hi there" }]);
    const router = await renderApp("/chat");
    const sessionId = router.state.location.pathname.split("/").at(-1);
    const loadsBefore = assistantApi.$get.mock.calls.length;

    await user.type(await screen.findByLabelText("Message"), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Hi there")).toBeTruthy();
    expect(String(fetchStub.mock.calls[0][0])).toBe(`/api/assistant/chat?sessionId=${sessionId}`);
    expect(JSON.parse(String(fetchStub.mock.calls[0][1].body)).messages.at(-1).metadata).toEqual({
      title: "Hello",
      timezone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    expect(assistantApi.$get.mock.calls.length).toBeGreaterThan(loadsBefore);
    expect(screen.queryByRole("heading", { name: /Hello, Ada/ })).toBeNull();
  });

  it("sends a starter card as the first message", async () => {
    const user = userEvent.setup();
    const fetchStub = stubChatEndpoint([{ text: "You have no playbooks yet." }]);

    await renderApp("/chat");
    await user.click(await screen.findByRole("button", { name: "See my playbooks" }));

    expect(await screen.findByText("You have no playbooks yet.")).toBeTruthy();
    expect(JSON.parse(String(fetchStub.mock.calls[0][1].body)).messages.at(-1).content).toEqual([
      { type: "text", text: "Which playbooks do I have?" },
    ]);
  });

  it("deletes a chat from the history and starts a new one when it was open", async () => {
    const user = userEvent.setup();

    assistantApi.conversations[":sessionId"].$delete.mockImplementation(async () => {
      assistantApi.$get.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));

        return Response.json({ available: true, conversations: [history[1]] });
      });

      return new Response(null, { status: 204 });
    });

    const router = await renderApp(`/chat/${SESSION_ID}`);

    await user.click(await screen.findByRole("button", { name: "Delete chat Vacation rules" }));

    expect(assistantApi.conversations[":sessionId"].$delete).toHaveBeenCalledWith({
      param: { sessionId: SESSION_ID },
    });
    await vi.waitFor(() => expect(router.state.location.pathname).not.toBe(`/chat/${SESSION_ID}`));
    expect(router.state.location.pathname).toMatch(/^\/chat\/[\w-]{36}$/);
    await vi.waitFor(() =>
      expect(screen.queryByRole("button", { name: "Delete chat Vacation rules" })).toBeNull(),
    );
  });

  it("shows a chat that is still answering on the server, then its answer when the run ends", async () => {
    const question = { role: "user", content: "Which rules exist?" };
    let finished = false;

    assistantApi.$get.mockImplementation(async () => {
      const running = assistantApi.$get.mock.calls.length === 1;

      finished = !running;

      return Response.json({
        available: true,
        conversations: [
          { ...history[0], running },
          { ...history[1], running: false },
        ],
      });
    });
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json(
        finished
          ? {
              messages: [question, { role: "assistant", content: "There are two." }],
              running: false,
              runStatusKnown: true,
            }
          : { messages: [question], running: true, runStatusKnown: true },
      ),
    );

    await renderApp(`/chat/${SESSION_ID}`);

    expect(await screen.findByText("Which rules exist?")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("The assistant is working…");
    expect(
      within(screen.getByRole("region", { name: "Chats" })).getByLabelText("Answering"),
    ).toBeTruthy();

    expect(await screen.findByText("There are two.", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByLabelText("Answering")).toBeNull();
    expect(screen.getAllByText("Which rules exist?")).toHaveLength(1);
  });

  it("keeps checking after a reload that still lists the chat as running", async () => {
    const question = { role: "user", content: "Which rules exist?" };
    const runningOnCall = new Set([1, 3]);

    assistantApi.$get.mockImplementation(async () => {
      const running = runningOnCall.has(assistantApi.$get.mock.calls.length);

      return Response.json({
        available: true,
        conversations: [
          { ...history[0], running },
          { ...history[1], running: false },
        ],
      });
    });
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json(
        assistantApi.$get.mock.calls.length >= 4
          ? {
              messages: [question, { role: "assistant", content: "There are two." }],
              running: false,
              runStatusKnown: true,
            }
          : { messages: [question], running: true, runStatusKnown: true },
      ),
    );

    await renderApp(`/chat/${SESSION_ID}`);

    expect(await screen.findByText("There are two.", {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  }, 15000);

  it("shows the answer of a running chat that the history does not list as running", async () => {
    const question = { role: "user", content: "Which rules exist?" };
    const conversation = assistantApi.conversations[":sessionId"].$get;

    conversation.mockImplementation(async () =>
      Response.json(
        conversation.mock.calls.length === 1
          ? { messages: [question], running: true, runStatusKnown: true }
          : {
              messages: [question, { role: "assistant", content: "There are two." }],
              running: false,
              runStatusKnown: true,
            },
      ),
    );

    await renderApp(`/chat/${SESSION_ID}`);

    expect(await screen.findByRole("status")).toBeTruthy();
    expect(await screen.findByText("There are two.", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps a reply that is streaming when the route reloads and reports the chat as running", async () => {
    const user = userEvent.setup();
    const respond = stubChatEndpoint([{ text: "Hi there" }]);
    const gate: { open?: () => void } = {};

    const opened = new Promise<void>((resolve) => {
      gate.open = resolve;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        await opened;

        return respond(url, init);
      }),
    );

    const router = await renderApp(`/chat/${SESSION_ID}`);

    await user.type(await screen.findByLabelText("Message"), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("status");

    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({
        messages: [{ role: "user", content: "Hello" }],
        running: true,
        runStatusKnown: true,
      }),
    );
    await router.invalidate();
    gate.open?.();

    expect(await screen.findByText("Hi there")).toBeTruthy();
  });

  it("turns Send into Stop while answering and stops the run on the server", async () => {
    const user = userEvent.setup();
    const stop = assistantApi.conversations[":sessionId"].stop.$post;

    stop.mockImplementation(async () => {
      assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
        Response.json({
          messages: [
            { role: "user", content: "Hello" },
            { role: "assistant", content: STOPPED_NOTE },
          ],
          running: false,
          runStatusKnown: true,
          streamId: null,
        }),
      );

      return new Response(null, { status: 204 });
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createClientStreamResponse({
          events: agentToClientStream({ events: endless() }),
        }),
      ),
    );

    await renderApp(`/chat/${SESSION_ID}`);
    await user.type(await screen.findByLabelText("Message"), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();

    const loadsBefore = assistantApi.$get.mock.calls.length;

    await user.click(await screen.findByRole("button", { name: "Stop" }));

    expect(stop).toHaveBeenCalledExactlyOnceWith({ param: { sessionId: SESSION_ID } });
    expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
    expect(await screen.findByText(STOPPED_NOTE)).toBeTruthy();
    expect(screen.getByText("Hello")).toBeTruthy();
    expect(screen.queryByText(/could not finish/)).toBeNull();
    await vi.waitFor(() =>
      expect(assistantApi.$get.mock.calls.length).toBeGreaterThan(loadsBefore),
    );
  });

  it("stops a run that is answering on the server and shows the saved question", async () => {
    const user = userEvent.setup();
    const question = { role: "user", content: "Which rules exist?" };
    const stop = assistantApi.conversations[":sessionId"].stop.$post;
    let stopped = false;

    stop.mockImplementation(async () => {
      stopped = true;

      return new Response(null, { status: 204 });
    });
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({ messages: [question], running: !stopped, runStatusKnown: true }),
    );

    await renderApp(`/chat/${SESSION_ID}`);
    await user.click(await screen.findByRole("button", { name: "Stop" }));

    expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getAllByText("Which rules exist?")).toHaveLength(1);
  });

  it("shows the saved answer when a stop arrives after the answer was saved", async () => {
    const user = userEvent.setup();
    const conversation = assistantApi.conversations[":sessionId"].$get;

    assistantApi.conversations[":sessionId"].stop.$post.mockImplementation(async () => {
      conversation.mockImplementation(async () =>
        Response.json({
          messages: [
            { role: "user", content: "Hello" },
            { role: "assistant", content: "Hi there" },
          ],
          running: false,
          runStatusKnown: true,
        }),
      );

      return new Response(null, { status: 204 });
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createClientStreamResponse({ events: agentToClientStream({ events: endless() }) }),
      ),
    );

    await renderApp(`/chat/${SESSION_ID}`);
    await user.type(await screen.findByLabelText("Message"), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.click(await screen.findByRole("button", { name: "Stop" }));

    expect(await screen.findByText("Hi there")).toBeTruthy();
    expect(screen.getAllByText("Hello")).toHaveLength(1);
  });

  it("resumes the live answer when the user comes back to a chat that is still answering", async () => {
    const user = userEvent.setup();
    const store = createMemoryResumableStreamStore<ClientResumableEvent>();

    const agent = new Agent({
      id: "assistant",
      model: createFakeModel([{ text: "Hi there" }]),
      instructions: "Help.",
      maxTurns: 5,
    });

    const gate: { open?: () => void } = {};

    const opened = new Promise<void>((resolve) => {
      gate.open = resolve;
    });

    const requests: { resume?: { streamId: string; after: number } }[] = [];

    async function* answerAfterGate() {
      await opened;

      yield* agent.stream({ prompt: "Hello" });
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));

        requests.push(body);

        return body.resume
          ? resumeClientStreamResponse({ ...body.resume, store })
          : createClientStreamResponse({
              events: agentToClientStream({ events: answerAfterGate() }),
              resumable: { streamId: "stream-1", store },
            });
      }),
    );

    const router = await renderApp(`/chat/${SESSION_ID}`);

    await user.type(await screen.findByLabelText("Message"), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });

    await router.navigate({ to: "/chat/$sessionId", params: { sessionId: OTHER_ID } });
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({
        messages: [{ role: "user", content: "Hello" }],
        running: true,
        runStatusKnown: true,
        streamId: "stream-1",
      }),
    );
    await router.navigate({ to: "/chat/$sessionId", params: { sessionId: SESSION_ID } });

    await vi.waitFor(() => expect(requests.at(-1)?.resume?.streamId).toBe("stream-1"));
    gate.open?.();

    expect(await screen.findByText("Hi there")).toBeTruthy();
  });

  it("forgets a saved cursor of an older answer instead of resuming it", async () => {
    const key = `anvia:chat-resume:leren:chat:${SESSION_ID}`;
    const fetchStub = vi.fn(() => new Promise<Response>(() => {}));

    vi.stubGlobal("fetch", fetchStub);
    window.localStorage.setItem(
      key,
      JSON.stringify({ version: 3, streamId: "old-stream", lastEventId: 1 }),
    );
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({
        messages: [{ role: "user", content: "Which rules exist?" }],
        running: true,
        runStatusKnown: true,
        streamId: "current-stream",
      }),
    );

    await renderApp(`/chat/${SESSION_ID}`);

    expect(await screen.findByRole("status")).toBeTruthy();
    expect(window.localStorage.getItem(key)).toBeNull();
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("removes the saved transcript of a chat that is no longer answering", async () => {
    const key = `anvia:chat-resume:leren:chat:${SESSION_ID}`;

    window.localStorage.setItem(key, JSON.stringify({ version: 3, streamId: "old-stream" }));

    await renderApp(`/chat/${SESSION_ID}`);
    await screen.findByLabelText("Message");

    expect(window.localStorage.getItem(key)).toBeNull();
  });

  it("says so when the server could not stop the answer", async () => {
    const user = userEvent.setup();

    assistantApi.conversations[":sessionId"].stop.$post.mockResolvedValue(
      new Response(null, { status: 500 }),
    );
    assistantApi.conversations[":sessionId"].$get.mockImplementation(async () =>
      Response.json({
        messages: [{ role: "user", content: "Which rules exist?" }],
        running: true,
        runStatusKnown: true,
      }),
    );

    await renderApp(`/chat/${SESSION_ID}`);
    await user.click(await screen.findByRole("button", { name: "Stop" }));

    expect(await screen.findByText("Could not stop the answer. Try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("reloads the history when the user leaves a chat that is still answering", async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );

    const router = await renderApp(`/chat/${SESSION_ID}`);

    await user.type(await screen.findByLabelText("Message"), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("status")).toBeTruthy();

    const loadsBefore = assistantApi.$get.mock.calls.length;

    await router.navigate({ to: "/chat/$sessionId", params: { sessionId: OTHER_ID } });

    await vi.waitFor(() =>
      expect(assistantApi.$get.mock.calls.length).toBeGreaterThan(loadsBefore),
    );
  });

  it("reports a delete that the server refuses and stays on the chat", async () => {
    const user = userEvent.setup();

    assistantApi.conversations[":sessionId"].$delete.mockResolvedValue(
      Response.json(
        { error: "This chat is still stopping. Try again in a moment." },
        { status: 409 },
      ),
    );

    const router = await renderApp(`/chat/${SESSION_ID}`);

    await user.click(await screen.findByRole("button", { name: "Delete chat Vacation rules" }));

    expect(
      await screen.findByText("This chat is still stopping. Try again in a moment."),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/chat/${SESSION_ID}`);
  });

  it("disables the composer when the assistant is not available", async () => {
    assistantApi.$get.mockImplementation(async () =>
      Response.json({ available: false, conversations: [] }),
    );

    await renderApp("/chat");

    expect(await screen.findByText(/assistant is not available/i)).toBeTruthy();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).disabled).toBe(true);
  });
});
