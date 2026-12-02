import { randomUUID } from "node:crypto";

import { mailboxLink } from "@leren/channels";
import { channelAccounts, messages, playbooks, replyDecisions } from "@leren/db";
import type { Db } from "@leren/db";
import { parseDeliveryError, truncate } from "@leren/inbox";
import type { InboundEmail } from "@leren/inbox";
import { and, count, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";

import { encodeCursor } from "./schema";
import type { MessageListQuery, SimulateEmailInput } from "./schema";

const PREVIEW_LENGTH = 300;

/** The provider whose accounts may receive simulated messages (decision 0039). */
export const SIMULATION_PROVIDER = "mailpit";

type MessageRow = typeof messages.$inferSelect;

type DecisionRow = typeof replyDecisions.$inferSelect;

/**
 * A message as the list returns it, with `preview` instead of the full body. `outcome` and
 * `deliveryState` come from the decision and are null without one or without a reply. `mailboxUrl`
 * opens the email in its web mailbox, or is null when the provider has no link (decision 0073).
 */
export type MessageSummary = ReturnType<typeof toSummary>;

export type MessageDetail = MessageSummary & {
  body: string;
  decision: ReturnType<typeof toDecision> | null;
};

function toDecision(row: DecisionRow, cited: { id: string; topic: string }[]) {
  return {
    outcome: row.outcome,
    body: row.body,
    bodyHtml: row.bodyHtml,
    category: row.category,
    citations: row.citations,
    citedPlaybooks: cited,
    playbookIds: row.playbookIds,
    reasons: row.reasons,
    revisions: row.revisions,
    evaluations: row.evaluations,
    createdAt: row.createdAt.toISOString(),
    delivery: {
      mode: row.deliveryMode,
      state: row.deliveryState,
      request: row.deliveryRequest,
      response: row.deliveryResponse,
      attempts: row.deliveryAttempts,
      startedAt: row.deliveryStartedAt?.toISOString() ?? null,
      finishedAt: row.deliveryFinishedAt?.toISOString() ?? null,
      mailboxDraftId: row.mailboxDraftId,
      sentMessageId: row.sentMessageId,
      error: row.deliveryError ? parseDeliveryError(row.deliveryError) : null,
    },
  };
}

function toSummary(row: MessageRow, decision: DecisionRow | null, accountAddress: string | null) {
  return {
    id: row.id,
    channel: row.channel,
    provider: row.provider,
    channelAccountId: row.channelAccountId,
    providerMessageId: row.providerMessageId,
    providerThreadId: row.providerThreadId,
    from: row.fromAddress,
    to: row.toAddresses,
    cc: row.ccAddresses,
    subject: row.subject,
    preview: truncate(row.body, PREVIEW_LENGTH).text,
    bodyTruncated: row.bodyTruncated,
    isReply: row.isReply,
    isBulk: row.isBulk,
    receivedAt: row.receivedAt.toISOString(),
    status: row.status,
    statusReason: row.statusReason,
    statusChangedAt: row.statusChangedAt.toISOString(),
    outcome: decision?.outcome ?? null,
    deliveryState: decision?.deliveryState ?? null,
    mailboxUrl: accountAddress
      ? mailboxLink({
          provider: row.provider,
          providerMessageId: row.providerMessageId,
          accountAddress,
        })
      : null,
  };
}

/** The columns that a message is read with: the record, its decision and its account's address. */
const MESSAGE_COLUMNS = {
  message: messages,
  decision: replyDecisions,
  accountAddress: channelAccounts.label,
};

/** The sender address as `isSenderAllowed` compares it: trimmed and in lower case. */
const NORMALIZED_SENDER = sql<string>`lower(trim(${messages.fromAddress}))`;

/** Escapes the characters that `LIKE` treats as wildcards, so that a value matches only itself. */
function escapeLike(value: string): string {
  return value.replaceAll(/[\\%_]/g, (character) => `\\${character}`);
}

/**
 * The condition that a message's sender matches any of the entries. An entry that starts with `@`
 * matches every address of that domain and any other entry matches one address, which is how
 * `isSenderAllowed` reads the allowlist of a rule. Addresses are compared in lower case.
 */
function senderCondition(entries: readonly string[]) {
  const from = NORMALIZED_SENDER;

  return or(
    ...entries.map((entry) =>
      entry.startsWith("@")
        ? sql`${from} like ${`%${escapeLike(entry)}`}`
        : sql`${from} = ${entry}`,
    ),
  );
}

/**
 * Lists the user's message records, newest first, one page at a time. The query is scoped to
 * `userId`. One more row than the page size is read to learn whether a next page exists, and
 * `nextCursor` is null on the last page.
 */
export async function listMessages(
  db: Db,
  userId: string,
  query: MessageListQuery,
): Promise<{ messages: MessageSummary[]; nextCursor: string | null }> {
  const {
    status,
    outcome,
    failed,
    since,
    until,
    sender,
    deliveryState,
    channel,
    channelAccountId,
    cursor,
    limit,
  } = query;

  const rows = await db
    .select(MESSAGE_COLUMNS)
    .from(messages)
    .leftJoin(replyDecisions, eq(replyDecisions.messageId, messages.id))
    .leftJoin(channelAccounts, eq(channelAccounts.id, messages.channelAccountId))
    .where(
      and(
        eq(messages.userId, userId),
        status ? eq(messages.status, status) : undefined,
        outcome ? eq(replyDecisions.outcome, outcome) : undefined,
        failed
          ? or(eq(messages.status, "failed"), eq(replyDecisions.deliveryState, "failed"))
          : undefined,
        since ? gte(messages.receivedAt, since) : undefined,
        until ? lt(messages.receivedAt, until) : undefined,
        sender?.length ? senderCondition(sender) : undefined,
        deliveryState ? eq(replyDecisions.deliveryState, deliveryState) : undefined,
        channel ? eq(messages.channel, channel) : undefined,
        channelAccountId ? eq(messages.channelAccountId, channelAccountId) : undefined,
        cursor
          ? or(
              lt(messages.receivedAt, cursor.receivedAt),
              and(eq(messages.receivedAt, cursor.receivedAt), lt(messages.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(messages.receivedAt), desc(messages.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page.at(-1)?.message;

  return {
    messages: page.map((row) => toSummary(row.message, row.decision, row.accountAddress)),
    nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
  };
}

/** The most suggestions that one list of sender suggestions holds. */
const SUGGESTION_LIMIT = 10;

export type SenderSuggestions = {
  addresses: { value: string; count: number }[];
  domains: { value: string; count: number }[];
};

/**
 * Suggests the senders of the user's messages that contain `search`, most frequent first: the
 * addresses, and the domains as `@domain`. The leading `@` of a search is ignored, so a search for
 * a domain finds both. An address without a domain is never suggested, as the filter rejects it.
 */
export async function suggestSenders(
  db: Db,
  userId: string,
  search: string,
): Promise<SenderSuggestions> {
  const address = NORMALIZED_SENDER;
  const domain = sql<string>`'@' || split_part(${NORMALIZED_SENDER}, '@', 2)`;
  const pattern = `%${escapeLike(search.replace(/^@/, ""))}%`;

  const top = (value: typeof address) =>
    db
      .select({ value, count: count() })
      .from(messages)
      .where(
        and(
          eq(messages.userId, userId),
          sql`${NORMALIZED_SENDER} like '%@_%'`,
          ilike(value, pattern),
        ),
      )
      .groupBy(value)
      .orderBy(desc(count()), value)
      .limit(SUGGESTION_LIMIT);

  const [addresses, domains] = await Promise.all([top(address), top(domain)]);

  return { addresses, domains };
}

/**
 * Returns one message with its stored body and its decision, or `null` when the user has no such
 * message. The cited playbooks are those of the user that still exist, in the order of the
 * citations.
 */
export async function getMessage(
  db: Db,
  userId: string,
  messageId: string,
): Promise<MessageDetail | null> {
  const [row] = await db
    .select(MESSAGE_COLUMNS)
    .from(messages)
    .leftJoin(replyDecisions, eq(replyDecisions.messageId, messages.id))
    .leftJoin(channelAccounts, eq(channelAccounts.id, messages.channelAccountId))
    .where(and(eq(messages.id, messageId), eq(messages.userId, userId)));

  if (!row) {
    return null;
  }

  const { message, decision, accountAddress } = row;

  const citedIds = [...new Set(decision?.citations ?? [])].filter(
    (id) => z.uuid().safeParse(id).success,
  );

  const found =
    citedIds.length > 0
      ? await db
          .select({ id: playbooks.id, topic: playbooks.topic })
          .from(playbooks)
          .where(and(eq(playbooks.userId, userId), inArray(playbooks.id, citedIds)))
      : [];

  const cited = citedIds.flatMap((id) => found.filter((playbook) => playbook.id === id));

  return {
    ...toSummary(message, decision, accountAddress),
    body: message.body,
    decision: decision ? toDecision(decision, cited) : null,
  };
}

/**
 * Builds the email that a development provider would have delivered to the user's account on
 * `SIMULATION_PROVIDER`. Returns `null` when the user has no such account or it is not active.
 */
export async function buildSimulatedEmail(
  db: Db,
  userId: string,
  input: SimulateEmailInput,
  now: Date = new Date(),
): Promise<InboundEmail | null> {
  const [account] = await db
    .select()
    .from(channelAccounts)
    .where(
      and(
        eq(channelAccounts.userId, userId),
        eq(channelAccounts.provider, SIMULATION_PROVIDER),
        eq(channelAccounts.status, "active"),
      ),
    );

  if (!account) {
    return null;
  }

  return {
    userId,
    channelAccountId: account.id,
    channel: account.channel,
    provider: account.provider,
    providerMessageId: input.providerMessageId ?? `simulated-${randomUUID()}`,
    providerThreadId: input.providerThreadId ?? null,
    from: input.from,
    to: input.to ?? [account.label],
    cc: input.cc,
    subject: input.subject,
    body: input.body,
    isReply: input.isReply,
    isBulk: input.isBulk,
    receivedAt: now,
  };
}
