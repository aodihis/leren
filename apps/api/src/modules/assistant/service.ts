import { DrizzleMemoryStore } from "@anvia/memory-drizzle";
import type { MemoryScope, Message } from "@anvia/core";
import { playbooks } from "@leren/db";
import type { Db } from "@leren/db";
import { count, eq } from "drizzle-orm";

import { MAX_TITLE_LENGTH } from "./schema";

const AGENT = "assistant";
const LIST_LIMIT = 100;
const DEFAULT_TITLE = "New chat";

/**
 * Creates the store that holds the Assistant Agent's conversations. A conversation is addressed by
 * its session id and its user, so the session id of another user reaches no history.
 */
export function createMemoryStore(db: Db): DrizzleMemoryStore {
  return new DrizzleMemoryStore({ db, scopeKey: { includeUserId: true } });
}

/** Counts the user's playbooks, including the disabled and expired ones. */
export async function countPlaybooks(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(playbooks)
    .where(eq(playbooks.userId, userId));

  return row?.total ?? 0;
}

/** The title that a conversation is stored with. */
export function conversationTitle(title?: string): string {
  return (title ?? DEFAULT_TITLE).slice(0, MAX_TITLE_LENGTH);
}

/** The memory scope of one conversation of one user. */
export function scopeFor(
  userId: string,
  sessionId: string,
  title?: string,
): MemoryScope & { userId: string } {
  return { sessionId, userId, metadata: { agent: AGENT, title: conversationTitle(title) } };
}

/** The user's most recent assistant conversations, newest first. */
export async function listConversations(store: DrizzleMemoryStore, userId: string) {
  const summaries = await store.inspector.listConversations({ limit: LIST_LIMIT, userId });

  return summaries.flatMap((summary) =>
    summary.metadata?.agent === AGENT
      ? [
          {
            id: summary.sessionId,
            title: String(summary.metadata.title ?? DEFAULT_TITLE),
            updatedAt: summary.updatedAt,
          },
        ]
      : [],
  );
}

/** The stored messages of a conversation. A conversation of another user has none. */
export function loadMessages(
  store: DrizzleMemoryStore,
  userId: string,
  sessionId: string,
): Promise<Message[]> {
  return store.load({ scope: { sessionId, userId } });
}

/** Whether `message` is a finished assistant reply, which has text and calls no tool. */
function isFinishedReply(message: Message | undefined): boolean {
  if (message?.role !== "assistant") {
    return false;
  }

  if (typeof message.content === "string") {
    return message.content.length > 0;
  }

  return (
    message.content.some((part) => part.type === "text") &&
    !message.content.some((part) => part.type === "tool-call")
  );
}

/**
 * Ends the history of an unfinished run with the assistant `note`, so the agent does not answer the
 * unfinished question later. A run that saved nothing or never counted also gets its question, and
 * a history that ends in a finished reply gets nothing. Each run is closed once.
 */
export async function closeUnfinishedTurn(
  store: DrizzleMemoryStore,
  scope: MemoryScope & { userId: string },
  run: { id: string; prompt: string; storedCount: number | null },
  note: string,
): Promise<void> {
  const stored = await loadMessages(store, scope.userId, scope.sessionId);
  const savedNothing = run.storedCount === null || stored.length === run.storedCount;

  if (!savedNothing && isFinishedReply(stored.at(-1))) {
    return;
  }

  const ending: Message = { role: "assistant", content: [{ type: "text", text: note }] };

  await store.append({
    scope,
    runId: run.id,
    turn: 1,
    messages: savedNothing ? [{ role: "user", content: run.prompt }, ending] : [ending],
    idempotencyKey: `unfinished:${run.id}`,
  });
}

/** Deletes a conversation's history. */
export function deleteConversation(
  store: DrizzleMemoryStore,
  userId: string,
  sessionId: string,
): Promise<void> {
  return store.clear({ scope: { sessionId, userId } });
}
