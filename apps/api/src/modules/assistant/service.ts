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
export function scopeFor(userId: string, sessionId: string, title?: string): MemoryScope {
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

/**
 * Saves the user message of a run that stopped before it saved its first turn, so the conversation
 * keeps the question. The run id is the write's idempotency key, so a run's prompt is saved once.
 */
export async function savePrompt(
  store: DrizzleMemoryStore,
  scope: MemoryScope,
  run: { id: string; prompt: string },
): Promise<void> {
  await store.append({
    scope,
    runId: run.id,
    turn: 1,
    messages: [{ role: "user", content: run.prompt }],
    idempotencyKey: `prompt:${run.id}`,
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
