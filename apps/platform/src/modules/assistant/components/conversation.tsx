import { createHttpClientTransport } from "@anvia/client";
import type { UIMessage } from "@anvia/client";
import { useChat } from "@anvia/react";
import { Alert, AlertDescription, Button, Textarea } from "@leren/ui";
import { ArrowDownIcon, ArrowUpIcon, SparklesIcon, SquareIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, UIEvent } from "react";
import Markdown from "react-markdown";
import type { Components } from "react-markdown";

import { isEndNote } from "@leren/chat-runs/notes";

import { api } from "../../api/api-client";
import { clearResumeCursors, localStorageOrNull, resumeKeyOf } from "../resume-cursors";
import { getBrowserTimezone } from "../../layout/browser-timezone";

const STARTERS = [
  { label: "How do I start?", prompt: "What can you do? How do I get started?" },
  { label: "Add a playbook", prompt: "Help me add a playbook" },
  { label: "See my playbooks", prompt: "Which playbooks do I have?" },
  { label: "Recent emails", prompt: "How were my recent emails handled?" },
];

const TITLE_LENGTH = 60;
const MAX_MESSAGE_LENGTH = 4000;

/** How far from the bottom, in pixels, the conversation still counts as scrolled to the end. */
const BOTTOM_THRESHOLD = 32;

function titleFrom(text: string): string {
  const line = text.replaceAll(/\s+/g, " ").trim();

  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1)}…` : line;
}

/**
 * Styles for the elements of an assistant reply. The assistant writes Markdown, so lists, bold text
 * and links are rendered as elements instead of showing their markers. Raw HTML in a reply is not
 * rendered, because react-markdown ignores it by default.
 */
const MARKDOWN_COMPONENTS: Components = {
  p: ({ node: _node, ...props }) => <p className="whitespace-pre-wrap" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="list-disc space-y-1.5 pl-6" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="list-decimal space-y-1.5 pl-6" {...props} />,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold" {...props} />,
  a: ({ node: _node, ...props }) => (
    <a
      className="text-brand underline underline-offset-2"
      target="_blank"
      rel="noreferrer noopener"
      {...props}
    />
  ),
  code: ({ node: _node, ...props }) => (
    <code className="rounded bg-subtle px-1 py-0.5 font-mono text-[0.9em]" {...props} />
  ),
};

/**
 * Local storage for the resume cursors of `useChat` that hands out only the cursor of the current
 * run, and deletes one of another run, so the chat never resumes an older answer. Without a current
 * run it hands out and deletes nothing, because another tab may need the cursor.
 */
function createCurrentRunStorage(storage: Storage, initialStreamId: string | null) {
  const current = { streamId: initialStreamId };

  const resumeStorage: Storage = {
    get length() {
      return storage.length;
    },
    clear: () => storage.clear(),
    key: (index) => storage.key(index),
    removeItem: (key) => storage.removeItem(key),
    setItem: (key, value) => storage.setItem(key, value),
    getItem(key) {
      const saved = storage.getItem(key);
      const { streamId } = current;

      if (saved === null || streamId === null) {
        return null;
      }

      try {
        if ((JSON.parse(saved) as { streamId?: unknown }).streamId === streamId) {
          return saved;
        }
      } catch {
        storage.removeItem(key);

        return null;
      }

      storage.removeItem(key);

      return null;
    },
  };

  return {
    storage: resumeStorage,
    setStreamId(streamId: string | null) {
      current.streamId = streamId;
    },
  };
}

function textOf(message: UIMessage): string {
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
}

interface ConversationProps {
  /** The id of the conversation, which is the agent's memory session. */
  id: string;
  /** The title that was stored with an existing conversation. */
  title: string | undefined;
  /** The stored messages. They replace the shown ones when a server run of this chat ends. */
  initialMessages: readonly UIMessage[];
  /** Whether a run of this conversation is answering on the server, as the route last loaded it. */
  running: boolean;
  /** The stream of the running answer, which the page resumes when it streamed it before. */
  streamId: string | null;
  /** Whether the server could tell if the conversation runs, so `running` can be trusted. */
  runStatusKnown: boolean;
  /** Whether the server has an assistant to talk to. */
  available: boolean;
  /** The name the welcome screen greets. */
  userName: string;
  /**
   * Called when a run ends, so that the history list can show the conversation. It settles once the
   * route has reloaded.
   */
  onRunEnd: () => Promise<void>;
  /**
   * Called when the conversation unmounts while the assistant is answering, so that the history
   * list can show the run that continues on the server.
   */
  onLeaveWhileWorking: () => void;
}

/**
 * One full-page conversation of the assistant chat, driven by Anvia's `useChat`. Mount it with a
 * new `key` for each conversation, because the hook reads its initial messages only once. A
 * running answer that this browser streamed before resumes live, and any other one shows as working.
 */
export function Conversation({
  id,
  title,
  initialMessages,
  running,
  streamId,
  runStatusKnown,
  available,
  userName,
  onRunEnd,
  onLeaveWhileWorking,
}: ConversationProps) {
  const transport = useMemo(
    () => createHttpClientTransport({ endpoint: `/api/assistant/chat?sessionId=${id}` }),
    [id],
  );

  const [draft, setDraft] = useState("");
  const [following, setFollowing] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);

  const [resumeStorage] = useState(() => {
    const storage = localStorageOrNull();

    return storage && createCurrentRunStorage(storage, streamId);
  });

  useEffect(() => {
    resumeStorage?.setStreamId(streamId);
  }, [resumeStorage, streamId]);

  const [runningOnMount] = useState(running);
  const [idleOnMount] = useState(!running && runStatusKnown);

  useEffect(() => {
    if (idleOnMount) {
      clearResumeCursors(id);
    }
  }, [id, idleOnMount]);

  const chat = useChat({
    transport,
    initialMessages,
    resume: resumeStorage
      ? { key: resumeKeyOf(id), storage: resumeStorage.storage, auto: false }
      : undefined,
    onEvent: (event) => {
      if (event.type === "run_end") {
        void onRunEnd();
      }
    },
  });

  const resumeRef = useRef(chat.resume);

  useEffect(() => {
    resumeRef.current = chat.resume;
  });

  /**
   * Resumes an answer that was running when the page mounted. The hook's own auto resume runs only
   * once, and React's development double mount aborts that attempt, so the page resumes from an
   * effect that runs again after the double mount. In production it runs once.
   */
  useEffect(() => {
    if (runningOnMount) {
      void resumeRef.current();
    }
  }, [runningOnMount]);

  const [stopping, setStopping] = useState(false);
  const [stopFailed, setStopFailed] = useState(false);
  const streaming = chat.status === "submitted" || chat.status === "streaming";
  const serverRunning = running && !streaming;
  const working = serverRunning || streaming || stopping;
  const canSend = available && !working;
  const empty = chat.messages.length === 0;
  const last = chat.messages.at(-1);
  const lastPart = last?.parts.at(-1);
  const answering = last?.role === "assistant" && lastPart?.type === "text" && lastPart.text !== "";

  const { setMessages } = chat;
  const wasRunning = useRef(running);
  const stoppedByUser = useRef(false);
  const shownMessages = useRef(chat.messages);

  useEffect(() => {
    shownMessages.current = chat.messages;
  }, [chat.messages]);

  /**
   * Shows the stored messages when a server run ends or after a stop. When a stop cut short an
   * answer that the page shows, and the saved history ends in a note, the partial answer stays.
   */
  useEffect(() => {
    const finished = wasRunning.current && !running;
    const lastStored = initialMessages.at(-1);
    const endsInNote = lastStored?.role === "assistant" && isEndNote(textOf(lastStored));
    const lastShown = shownMessages.current.at(-1);
    const showsPartialAnswer = lastShown?.role === "assistant" && textOf(lastShown) !== "";
    const keepPartialAnswer = stoppedByUser.current && endsInNote && showsPartialAnswer;

    if ((finished || stoppedByUser.current) && !keepPartialAnswer) {
      setMessages([...initialMessages]);
    }

    if (finished) {
      setStopFailed(false);
    }

    stoppedByUser.current = false;
    wasRunning.current = running;
  }, [running, initialMessages, setMessages]);

  const leaveRef = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    leaveRef.current = working ? onLeaveWhileWorking : undefined;
  }, [working, onLeaveWhileWorking]);

  useEffect(() => () => leaveRef.current?.(), []);

  useEffect(() => {
    if (chat.messages.length === 0 || !following) {
      return;
    }

    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [chat.messages, following]);

  /**
   * Follows the end of the conversation only while the user is at the bottom, so that scrolling up
   * during a reply is not undone by the next streamed chunk.
   */
  function handleScroll(event: UIEvent<HTMLDivElement>) {
    const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;

    setFollowing(scrollHeight - scrollTop - clientHeight <= BOTTOM_THRESHOLD);
  }

  function jumpToBottom() {
    setFollowing(true);
    endRef.current?.scrollIntoView?.({ block: "end" });
  }

  async function submit(message: string) {
    const text = message.trim();

    if (!text || !canSend) {
      return;
    }

    const first = chat.messages.find((item) => item.role === "user");

    setStopFailed(false);
    setDraft("");
    setFollowing(true);
    await chat.sendMessage({
      text,
      metadata: {
        title: title ?? titleFrom(first ? textOf(first) : text),
        timezone: getBrowserTimezone(),
      },
    });
  }

  /**
   * Stops the answer. The page detaches from its stream first, so the cancelled run is not shown as
   * a failure, and sending stays blocked until the server has stopped the run.
   */
  async function stop() {
    setStopping(true);
    setStopFailed(false);
    chat.stop();

    const response = await api.api.assistant.conversations[":sessionId"].stop
      .$post({ param: { sessionId: id } })
      .catch(() => null);

    setStopFailed(!response?.ok);
    stoppedByUser.current = response?.ok === true;
    await onRunEnd();
    setStopping(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit(draft);
    }
  }

  const composer = (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border bg-surface p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring"
    >
      <Textarea
        aria-label="Message"
        rows={empty ? 3 : 2}
        maxLength={MAX_MESSAGE_LENGTH}
        value={draft}
        disabled={!available}
        placeholder="Ask about your rules or add knowledge…"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        className="min-h-0 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
      />
      <div className="flex items-center justify-end gap-2 px-1 pt-1">
        {working ? (
          <Button
            type="button"
            size="icon"
            aria-label="Stop"
            disabled={stopping || chat.status === "submitted"}
            onClick={() => void stop()}
            className="rounded-full"
          >
            <SquareIcon className="fill-current" strokeWidth={2} />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            aria-label="Send"
            disabled={!canSend || !draft.trim()}
            className="rounded-full"
          >
            <ArrowUpIcon strokeWidth={2} />
          </Button>
        )}
      </div>
    </form>
  );

  const unavailable = !available && (
    <Alert>
      <AlertDescription>
        The assistant is not available right now. You can still manage everything in Playbooks.
      </AlertDescription>
    </Alert>
  );

  if (empty) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
        <div className="w-full max-w-chat-reading space-y-6">
          <div className="space-y-2 text-center">
            <span className="mx-auto grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
              <SparklesIcon className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <h2 className="text-title-lg font-semibold">Hello, {userName}</h2>
            <p className="text-body text-ink-muted">
              Ask about your rules and knowledge, or have the assistant set them up. It asks for
              your confirmation before it saves anything.
            </p>
          </div>
          {unavailable}
          {composer}
          <div className="grid gap-2 sm:grid-cols-3">
            {STARTERS.map((starter) => (
              <button
                key={starter.label}
                type="button"
                disabled={!canSend}
                onClick={() => void submit(starter.prompt)}
                className="rounded-xl border bg-surface p-3 text-left text-sm font-medium outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {starter.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto" onScroll={handleScroll}>
        <div className="mx-auto w-full max-w-chat-reading space-y-6 px-6 py-6">
          {chat.messages.map((message) => (
            <Message key={message.id} message={message} />
          ))}
          {(serverRunning || (streaming && !answering)) && (
            <p role="status" className="text-body-sm text-ink-muted">
              The assistant is working…
            </p>
          )}
          {chat.error && (
            <Alert variant="destructive">
              <AlertDescription>
                The assistant could not finish. Try again in a moment.
              </AlertDescription>
            </Alert>
          )}
          {stopFailed && (
            <Alert variant="destructive">
              <AlertDescription>Could not stop the answer. Try again.</AlertDescription>
            </Alert>
          )}
          {unavailable}
          <div ref={endRef} />
        </div>
      </div>
      <div className="relative flex-none px-6 pb-4">
        {!following && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Scroll to the latest message"
            onClick={jumpToBottom}
            className="absolute -top-12 left-1/2 -translate-x-1/2 rounded-full bg-surface shadow-md"
          >
            <ArrowDownIcon strokeWidth={2} />
          </Button>
        )}
        <div className="mx-auto w-full max-w-chat-reading">{composer}</div>
      </div>
    </>
  );
}

function Message({ message }: { message: UIMessage }) {
  const text = textOf(message);

  if (!text || (message.role !== "user" && message.role !== "assistant")) {
    return null;
  }

  if (message.role === "user") {
    return (
      <div className="ml-auto w-fit max-w-[70%] rounded-2xl bg-subtle px-4 py-2.5 text-title-sm whitespace-pre-wrap">
        {text}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3 text-title-sm">
      <Markdown components={MARKDOWN_COMPONENTS}>{text}</Markdown>
    </div>
  );
}
