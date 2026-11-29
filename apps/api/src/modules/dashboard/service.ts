import { messages, playbooks, replyDecisions } from "@leren/db";
import type { Db } from "@leren/db";
import { GATE_SKIP_REASONS } from "@leren/inbox";
import type { SQL } from "drizzle-orm";
import { and, count, desc, eq, gte, isNull, lte, ne, notInArray, or, sql } from "drizzle-orm";

const RECENT_FAILURES = 5;
const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

/** The number of rows for each value of a column, keyed by the value. A value without rows is absent. */
type Counts<Key extends string> = Partial<Record<Key, number>>;

type Status = typeof messages.$inferSelect.status;

type Outcome = typeof replyDecisions.$inferSelect.outcome;

type DeliveryState = NonNullable<typeof replyDecisions.$inferSelect.deliveryState>;

/** Turns grouped rows into counts and skips the group of rows whose value is null. */
function toCounts<Key extends string>(rows: { key: Key | null; total: number }[]): Counts<Key> {
  const counts: Counts<Key> = {};

  for (const { key, total } of rows) {
    if (key !== null) {
      counts[key] = total;
    }
  }

  return counts;
}

function sum(counts: Counts<string>): number {
  let total = 0;

  for (const value of Object.values(counts)) {
    total += value ?? 0;
  }

  return total;
}

/**
 * Counts the decisions of the messages that match `where`, grouped by outcome and by delivery
 * state. A decision that has no delivery state is not counted in `byDeliveryState`.
 */
async function countDecisions(db: Db, where: SQL | undefined) {
  const [byOutcome, byDeliveryState] = await Promise.all([
    db
      .select({ key: replyDecisions.outcome, total: count() })
      .from(messages)
      .innerJoin(replyDecisions, eq(replyDecisions.messageId, messages.id))
      .where(where)
      .groupBy(replyDecisions.outcome),
    db
      .select({ key: replyDecisions.deliveryState, total: count() })
      .from(messages)
      .innerJoin(replyDecisions, eq(replyDecisions.messageId, messages.id))
      .where(where)
      .groupBy(replyDecisions.deliveryState),
  ]);

  return {
    byOutcome: toCounts<Outcome>(byOutcome),
    byDeliveryState: toCounts<DeliveryState>(byDeliveryState),
  };
}

/**
 * The counts of the messages that a user received inside a window (decision 0048), by status,
 * outcome and delivery state, leaving out an email that no playbook handled (decision 0073). A value
 * that no message has is absent. `failures` lists the newest failed messages and deliveries.
 */
export async function getOverview(db: Db, userId: string, days: number, now = new Date()) {
  const since = new Date(now.getTime() - days * DAY_IN_MILLISECONDS);
  const inWindow = and(eq(messages.userId, userId), gte(messages.receivedAt, since));

  const [byStatus, decisions, failures] = await Promise.all([
    db
      .select({ key: messages.status, total: count() })
      .from(messages)
      .where(
        and(
          inWindow,
          or(
            ne(messages.status, "not_applicable"),
            isNull(messages.statusReason),
            notInArray(messages.statusReason, [...GATE_SKIP_REASONS]),
          ),
        ),
      )
      .groupBy(messages.status),
    countDecisions(db, inWindow),
    db
      .select({ message: messages, decision: replyDecisions })
      .from(messages)
      .leftJoin(replyDecisions, eq(replyDecisions.messageId, messages.id))
      .where(
        and(
          inWindow,
          or(eq(messages.status, "failed"), eq(replyDecisions.deliveryState, "failed")),
        ),
      )
      .orderBy(desc(messages.receivedAt), desc(messages.id))
      .limit(RECENT_FAILURES),
  ]);

  const statusCounts = toCounts<Status>(byStatus);

  return {
    days,
    since: since.toISOString(),
    total: sum(statusCounts),
    byStatus: statusCounts,
    ...decisions,
    failures: failures.map(({ message, decision }) => ({
      id: message.id,
      from: message.fromAddress,
      subject: message.subject,
      receivedAt: message.receivedAt.toISOString(),
      status: message.status,
      statusReason: message.statusReason,
      deliveryState: decision?.deliveryState ?? null,
      deliveryError: decision?.deliveryError ?? null,
    })),
  };
}

/**
 * The report of one playbook for its period (decision 0048): the decisions that used it, grouped by
 * outcome and delivery state, and the replies that cite it. The status is `not_found` when the user
 * has no such playbook and `period_not_ended` while its period has not ended.
 */
export async function getPlaybookReport(db: Db, userId: string, id: string, now = new Date()) {
  const [playbook] = await db
    .select()
    .from(playbooks)
    .where(and(eq(playbooks.id, id), eq(playbooks.userId, userId)));

  if (!playbook) {
    return { status: "not_found" as const };
  }

  if (!playbook.endsAt || playbook.endsAt > now) {
    return { status: "period_not_ended" as const };
  }

  const inPeriod = and(
    eq(messages.userId, userId),
    sql`${id} = ANY(${replyDecisions.playbookIds})`,
    playbook.startsAt ? gte(messages.receivedAt, playbook.startsAt) : undefined,
    lte(messages.receivedAt, playbook.endsAt),
  );

  const [decisions, [cited]] = await Promise.all([
    countDecisions(db, inPeriod),
    db
      .select({ total: count() })
      .from(messages)
      .innerJoin(replyDecisions, eq(replyDecisions.messageId, messages.id))
      .where(and(inPeriod, sql`${id} = ANY(${replyDecisions.citations})`)),
  ]);

  return {
    status: "ready" as const,
    report: {
      playbook: {
        id: playbook.id,
        topic: playbook.topic,
        startsAt: playbook.startsAt?.toISOString() ?? null,
        endsAt: playbook.endsAt.toISOString(),
        timezone: playbook.timezone,
      },
      total: sum(decisions.byOutcome),
      cited: cited?.total ?? 0,
      ...decisions,
    },
  };
}
