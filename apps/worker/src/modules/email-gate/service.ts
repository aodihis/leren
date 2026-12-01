import { evaluateEmailConditions } from "@leren/auto-reply";
import {
  USER_BANNED,
  channelAccounts,
  isBanInForce,
  messages,
  playbooks,
  replyConditions,
  users,
} from "@leren/db";
import type { Db } from "@leren/db";
import { deleteUnhandledMessage, transitionMessage } from "@leren/inbox";
import type { EmailProcessMessage } from "@leren/inbox";
import { isKnowledgeUsable } from "@leren/knowledge";
import { and, eq } from "drizzle-orm";

import { emailSettingsSchema } from "./schema";

export type EmailGateDependencies = {
  db: Db;
  /** Publishes a message that passed the gate to `email.process`. */
  publishProcess: (message: EmailProcessMessage) => Promise<void>;
};

/**
 * What the gate did. `queued` published the message to `email.process`. `deleted` removed a message
 * that no playbook handles or that the user's own account sent. `failed` ended a queued message whose
 * account is no longer available. `ignored` found the record gone or already past the gate.
 */
export type GateOutcome = "queued" | "deleted" | "failed" | "ignored";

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

/** The reason that is stored on a queued message whose account is no longer available. */
export const ACCOUNT_UNAVAILABLE = "account_unavailable";

/**
 * Deletes the record of a message that the gate skips, while its status is one of `statuses`. A
 * record that has moved further is left as it is, and the outcome is `ignored`.
 */
async function deleteSkipped(
  db: Db,
  messageId: string,
  statuses?: readonly ("received" | "queued")[],
): Promise<GateOutcome> {
  return (await deleteUnhandledMessage(db, messageId, statuses)) ? "deleted" : "ignored";
}

/**
 * Decides, in code alone, whether a recorded message is handled, counting only the user's usable
 * playbooks that name the receiving account. An unhandled message and one from the user's own
 * account are deleted (0064, 0065). A banned user's message is deleted, or failed when already
 * queued. Redelivery is idempotent.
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
    return deleteSkipped(db, messageId);
  }

  if (!channelAccountId || !account || account.status !== "active") {
    if (message.status === "queued") {
      return (await transitionMessage(db, messageId, "failed", ACCOUNT_UNAVAILABLE, ["queued"]))
        ? "failed"
        : "ignored";
    }

    return deleteSkipped(db, messageId);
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
      ),
  ]);

  if (user && isBanInForce(user, now)) {
    if (message.status === "queued") {
      return (await transitionMessage(db, messageId, "failed", USER_BANNED, ["queued"]))
        ? "failed"
        : "ignored";
    }

    return deleteSkipped(db, messageId);
  }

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

  for (const { playbook, settings } of rows) {
    const parsed = emailSettingsSchema.safeParse(settings);

    if (!parsed.success || !isKnowledgeUsable(playbook, now)) {
      continue;
    }

    const verdict = evaluateEmailConditions(parsed.data, facts, recipient);

    if (verdict.outcome !== "skip") {
      verdicts.push({
        playbookId: playbook.id,
        verdict: verdict.outcome === "handle" ? "handle" : "check_mention",
      });
    }
  }

  if (verdicts.length === 0) {
    return deleteSkipped(db, messageId, ["received", "queued"]);
  }

  const moved = await transitionMessage(db, messageId, "queued");

  if (!moved && message.status !== "queued") {
    return "ignored";
  }

  await publishProcess({ messageId, playbooks: verdicts });

  return "queued";
}
