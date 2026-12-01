import { getAutoReplyStatus } from "@leren/auto-reply";
import {
  COMMAND_LINE_AUDIT_ACTIONS,
  adminAuditLog,
  channelAccounts,
  hasBanInForce,
  isActivePlaybook,
  messages,
  playbooks,
  replyDecisions,
  users,
} from "@leren/db";
import type { AdminAuditAction, Db } from "@leren/db";
import { IN_PROGRESS_STATUSES, STUCK_AFTER_MILLISECONDS } from "@leren/inbox";
import type { MessageStatus } from "@leren/inbox";
import type { SQL } from "drizzle-orm";
import { and, asc, count, desc, eq, gte, inArray, lt, max, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { PageQuery } from "./schema";

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

/** The most emails in progress that the pipelines page lists. */
const IN_PROGRESS_LIMIT = 50;

type Outcome = typeof replyDecisions.$inferSelect.outcome;

type PlaybookUsage = {
  uses: number;
  lastUsedAt: Date | null;
  byOutcome: Partial<Record<Outcome, number>>;
};

/** Who took an action of the audit log. An admin who was deleted since is no longer named. */
type Actor = "admin" | "command_line" | "deleted_admin";

function unused(): PlaybookUsage {
  return { uses: 0, lastUsedAt: null, byOutcome: {} };
}

/**
 * Counts the rows that match `condition`, as one column of a grouped or whole-table query. Without
 * a condition it counts every row.
 */
export function countWhere(condition: SQL | undefined) {
  return condition
    ? sql<number>`count(*) filter (where ${condition})`.mapWith(Number)
    : sql<number>`count(*)`.mapWith(Number);
}

function daysBefore(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_IN_MILLISECONDS);
}

function stuckBefore(now: Date): Date {
  return new Date(now.getTime() - STUCK_AFTER_MILLISECONDS);
}

/**
 * Leren at a glance: its users, mailboxes and playbooks, the emails waiting and in progress now,
 * and every email that Leren keeps (decision 0074) by status, by outcome and by failed delivery.
 */
export async function getOverview(db: Db, now = new Date()) {
  const stuck = and(
    inArray(messages.status, [...IN_PROGRESS_STATUSES]),
    lt(messages.statusChangedAt, stuckBefore(now)),
  );

  const [[userCounts], mailboxRows, statusRows, outcomeRows, [playbookCounts]] = await Promise.all([
    db
      .select({
        total: count(),
        newLast7Days: countWhere(gte(users.createdAt, daysBefore(now, 7))),
        newLast30Days: countWhere(gte(users.createdAt, daysBefore(now, 30))),
        banned: countWhere(hasBanInForce(now)),
      })
      .from(users),
    db
      .select({
        provider: channelAccounts.provider,
        status: channelAccounts.status,
        total: count(),
      })
      .from(channelAccounts)
      .groupBy(channelAccounts.provider, channelAccounts.status)
      .orderBy(asc(channelAccounts.provider), asc(channelAccounts.status)),
    db
      .select({ status: messages.status, total: count(), stuck: countWhere(stuck) })
      .from(messages)
      .groupBy(messages.status),
    db
      .select({
        outcome: replyDecisions.outcome,
        total: count(),
        deliveryFailed: countWhere(eq(replyDecisions.deliveryState, "failed")),
      })
      .from(replyDecisions)
      .groupBy(replyDecisions.outcome),
    db
      .select({
        total: count(),
        enabled: countWhere(eq(playbooks.enabled, true)),
        active: countWhere(isActivePlaybook(now)),
      })
      .from(playbooks),
  ]);

  const byStatus: Partial<Record<MessageStatus, number>> = {};
  let stuckEmails = 0;

  for (const row of statusRows) {
    byStatus[row.status] = row.total;
    stuckEmails += row.stuck;
  }

  const byOutcome: Partial<Record<Outcome, number>> = {};
  let deliveryFailed = 0;

  for (const row of outcomeRows) {
    byOutcome[row.outcome] = row.total;
    deliveryFailed += row.deliveryFailed;
  }

  return {
    users: userCounts ?? { total: 0, newLast7Days: 0, newLast30Days: 0, banned: 0 },
    mailboxes: mailboxRows,
    emails: {
      stuck: stuckEmails,
      byStatus,
      byOutcome,
      deliveryFailed,
    },
    playbooks: playbookCounts ?? { total: 0, enabled: 0, active: 0 },
  };
}

/**
 * The emails waiting or in progress across all users, oldest first, and the failed emails grouped
 * by reason. A failure reason is a code, such as `pipeline_error`, and never holds email content.
 */
export async function getPipelines(db: Db, now = new Date()) {
  const cutoff = stuckBefore(now);
  const inProgress = inArray(messages.status, [...IN_PROGRESS_STATUSES]);

  const [rows, [inProgressCount], failures] = await Promise.all([
    db
      .select({
        id: messages.id,
        userId: messages.userId,
        userEmail: users.email,
        status: messages.status,
        since: messages.statusChangedAt,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.userId))
      .where(inProgress)
      .orderBy(asc(messages.statusChangedAt), asc(messages.id))
      .limit(IN_PROGRESS_LIMIT),
    db.select({ total: count() }).from(messages).where(inProgress),
    db
      .select({
        reason: messages.statusReason,
        total: count(),
        lastAt: max(messages.statusChangedAt),
      })
      .from(messages)
      .where(eq(messages.status, "failed"))
      .groupBy(messages.statusReason)
      .orderBy(desc(count()), asc(messages.statusReason)),
  ]);

  return {
    inProgress: rows.map((row) => ({ ...row, stuck: row.since < cutoff })),
    inProgressTotal: inProgressCount?.total ?? 0,
    failures,
  };
}

/**
 * The playbooks of a user with their period status, how often the reply pipeline used each one,
 * when it last did, and the outcomes of those emails. Only the topic is shown, never the text (0013).
 */
export async function listPlaybookStats(db: Db, userId: string, now = new Date()) {
  const used = db
    .select({
      playbookId: sql<string>`unnest(${replyDecisions.playbookIds})`.as("playbook_id"),
      outcome: replyDecisions.outcome,
      createdAt: replyDecisions.createdAt,
    })
    .from(replyDecisions)
    .where(eq(replyDecisions.userId, userId))
    .as("used");

  const [rows, usageRows] = await Promise.all([
    db
      .select({
        id: playbooks.id,
        topic: playbooks.topic,
        enabled: playbooks.enabled,
        startsAt: playbooks.startsAt,
        endsAt: playbooks.endsAt,
        timezone: playbooks.timezone,
      })
      .from(playbooks)
      .where(eq(playbooks.userId, userId))
      .orderBy(asc(playbooks.topic), asc(playbooks.id)),
    db
      .select({
        playbookId: used.playbookId,
        outcome: used.outcome,
        total: count(),
        lastUsedAt: max(used.createdAt),
      })
      .from(used)
      .groupBy(used.playbookId, used.outcome),
  ]);

  const usageOf = new Map<string, PlaybookUsage>();

  for (const usageRow of usageRows) {
    const usage = usageOf.get(usageRow.playbookId) ?? unused();

    usage.uses += usageRow.total;
    usage.byOutcome[usageRow.outcome] = usageRow.total;

    if (usageRow.lastUsedAt && (!usage.lastUsedAt || usageRow.lastUsedAt > usage.lastUsedAt)) {
      usage.lastUsedAt = usageRow.lastUsedAt;
    }

    usageOf.set(usageRow.playbookId, usage);
  }

  return rows.map((row) => ({
    ...row,
    periodStatus: getAutoReplyStatus(row, now),
    ...(usageOf.get(row.id) ?? unused()),
  }));
}

/**
 * A page of the admin audit log, newest first. `actor` says who acted: an admin, who is named, the
 * command line, or an admin who was deleted since.
 */
export async function listAuditLog(db: Db, { page, pageSize }: PageQuery) {
  const admins = alias(users, "admins");

  const [entries, [total]] = await Promise.all([
    db
      .select({
        id: adminAuditLog.id,
        action: adminAuditLog.action,
        adminEmail: admins.email,
        targetUserId: adminAuditLog.targetUserId,
        targetEmail: adminAuditLog.targetEmail,
        reason: adminAuditLog.reason,
        createdAt: adminAuditLog.createdAt,
      })
      .from(adminAuditLog)
      .leftJoin(admins, eq(admins.id, adminAuditLog.adminUserId))
      .orderBy(desc(adminAuditLog.createdAt), desc(adminAuditLog.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ value: count() }).from(adminAuditLog),
  ]);

  return {
    entries: entries.map(({ adminEmail, ...entry }) => ({
      ...entry,
      adminEmail,
      actor: actorOf(entry.action, adminEmail),
    })),
    total: total?.value ?? 0,
    page,
    pageSize,
  };
}

function actorOf(action: AdminAuditAction, adminEmail: string | null): Actor {
  if (adminEmail) {
    return "admin";
  }

  return (COMMAND_LINE_AUDIT_ACTIONS as readonly AdminAuditAction[]).includes(action)
    ? "command_line"
    : "deleted_admin";
}
