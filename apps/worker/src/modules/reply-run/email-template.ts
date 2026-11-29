import { emailTemplates, playbooks } from "@leren/db";
import type { Db } from "@leren/db";
import { and, eq, inArray } from "drizzle-orm";

import { isPlaybookId } from "./delivery-mode";

/**
 * Returns the body of the email template of a reply from the playbooks that the run used (decision 0072): the
 * one email template of the owner that every such playbook names. A playbook without one, a
 * playbook that is gone or two different ones mean none.
 */
export async function chooseEmailTemplate(
  db: Db,
  userId: string,
  playbookIds: readonly string[],
): Promise<string | null> {
  if (playbookIds.length === 0 || !playbookIds.every(isPlaybookId)) {
    return null;
  }

  const rows = await db
    .select({ playbookId: playbooks.id, id: emailTemplates.id, body: emailTemplates.body })
    .from(playbooks)
    .leftJoin(
      emailTemplates,
      and(eq(emailTemplates.id, playbooks.emailTemplateId), eq(emailTemplates.userId, userId)),
    )
    .where(and(eq(playbooks.userId, userId), inArray(playbooks.id, [...playbookIds])));

  const [first] = rows;
  const shared = new Set(rows.map((row) => row.id));

  if (!first?.body || shared.size !== 1 || rows.length !== new Set(playbookIds).size) {
    return null;
  }

  return first.body;
}
