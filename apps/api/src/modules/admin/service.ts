import {
  adminAuditLog,
  channelAccounts,
  isBanInForce,
  mcpSessions,
  messages,
  playbooks,
  sessions,
  users,
} from "@leren/db";
import type { AdminAuditAction, Db } from "@leren/db";
import { and, asc, count, desc, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";

import { isActiveAccessToken } from "../mcp/service";
import type { ListUsersQuery } from "./schema";
import { countWhere, listPlaybookStats } from "./stats";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

type Target = { id: string; email: string };

/** Who acts on whom. An admin never acts on their own account (product decision 0012). */
export type AdminActionInput = { adminUserId: string; userId: string };

/** Why an admin action did not run: the target is missing, or is the admin. */
export type AdminRefusal = { status: "not_found" } | { status: "self" };

const DONE = { status: "done" } as const;

/** The columns of a user that an admin may see (product decision 0012). */
const USER_COLUMNS = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  banned: users.banned,
  banReason: users.banReason,
  banExpires: users.banExpires,
  createdAt: users.createdAt,
  lastSignInAt: users.lastSignInAt,
};

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function countPerUser(db: Db, table: typeof channelAccounts | typeof playbooks, userIds: string[]) {
  return db
    .select({ userId: table.userId, value: count() })
    .from(table)
    .where(inArray(table.userId, userIds))
    .groupBy(table.userId);
}

/**
 * Counts the mailboxes, playbooks and emails of the users in `userIds`, so a page of users costs
 * only its own rows. The email counts cover the three months of mail that retention keeps (0074).
 */
async function countUsage(db: Db, userIds: string[]) {
  const [mailboxRows, playbookRows, emailRows] =
    userIds.length === 0
      ? [[], [], []]
      : await Promise.all([
          countPerUser(db, channelAccounts, userIds),
          countPerUser(db, playbooks, userIds),
          db
            .select({
              userId: messages.userId,
              value: count(),
              failed: countWhere(eq(messages.status, "failed")),
            })
            .from(messages)
            .where(inArray(messages.userId, userIds))
            .groupBy(messages.userId),
        ]);

  const mailboxCounts = new Map(mailboxRows.map((row) => [row.userId, row.value]));
  const playbookCounts = new Map(playbookRows.map((row) => [row.userId, row.value]));
  const emailCounts = new Map(emailRows.map((row) => [row.userId, row]));

  return (userId: string) => ({
    mailboxes: mailboxCounts.get(userId) ?? 0,
    playbooks: playbookCounts.get(userId) ?? 0,
    emails: emailCounts.get(userId)?.value ?? 0,
    failedEmails: emailCounts.get(userId)?.failed ?? 0,
  });
}

/**
 * Replaces the stored ban with whether it is in force, so an expired ban reads as no ban and keeps
 * no reason.
 */
function withBanInForce<
  Row extends { banned: boolean; banReason: string | null; banExpires: Date | null },
>({ banExpires, ...row }: Row) {
  const banned = isBanInForce({ banned: row.banned, banExpires });

  return { ...row, banned, banReason: banned ? row.banReason : null };
}

/** A page of users, newest first, whose email address or name contains `search`. */
export async function listUsers(db: Db, { search, page, pageSize }: ListUsersQuery) {
  const pattern = search ? `%${escapeLike(search)}%` : undefined;
  const where = pattern ? or(ilike(users.email, pattern), ilike(users.name, pattern)) : undefined;

  const [rows, [total]] = await Promise.all([
    db
      .select(USER_COLUMNS)
      .from(users)
      .where(where)
      .orderBy(desc(users.createdAt), asc(users.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ value: count() }).from(users).where(where),
  ]);

  const usageOf = await countUsage(
    db,
    rows.map((row) => row.id),
  );

  return {
    users: rows.map((row) => ({ ...withBanInForce(row), ...usageOf(row.id) })),
    total: total?.value ?? 0,
    page,
    pageSize,
  };
}

/**
 * One user with their usage, their mailboxes by provider and state, their playbooks with how they
 * were used, and the number of their browser sessions and access tokens that are still valid.
 * Returns `null` for an unknown user.
 */
export async function getUser(db: Db, id: string, now = new Date()) {
  const [[row], [emailCounts], mailboxes, playbookStats, [activeSessions], [accessTokens]] =
    await Promise.all([
      db.select(USER_COLUMNS).from(users).where(eq(users.id, id)),
      db
        .select({ value: count(), failed: countWhere(eq(messages.status, "failed")) })
        .from(messages)
        .where(eq(messages.userId, id)),
      db
        .select({
          id: channelAccounts.id,
          channel: channelAccounts.channel,
          provider: channelAccounts.provider,
          status: channelAccounts.status,
          createdAt: channelAccounts.createdAt,
        })
        .from(channelAccounts)
        .where(eq(channelAccounts.userId, id))
        .orderBy(asc(channelAccounts.createdAt)),
      listPlaybookStats(db, id, now),
      db
        .select({ value: count() })
        .from(sessions)
        .where(and(eq(sessions.userId, id), gt(sessions.expiresAt, now))),
      db.select({ value: count() }).from(mcpSessions).where(isActiveAccessToken(id, now)),
    ]);

  if (!row) {
    return null;
  }

  return {
    ...withBanInForce(row),
    playbooks: playbookStats,
    emails: emailCounts?.value ?? 0,
    failedEmails: emailCounts?.failed ?? 0,
    mailboxes,
    activeSessions: activeSessions?.value ?? 0,
    accessTokens: accessTokens?.value ?? 0,
  };
}

async function lockTarget(tx: Transaction, userId: string): Promise<Target | undefined> {
  const [target] = await tx
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");

  return target;
}

function audit(
  tx: Transaction,
  adminUserId: string,
  action: AdminAuditAction,
  target: Target,
  reason: string | null = null,
) {
  return tx.insert(adminAuditLog).values({
    adminUserId,
    action,
    targetUserId: target.id,
    targetEmail: target.email,
    reason,
  });
}

/** Runs `change` on the locked target in one transaction, unless it is missing or the admin. */
async function act<Result>(
  db: Db,
  { adminUserId, userId }: AdminActionInput,
  change: (tx: Transaction, target: Target) => Promise<Result>,
): Promise<Result | AdminRefusal> {
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);

    if (!target) {
      return { status: "not_found" } as const;
    }

    if (target.id === adminUserId) {
      return { status: "self" } as const;
    }

    return change(tx, target);
  });
}

function endSessions(tx: Transaction, userId: string) {
  return tx.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * Bans a user until an admin unbans them. The ban signs them out, revokes their access tokens, and
 * stops the worker from reading their mailboxes. Better Auth refuses them a new session.
 */
export function banUser(db: Db, input: AdminActionInput & { reason: string }) {
  return act(db, input, async (tx, target) => {
    const now = new Date();

    await tx
      .update(users)
      .set({ banned: true, banReason: input.reason, banExpires: null, updatedAt: now })
      .where(eq(users.id, target.id));

    await endSessions(tx, target.id);

    await tx
      .update(mcpSessions)
      .set({ revokedAt: now })
      .where(and(eq(mcpSessions.userId, target.id), isNull(mcpSessions.revokedAt)));

    await audit(tx, input.adminUserId, "user.banned", target, input.reason);

    return DONE;
  });
}

/**
 * Lifts a ban. Mail that arrived during the ban is not handled: each mailbox is read again from its
 * position at the next poll. Revoked access tokens stay revoked, so the user creates new ones.
 */
export function unbanUser(db: Db, input: AdminActionInput) {
  return act(db, input, async (tx, target) => {
    await tx
      .update(users)
      .set({ banned: false, banReason: null, banExpires: null, updatedAt: new Date() })
      .where(eq(users.id, target.id));

    await tx
      .update(channelAccounts)
      .set({ syncCursor: null })
      .where(eq(channelAccounts.userId, target.id));

    await audit(tx, input.adminUserId, "user.unbanned", target);

    return DONE;
  });
}

/** Ends every browser session of a user. Their access tokens keep working. */
export function signOutUser(db: Db, input: AdminActionInput) {
  return act(db, input, async (tx, target) => {
    await endSessions(tx, target.id);
    await audit(tx, input.adminUserId, "user.signed_out", target);

    return DONE;
  });
}

/**
 * Deletes a user when `confirmEmail` is their email address. Their rows go with them through
 * foreign keys, except the assistant's chat history, which has none and is deleted here. Returns
 * the ids of their playbooks, whose vectors the caller must remove from the index.
 */
export function deleteUser(db: Db, input: AdminActionInput & { confirmEmail: string }) {
  return act(db, input, async (tx, target) => {
    if (target.email.toLowerCase() !== input.confirmEmail) {
      return { status: "mismatch" } as const;
    }

    const owned = await tx
      .select({ id: playbooks.id })
      .from(playbooks)
      .where(eq(playbooks.userId, target.id));

    await audit(tx, input.adminUserId, "user.deleted", target);
    await tx.execute(sql`delete from agent_memory_sessions where user_id = ${target.id}`);
    await tx.delete(users).where(eq(users.id, target.id));

    return { status: "deleted", playbookIds: owned.map((row) => row.id) } as const;
  });
}
