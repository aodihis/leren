import { getAutoReplyStatus } from "@leren/auto-reply";
import { emailTemplates, playbooks } from "@leren/db";
import type { Db } from "@leren/db";
import { and, desc, eq, isNotNull } from "drizzle-orm";

import type { EmailTemplateInput } from "./schema";

type EmailTemplateRow = typeof emailTemplates.$inferSelect;

type PlaybookUsage = Pick<
  typeof playbooks.$inferSelect,
  "id" | "topic" | "enabled" | "startsAt" | "endsAt" | "emailTemplateId"
>;

export type EmailTemplateView = ReturnType<typeof toView>;

/**
 * Converts a row to the API representation with the playbooks that choose it. `inUse` marks a
 * playbook that is enabled and not past its period, which can still reply with the email template.
 */
function toView(row: EmailTemplateRow, usage: PlaybookUsage[], now: Date) {
  return {
    id: row.id,
    name: row.name,
    body: row.body,
    updatedAt: row.updatedAt.toISOString(),
    playbooks: usage.map((playbook) => ({
      id: playbook.id,
      topic: playbook.topic,
      inUse: playbook.enabled && getAutoReplyStatus(playbook, now) !== "expired",
    })),
  };
}

/** Lists the user's playbooks that choose an email template, or the one template `id` when given. */
async function listUsage(db: Db, userId: string, id?: string): Promise<PlaybookUsage[]> {
  return db
    .select({
      id: playbooks.id,
      topic: playbooks.topic,
      enabled: playbooks.enabled,
      startsAt: playbooks.startsAt,
      endsAt: playbooks.endsAt,
      emailTemplateId: playbooks.emailTemplateId,
    })
    .from(playbooks)
    .where(
      and(
        eq(playbooks.userId, userId),
        id === undefined ? isNotNull(playbooks.emailTemplateId) : eq(playbooks.emailTemplateId, id),
      ),
    )
    .orderBy(playbooks.topic);
}

/** Lists a user's email templates, newest first, each with the playbooks that choose it. */
export async function listEmailTemplates(db: Db, userId: string, now = new Date()) {
  const [rows, usage] = await Promise.all([
    db
      .select()
      .from(emailTemplates)
      .where(eq(emailTemplates.userId, userId))
      .orderBy(desc(emailTemplates.createdAt)),
    listUsage(db, userId),
  ]);

  const byTemplate = new Map<string | null, PlaybookUsage[]>();

  for (const playbook of usage) {
    const group = byTemplate.get(playbook.emailTemplateId);

    if (group) {
      group.push(playbook);
    } else {
      byTemplate.set(playbook.emailTemplateId, [playbook]);
    }
  }

  return rows.map((row) => toView(row, byTemplate.get(row.id) ?? [], now));
}

/** Creates an email template owned by `userId`. The input is already sanitized by the schema. */
export async function createEmailTemplate(
  db: Db,
  userId: string,
  input: EmailTemplateInput,
  now = new Date(),
): Promise<EmailTemplateView> {
  const [created] = await db
    .insert(emailTemplates)
    .values({ ...input, userId })
    .returning();

  return toView(created, [], now);
}

/**
 * Replaces the name and the body of an email template. Returns `null`, and writes nothing, when the
 * user has no such email template.
 */
export async function updateEmailTemplate(
  db: Db,
  userId: string,
  id: string,
  input: EmailTemplateInput,
  now = new Date(),
): Promise<EmailTemplateView | null> {
  const [updated] = await db
    .update(emailTemplates)
    .set({ ...input, updatedAt: now })
    .where(and(eq(emailTemplates.id, id), eq(emailTemplates.userId, userId)))
    .returning();

  return updated ? toView(updated, await listUsage(db, userId, id), now) : null;
}

/**
 * Deletes an email template. The playbooks that chose it lose it by `ON DELETE SET NULL` and reply
 * without one (decision 0072). Returns whether an email template owned by `userId` was deleted.
 */
export async function deleteEmailTemplate(db: Db, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(emailTemplates)
    .where(and(eq(emailTemplates.id, id), eq(emailTemplates.userId, userId)))
    .returning({ id: emailTemplates.id });

  return deleted.length > 0;
}
