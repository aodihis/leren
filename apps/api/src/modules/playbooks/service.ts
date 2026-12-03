import { getAutoReplyStatus } from "@leren/auto-reply";
import {
  channelAccounts,
  emailTemplates,
  playbookSenderEntries,
  playbooks,
  replyConditions,
} from "@leren/db";
import type { Db } from "@leren/db";
import { isKnowledgeUsable } from "@leren/knowledge";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { escapeLike } from "../../escape-like";
import type { PlaybookInput, PlaybookListQuery, ReplyConditionsInput } from "./schema";

type PlaybookRow = typeof playbooks.$inferSelect;

type ConditionsRow = typeof replyConditions.$inferSelect;

export type PlaybookView = ReturnType<typeof toView>;

/**
 * The outcome of changing a playbook. `not_found` means that the playbook does not exist or belongs
 * to another user.
 */
export type PlaybookResult = { status: "saved"; playbook: PlaybookView } | { status: "not_found" };

/**
 * Converts the stored rows to the API representation, with one conditions entry per channel. The
 * period status and `usable` are derived from `now` and are never stored.
 */
function toView(playbook: PlaybookRow, conditions: ConditionsRow[], now: Date) {
  return {
    id: playbook.id,
    topic: playbook.topic,
    information: playbook.information,
    instruction: playbook.instruction,
    startsAt: playbook.startsAt?.toISOString() ?? null,
    endsAt: playbook.endsAt?.toISOString() ?? null,
    timezone: playbook.timezone,
    enabled: playbook.enabled,
    emailTemplateId: playbook.emailTemplateId,
    periodStatus: getAutoReplyStatus(playbook, now),
    usable: isKnowledgeUsable(playbook, now),
    conditions: conditions
      .toSorted((a, b) => a.channel.localeCompare(b.channel))
      .map(
        (row) =>
          ({
            ...row.settings,
            channel: row.channel,
            channelAccountId: row.channelAccountId,
          }) as ReplyConditionsInput,
      ),
  };
}

/**
 * Splits a request body into the columns of the playbook and the conditions rows. The channel is a
 * column of its own and is not repeated in the settings.
 */
function toRows(input: PlaybookInput) {
  return {
    playbook: {
      enabled: input.enabled,
      topic: input.topic,
      information: input.information,
      instruction: input.instruction,
      startsAt: input.startsAt ? new Date(input.startsAt) : null,
      endsAt: input.endsAt ? new Date(input.endsAt) : null,
      timezone: input.timezone,
      emailTemplateId: input.emailTemplateId,
    },
    conditions: input.conditions.map(({ channel, channelAccountId, ...settings }) => ({
      channel,
      channelAccountId: channelAccountId ?? null,
      settings,
    })),
  };
}

/**
 * Thrown when a playbook names something that it may not use. `field` is the request field that the
 * message belongs to, and the message is written for the user. The write is rolled back.
 */
export class PlaybookReferenceError extends Error {
  constructor(
    readonly field: "channelAccountId" | "emailTemplateId",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Thrown when a playbook names a channel account that does not exist, belongs to another user, is on
 * another channel than the conditions that name it, or is not active while the playbook is on. The
 * message is written for the user. The write is rolled back.
 */
export class ChannelAccountUnavailableError extends PlaybookReferenceError {
  constructor() {
    super("channelAccountId", "Choose one of your own connected accounts");
    this.name = "ChannelAccountUnavailableError";
  }
}

/**
 * Thrown when a playbook names an email template that does not exist or belongs to another user.
 * The message is written for the user. The write is rolled back.
 */
export class EmailTemplateUnavailableError extends PlaybookReferenceError {
  constructor() {
    super("emailTemplateId", "Choose one of your own email templates");
    this.name = "EmailTemplateUnavailableError";
  }
}

/**
 * Checks, inside the write's transaction, that the email template that a playbook names belongs to
 * `userId`. The row is locked `FOR KEY SHARE`, so a concurrent delete waits and then clears the
 * reference. An unset or null id needs no check.
 */
async function assertEmailTemplateAvailable(
  tx: Pick<Db, "select">,
  userId: string,
  emailTemplateId: string | null | undefined,
): Promise<void> {
  if (!emailTemplateId) {
    return;
  }

  const [template] = await tx
    .select({ id: emailTemplates.id })
    .from(emailTemplates)
    .where(and(eq(emailTemplates.id, emailTemplateId), eq(emailTemplates.userId, userId)))
    .for("key share");

  if (!template) {
    throw new EmailTemplateUnavailableError();
  }
}

/**
 * Thrown when an enabled playbook has conditions for a channel and does not name a channel account
 * for them (decision 0044). The message is written for the user. The write is rolled back.
 */
export class ChannelAccountRequiredError extends PlaybookReferenceError {
  constructor() {
    super(
      "channelAccountId",
      "Choose the account that this playbook answers on, or turn the playbook off",
    );
    this.name = "ChannelAccountRequiredError";
  }
}

/**
 * Checks, inside the write's transaction, that every account named by `conditions` belongs to
 * `userId` and is on the entry's channel. An enabled playbook must name one per entry, active when
 * `requireActive` is set (decision 0044). Rows are locked `FOR KEY SHARE`, so a concurrent
 * disconnect waits, then clears the reference.
 */
async function assertAccountsAvailable(
  tx: Pick<Db, "select">,
  userId: string,
  conditions: { channel: string; channelAccountId: string | null }[],
  rule: { enabled: boolean; requireActive: boolean },
): Promise<void> {
  for (const entry of conditions) {
    if (entry.channelAccountId === null) {
      if (rule.enabled) {
        throw new ChannelAccountRequiredError();
      }

      continue;
    }

    const [account] = await tx
      .select({ id: channelAccounts.id })
      .from(channelAccounts)
      .where(
        and(
          eq(channelAccounts.id, entry.channelAccountId),
          eq(channelAccounts.userId, userId),
          eq(channelAccounts.channel, entry.channel),
          rule.requireActive ? eq(channelAccounts.status, "active") : undefined,
        ),
      )
      .for("key share");

    if (!account) {
      throw new ChannelAccountUnavailableError();
    }
  }
}

/**
 * The sender allowlist entries that the email conditions apply, which are the rows of
 * `playbook_sender_entries`. A playbook that answers any sender has none, even when an allowlist
 * is stored. They are unique, because the table has one row for each entry.
 */
function toSenderEntries(conditions: { channel: string; settings: Record<string, unknown> }[]) {
  const email = conditions.find((entry) => entry.channel === "email");

  if (email?.settings.senderMode !== "allowlist") {
    return [];
  }

  return [...new Set((email.settings.senderAllowlist ?? []) as string[])];
}

/**
 * Replaces the stored sender entries of a playbook with those of its conditions. It runs in the
 * transaction that writes the conditions, so the entries never differ from the allowlist.
 */
async function replaceSenderEntries(
  tx: Pick<Db, "insert" | "delete">,
  playbookId: string,
  conditions: { channel: string; settings: Record<string, unknown> }[],
): Promise<void> {
  await tx.delete(playbookSenderEntries).where(eq(playbookSenderEntries.playbookId, playbookId));

  const entries = toSenderEntries(conditions);

  if (entries.length > 0) {
    await tx.insert(playbookSenderEntries).values(entries.map((entry) => ({ playbookId, entry })));
  }
}

/**
 * The condition that a playbook shows `status`. A disabled playbook shows `disabled`, and an enabled
 * one shows the status of its period, whose bounds are inclusive as in `getAutoReplyStatus`.
 */
function statusCondition(status: PlaybookListQuery["status"], now: Date) {
  switch (status) {
    case "disabled": {
      return eq(playbooks.enabled, false);
    }

    case "scheduled": {
      return and(eq(playbooks.enabled, true), gt(playbooks.startsAt, now));
    }

    case "expired": {
      return and(eq(playbooks.enabled, true), lt(playbooks.endsAt, now));
    }

    case "active": {
      return and(
        eq(playbooks.enabled, true),
        or(isNull(playbooks.startsAt), lte(playbooks.startsAt, now)),
        or(isNull(playbooks.endsAt), gte(playbooks.endsAt, now)),
      );
    }

    default: {
      return undefined;
    }
  }
}

/**
 * The condition that a playbook would answer any of the senders: it answers any sender, or its
 * allowlist names one. An address also matches the `@domain` entry of its domain, and a `@domain`
 * also matches the addresses of that domain.
 */
function senderCondition(db: Db, senders: readonly string[]) {
  const exact = senders.flatMap((sender) =>
    sender.startsWith("@") ? [sender] : [sender, `@${sender.split("@")[1] ?? ""}`],
  );

  const domains = senders.filter((sender) => sender.startsWith("@"));

  const answersAnyone = db
    .select({ id: replyConditions.playbookId })
    .from(replyConditions)
    .where(
      and(
        eq(replyConditions.channel, "email"),
        sql`${replyConditions.settings}->>'senderMode' = 'any'`,
      ),
    );

  const namesSender = db
    .select({ id: playbookSenderEntries.playbookId })
    .from(playbookSenderEntries)
    .where(
      or(
        inArray(playbookSenderEntries.entry, exact),
        ...domains.map((domain) => like(playbookSenderEntries.entry, `%${escapeLike(domain)}`)),
      ),
    );

  return or(inArray(playbooks.id, answersAnyone), inArray(playbooks.id, namesSender));
}

/**
 * Lists a user's playbooks, newest first, narrowed by the optional filters. The query is scoped to
 * `userId`. The `usable` filter applies the same rule as retrieval does.
 */
export async function listPlaybooks(
  db: Db,
  userId: string,
  filters: PlaybookListQuery = {},
  now = new Date(),
) {
  const rows = await db
    .select()
    .from(playbooks)
    .where(
      and(
        eq(playbooks.userId, userId),
        filters.enabled ? eq(playbooks.enabled, filters.enabled === "true") : undefined,
        filters.q ? ilike(playbooks.topic, `%${escapeLike(filters.q)}%`) : undefined,
        statusCondition(filters.status, now),
        filters.since
          ? or(isNull(playbooks.endsAt), gte(playbooks.endsAt, filters.since))
          : undefined,
        filters.until
          ? or(isNull(playbooks.startsAt), lt(playbooks.startsAt, filters.until))
          : undefined,
        filters.sender?.length ? senderCondition(db, filters.sender) : undefined,
        filters.replyMode
          ? exists(
              db
                .select({ one: sql`1` })
                .from(replyConditions)
                .where(
                  and(
                    eq(replyConditions.playbookId, playbooks.id),
                    eq(replyConditions.channel, "email"),
                    sql`${replyConditions.settings}->>'replyMode' = ${filters.replyMode}`,
                  ),
                ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(playbooks.createdAt));

  const conditions =
    rows.length === 0
      ? []
      : await db
          .select()
          .from(replyConditions)
          .where(
            inArray(
              replyConditions.playbookId,
              rows.map((row) => row.id),
            ),
          );

  const views = rows.map((row) =>
    toView(
      row,
      conditions.filter((entry) => entry.playbookId === row.id),
      now,
    ),
  );

  return filters.usable ? views.filter((view) => view.usable) : views;
}

/** The most suggestions that one list of sender suggestions holds. */
const SUGGESTION_LIMIT = 10;

export type SenderSuggestions = {
  addresses: { value: string; count: number }[];
  domains: { value: string; count: number }[];
};

/**
 * Suggests the sender entries of the user's playbooks that contain `search`, most used first: the
 * addresses, and the domains as `@domain`. The leading `@` of a search is ignored, so a search for a
 * domain finds both kinds.
 */
export async function suggestSenders(
  db: Db,
  userId: string,
  search: string,
): Promise<SenderSuggestions> {
  const pattern = `%${escapeLike(search.replace(/^@/, ""))}%`;

  const top = (isDomain: boolean) =>
    db
      .select({ value: playbookSenderEntries.entry, count: count() })
      .from(playbookSenderEntries)
      .innerJoin(playbooks, eq(playbooks.id, playbookSenderEntries.playbookId))
      .where(
        and(
          eq(playbooks.userId, userId),
          isDomain
            ? sql`${playbookSenderEntries.entry} like '@%'`
            : sql`${playbookSenderEntries.entry} not like '@%'`,
          ilike(playbookSenderEntries.entry, pattern),
        ),
      )
      .groupBy(playbookSenderEntries.entry)
      .orderBy(desc(count()), asc(playbookSenderEntries.entry))
      .limit(SUGGESTION_LIMIT);

  const [addresses, domains] = await Promise.all([top(false), top(true)]);

  return { addresses, domains };
}

/**
 * Returns one playbook, or `null` when it does not exist or belongs to another user. The two cases
 * are indistinguishable, so a caller cannot learn which IDs exist.
 */
export async function getPlaybook(db: Db, userId: string, id: string, now = new Date()) {
  const [row] = await db
    .select()
    .from(playbooks)
    .where(and(eq(playbooks.id, id), eq(playbooks.userId, userId)));

  if (!row) {
    return null;
  }

  const conditions = await db
    .select()
    .from(replyConditions)
    .where(eq(replyConditions.playbookId, id));

  return toView(row, conditions, now);
}

/**
 * Creates a playbook and its conditions in one transaction, owned by `userId`. Throws
 * `ChannelAccountUnavailableError` when a condition names an account that `userId` may not use, and
 * `EmailTemplateUnavailableError` when the email template is not one of theirs.
 */
export async function createPlaybook(
  db: Db,
  userId: string,
  input: PlaybookInput,
  now = new Date(),
): Promise<PlaybookView> {
  const { playbook, conditions } = toRows(input);

  return db.transaction(async (tx) => {
    await assertAccountsAvailable(tx, userId, conditions, {
      enabled: playbook.enabled,
      requireActive: playbook.enabled,
    });
    await assertEmailTemplateAvailable(tx, userId, playbook.emailTemplateId);

    const [created] = await tx
      .insert(playbooks)
      .values({ ...playbook, userId })
      .returning();

    const createdConditions = await tx
      .insert(replyConditions)
      .values(conditions.map((entry) => ({ ...entry, playbookId: created.id })))
      .returning();

    await replaceSenderEntries(tx, created.id, conditions);

    return toView(created, createdConditions, now);
  });
}

/**
 * Replaces a playbook and its conditions. A channel that the input leaves out loses its conditions.
 * A revoked account may stay unless the replacement turns the playbook on. Returns `not_found`, and
 * writes nothing, when the user has no such playbook.
 */
export async function updatePlaybook(
  db: Db,
  userId: string,
  id: string,
  input: PlaybookInput,
  now = new Date(),
): Promise<PlaybookResult> {
  const { playbook, conditions } = toRows(input);

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ enabled: playbooks.enabled })
      .from(playbooks)
      .where(and(eq(playbooks.id, id), eq(playbooks.userId, userId)))
      .for("update");

    if (!current) {
      return { status: "not_found" };
    }

    await assertAccountsAvailable(tx, userId, conditions, {
      enabled: playbook.enabled,
      requireActive: playbook.enabled && !current.enabled,
    });
    await assertEmailTemplateAvailable(tx, userId, playbook.emailTemplateId);

    const [updated] = await tx
      .update(playbooks)
      .set({ ...playbook, updatedAt: now })
      .where(and(eq(playbooks.id, id), eq(playbooks.userId, userId)))
      .returning();

    if (!updated) {
      return { status: "not_found" };
    }

    await tx.delete(replyConditions).where(
      and(
        eq(replyConditions.playbookId, id),
        notInArray(
          replyConditions.channel,
          conditions.map((entry) => entry.channel),
        ),
      ),
    );

    const updatedConditions = await tx
      .insert(replyConditions)
      .values(conditions.map((entry) => ({ ...entry, playbookId: id })))
      .onConflictDoUpdate({
        target: [replyConditions.playbookId, replyConditions.channel],
        set: {
          settings: sql`excluded.settings`,
          channelAccountId: sql`excluded.channel_account_id`,
          updatedAt: now,
        },
      })
      .returning();

    await replaceSenderEntries(tx, id, conditions);

    return { status: "saved", playbook: toView(updated, updatedConditions, now) };
  });
}

/**
 * Turns a playbook on or off. Turning it on requires every channel to name an active account of the
 * owner, and throws `ChannelAccountRequiredError` or `ChannelAccountUnavailableError` otherwise
 * (decision 0044). Returns `not_found` when the user has no such playbook.
 */
export async function setPlaybookEnabled(
  db: Db,
  userId: string,
  id: string,
  enabled: boolean,
  now = new Date(),
): Promise<PlaybookResult> {
  const updated = await db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: playbooks.id })
      .from(playbooks)
      .where(and(eq(playbooks.id, id), eq(playbooks.userId, userId)))
      .for("update");

    if (!owned) {
      return false;
    }

    if (enabled) {
      const conditions = await tx
        .select({
          channel: replyConditions.channel,
          channelAccountId: replyConditions.channelAccountId,
        })
        .from(replyConditions)
        .where(eq(replyConditions.playbookId, id));

      await assertAccountsAvailable(tx, userId, conditions, { enabled: true, requireActive: true });
    }

    await tx.update(playbooks).set({ enabled, updatedAt: now }).where(eq(playbooks.id, id));

    return true;
  });

  const view = updated ? await getPlaybook(db, userId, id, now) : null;

  return view ? { status: "saved", playbook: view } : { status: "not_found" };
}

/** A connected account of a user, as the assistant needs to choose between them. */
export type ActiveAccount = { id: string; label: string };

/**
 * Lists the user's active accounts on a channel, oldest first. A playbook that is on can only name
 * one of these (decision 0044).
 */
export async function listActiveAccounts(
  db: Db,
  userId: string,
  channel: string,
): Promise<ActiveAccount[]> {
  return db
    .select({ id: channelAccounts.id, label: channelAccounts.label })
    .from(channelAccounts)
    .where(
      and(
        eq(channelAccounts.userId, userId),
        eq(channelAccounts.channel, channel),
        eq(channelAccounts.status, "active"),
      ),
    )
    .orderBy(asc(channelAccounts.createdAt));
}

/**
 * Deletes a playbook and, by cascade, its conditions. Returns whether a playbook owned by `userId`
 * was deleted.
 */
export async function deletePlaybook(db: Db, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(playbooks)
    .where(and(eq(playbooks.id, id), eq(playbooks.userId, userId)))
    .returning({ id: playbooks.id });

  return deleted.length > 0;
}
