import { messages, replyDecisions, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deleteExpiredEmails,
  findStuckQueuedEmails,
  markRequeued,
  retentionCutoff,
} from "./service";

const NOW = new Date("2026-11-29T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

describe("deleteExpiredEmails", () => {
  let database: TestDatabase;
  let userId: string;

  const addMessage = async (daysAgo: number, status: "sent" | "queued" | "escalated" = "sent") => {
    const [row] = await database.db
      .insert(messages)
      .values({
        userId,
        channel: "email",
        provider: "mailpit",
        providerMessageId: crypto.randomUUID(),
        fromAddress: "sender@example.com",
        subject: `Received ${daysAgo} days ago`,
        body: "Body",
        receivedAt: NOW,
        createdAt: new Date(NOW.getTime() - daysAgo * DAY),
        status,
      })
      .returning({ id: messages.id });

    await database.db
      .insert(replyDecisions)
      .values({ messageId: row?.id ?? "", userId, outcome: "escalate" });

    return row?.id ?? "";
  };

  beforeAll(async () => {
    database = await createTestDatabase();

    const [user] = await database.db
      .insert(users)
      .values({ email: "owner@example.com" })
      .returning({ id: users.id });

    userId = user?.id ?? "";
  });

  afterAll(async () => {
    await database.drop();
  });

  it("deletes every email recorded before the cutoff with its decision, in batches, and keeps the rest", async () => {
    const recent = await addMessage(89);

    await addMessage(91);
    await addMessage(120, "queued");
    await addMessage(400, "escalated");

    const deleted = await deleteExpiredEmails(database.db, retentionCutoff(90, NOW), 2);

    expect(deleted).toBe(3);
    expect((await database.db.select().from(messages)).map((row) => row.id)).toEqual([recent]);
    expect((await database.db.select().from(replyDecisions)).map((row) => row.messageId)).toEqual([
      recent,
    ]);
  });

  it("finds the emails that have been queued for more than an hour", async () => {
    await database.db.delete(messages);

    const stuck = await addMessage(1, "queued");
    const recent = await addMessage(1, "queued");

    await addMessage(1, "sent");
    await database.db
      .update(messages)
      .set({ statusChangedAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000) })
      .where(eq(messages.id, stuck));
    await database.db
      .update(messages)
      .set({ statusChangedAt: new Date(NOW.getTime() - 10 * 60 * 1000) })
      .where(eq(messages.id, recent));

    expect(await findStuckQueuedEmails(database.db, NOW)).toEqual([stuck]);
  });

  it("does not find an email that was already sent to the gate again", async () => {
    await database.db.delete(messages);

    const stuck = await addMessage(1, "queued");

    await database.db
      .update(messages)
      .set({ statusChangedAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000) })
      .where(eq(messages.id, stuck));
    await markRequeued(database.db, [stuck], NOW);

    expect(await findStuckQueuedEmails(database.db, new Date(NOW.getTime() + DAY))).toEqual([]);
  });
});
