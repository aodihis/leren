import { evaluateEmailConditions } from "@leren/auto-reply";
import { channelAccounts, messages, playbooks, replyConditions, users } from "@leren/db";
import type { Db } from "@leren/db";
import { deleteReceivedMessage, ignoreReceivedMessage, transitionMessage } from "@leren/inbox";
import type { EmailProcessMessage, GateSkipReason } from "@leren/inbox";
import { isKnowledgeUsable } from "@leren/knowledge";
import { and, asc, eq } from "drizzle-orm";

import { emailSettingsSchema } from "./schema";

export type EmailGateDependencies = {
  db: Db;
  /** Publishes a message that passed the gate to `email.process`. */
  publishProcess: (message: EmailProcessMessage) => Promise<void>;
};

/**
 * What the gate did: `queued` published the message to `email.process`, `not_applicable` kept a
 * message that no playbook handles without its body, `deleted` removed one that the user's own
 * account sent, and `ignored` found the record gone or already past the gate.
 */
export type GateOutcome = "queued" | "not_applicable" | "deleted" | "ignored";

/**
 * Returns the names that a mention of the user may use: the first name, the last name, both
 * together and the display name.
 */
function namesOf(user: {
  firstName: string | null;
  lastName: string | null;
  name: string;
}): string[] {
  const full = [user.firstName, user.lastName].filter(Boolean).join(" ");

  return [user.firstName, user.lastName, full, user.name].flatMap((name) => name?.trim() || []);
}

/**
 * Keeps a message that no playbook handles as `not_applicable` with `reason`, without its body
 * (decision 0073). A record that has moved on, such as one that was already queued, is left as it
 * is and the outcome is `ignored`, so the pipeline never loses a record that it was given.
 */
async function skip(db: Db, messageId: string, reason: GateSkipReason): Promise<GateOutcome> {
  return (await ignoreReceivedMessage(db, messageId, reason)) ? "not_applicable" : "ignored";
}

/**
 * Decides, in code alone, whether a recorded message is handled, counting only the user's usable
 * playbooks that name the receiving account. An unhandled message is kept without its body, and one
 * sent by the user's own account is deleted (decisions 0065 and 0073). Redelivery is idempotent.
 */
export async function gateMessage(
  { db, publishProcess }: EmailGateDependencies,
  messageId: string,
  now: Date = new Date(),
): Promise<GateOutcome> {
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));

  if (!message || (message.status !== "received" && message.status !== "queued")) {
    return "ignored";
  }

  const { channelAccountId } = message;

  const ownAccounts = await db
    .select({
      id: channelAccounts.id,
      label: channelAccounts.label,
      status: channelAccounts.status,
    })
    .from(channelAccounts)
    .where(
      and(eq(channelAccounts.userId, message.userId), eq(channelAccounts.channel, message.channel)),
    );

  const account = ownAccounts.find((candidate) => candidate.id === channelAccountId);
  const sender = message.fromAddress.toLowerCase();

  if (ownAccounts.some((candidate) => candidate.label.toLowerCase() === sender)) {
    return (await deleteReceivedMessage(db, messageId)) ? "deleted" : "ignored";
  }

  if (!channelAccountId || !account || account.status !== "active") {
    return skip(db, messageId, "account_unavailable");
  }

  const [[user], rows] = await Promise.all([
    db.select().from(users).where(eq(users.id, message.userId)),
    db
      .select({ playbook: playbooks, settings: replyConditions.settings })
      .from(replyConditions)
      .innerJoin(playbooks, eq(playbooks.id, replyConditions.playbookId))
      .where(
        and(
          eq(playbooks.userId, message.userId),
          eq(replyConditions.channel, message.channel),
          eq(replyConditions.channelAccountId, channelAccountId),
        ),
      )
      .orderBy(asc(playbooks.createdAt), asc(playbooks.id)),
  ]);

  const facts = {
    from: message.fromAddress,
    to: message.toAddresses,
    cc: message.ccAddresses,
    body: message.body,
    isReply: message.isReply,
    isBulk: message.isBulk,
  };

  const recipient = { email: account.label, names: user ? namesOf(user) : [] };
  const verdicts: EmailProcessMessage["playbooks"] = [];
  let skipReason: GateSkipReason | undefined;

  for (const { playbook, settings } of rows) {
    const parsed = emailSettingsSchema.safeParse(settings);

    if (!parsed.success || !isKnowledgeUsable(playbook, now)) {
      continue;
    }

    const verdict = evaluateEmailConditions(parsed.data, facts, recipient);

    if (verdict.outcome === "skip") {
      skipReason ??= verdict.reason;
    } else {
      verdicts.push({
        playbookId: playbook.id,
        verdict: verdict.outcome === "handle" ? "handle" : "check_mention",
      });
    }
  }

  if (verdicts.length === 0) {
    return skip(db, messageId, skipReason ?? "no_active_playbook");
  }

  const moved = await transitionMessage(db, messageId, "queued");

  if (!moved && message.status !== "queued") {
    return "ignored";
  }

  await publishProcess({ messageId, playbooks: verdicts });

  return "queued";
}
