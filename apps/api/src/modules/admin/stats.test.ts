import {
  adminAuditLog,
  channelAccounts,
  messages,
  playbooks,
  replyDecisions,
  users,
} from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getOverview, getPipelines, listAuditLog, listPlaybookStats } from "./stats";

const NOW = new Date();
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Values that an admin must never see. Each appears in a row that the statistics read. */
const PRIVATE = ["private-subject", "private-sender@example.com", "private-reply-body"];

function ago(milliseconds: number): Date {
  return new Date(NOW.getTime() - milliseconds);
}

describe("admin statistics", () => {
  let database: TestDatabase;
  let memberId: string;
  let otherId: string;
  let refundsId: string;
  let shippingId: string;

  const addUser = async (email: string, values: Partial<typeof users.$inferInsert> = {}) => {
    const [user] = await database.db
      .insert(users)
      .values({ email, name: "", emailVerified: true, ...values })
      .returning({ id: users.id });

    return user?.id ?? "";
  };

  const addMessage = async (
    userId: string,
    status: typeof messages.$inferInsert.status,
    values: Partial<typeof messages.$inferInsert> = {},
  ) => {
    const [message] = await database.db
      .insert(messages)
      .values({
        userId,
        channel: "email",
        provider: "google",
        providerMessageId: crypto.randomUUID(),
        fromAddress: "private-sender@example.com",
        subject: "private-subject",
        body: "body",
        receivedAt: ago(DAY),
        status,
        statusChangedAt: ago(MINUTE),
        ...values,
      })
      .returning({ id: messages.id });

    return message?.id ?? "";
  };

  const addDecision = async (
    userId: string,
    values: Pick<typeof replyDecisions.$inferInsert, "outcome" | "playbookIds"> &
      Partial<typeof replyDecisions.$inferInsert>,
  ) => {
    const messageId = await addMessage(
      userId,
      values.outcome === "answer" ? "drafted" : "escalated",
    );

    await database.db
      .insert(replyDecisions)
      .values({ messageId, userId, body: "private-reply-body", ...values });
  };

  beforeAll(async () => {
    database = await createTestDatabase();

    memberId = await addUser("member@example.com", { createdAt: ago(3 * DAY) });
    otherId = await addUser("other@example.com", { createdAt: ago(20 * DAY) });
    await addUser("old@example.com", { createdAt: ago(60 * DAY) });
    await addUser("banned@example.com", { banned: true, createdAt: ago(60 * DAY) });
    await addUser("ban-over@example.com", {
      banned: true,
      banExpires: ago(DAY),
      createdAt: ago(60 * DAY),
    });

    await database.db.insert(channelAccounts).values([
      {
        userId: memberId,
        channel: "email",
        provider: "google",
        providerAccountId: "a",
        label: "x",
        credentials: "x",
      },
      {
        userId: otherId,
        channel: "email",
        provider: "google",
        providerAccountId: "b",
        label: "x",
        credentials: "x",
      },
      {
        userId: otherId,
        channel: "email",
        provider: "microsoft",
        providerAccountId: "c",
        label: "x",
        credentials: "x",
        status: "revoked",
      },
    ]);

    const [refunds, shipping] = await database.db
      .insert(playbooks)
      .values([
        { userId: memberId, topic: "Refunds", information: "x", timezone: "UTC" },
        {
          userId: memberId,
          topic: "Shipping",
          information: "x",
          timezone: "UTC",
          endsAt: ago(DAY),
        },
        {
          userId: otherId,
          topic: "Holidays",
          information: "x",
          timezone: "UTC",
          enabled: false,
        },
      ])
      .returning({ id: playbooks.id });

    refundsId = refunds?.id ?? "";
    shippingId = shipping?.id ?? "";

    await addMessage(otherId, "received", { statusChangedAt: ago(3 * 60 * MINUTE) });
    await addMessage(memberId, "queued", { statusChangedAt: ago(2 * 60 * MINUTE) });
    await addMessage(otherId, "processing", { statusChangedAt: ago(5 * MINUTE) });
    await addMessage(memberId, "failed", { statusReason: "pipeline_error" });
    await addMessage(otherId, "failed", { statusReason: "pipeline_error" });
    await addMessage(otherId, "failed", { statusReason: "account_unavailable" });

    await addDecision(memberId, { outcome: "answer", playbookIds: [refundsId] });
    await addDecision(memberId, {
      outcome: "answer",
      playbookIds: [refundsId, shippingId],
      deliveryMode: "send",
      deliveryState: "failed",
      deliveryError: "delivery_rejected",
      createdAt: ago(10 * MINUTE),
    });
    await addDecision(memberId, { outcome: "escalate", playbookIds: [refundsId] });
    await addDecision(otherId, { outcome: "ignore", playbookIds: [] });
  });

  afterAll(async () => {
    await database.drop();
  });

  it("sums up users, mailboxes, emails and playbooks", async () => {
    const overview = await getOverview(database.db, NOW);

    expect(overview).toEqual({
      users: { total: 5, newLast7Days: 1, newLast30Days: 2, banned: 1 },
      mailboxes: [
        { provider: "google", status: "active", total: 2 },
        { provider: "microsoft", status: "revoked", total: 1 },
      ],
      emails: {
        stuck: 2,
        byStatus: { received: 1, queued: 1, processing: 1, failed: 3, drafted: 2, escalated: 2 },
        byOutcome: { answer: 2, escalate: 1, ignore: 1 },
        deliveryFailed: 1,
      },
      playbooks: { total: 3, enabled: 2, active: 1 },
    });
  });

  it("lists the emails in progress oldest first, and groups the failures by reason", async () => {
    const pipelines = await getPipelines(database.db, NOW);

    expect(pipelines).toEqual({
      inProgress: [
        {
          id: expect.any(String),
          userId: otherId,
          userEmail: "other@example.com",
          status: "received",
          since: ago(3 * 60 * MINUTE),
          stuck: true,
        },
        {
          id: expect.any(String),
          userId: memberId,
          userEmail: "member@example.com",
          status: "queued",
          since: ago(2 * 60 * MINUTE),
          stuck: true,
        },
        {
          id: expect.any(String),
          userId: otherId,
          userEmail: "other@example.com",
          status: "processing",
          since: ago(5 * MINUTE),
          stuck: false,
        },
      ],
      inProgressTotal: 3,
      failures: [
        { reason: "pipeline_error", total: 2, lastAt: ago(MINUTE) },
        { reason: "account_unavailable", total: 1, lastAt: ago(MINUTE) },
      ],
    });
    expectNothingPrivate(pipelines);
  });

  it("counts how the reply pipeline used each of a user's playbooks", async () => {
    const stats = await listPlaybookStats(database.db, memberId, NOW);

    expect(stats).toEqual([
      {
        id: refundsId,
        topic: "Refunds",
        enabled: true,
        startsAt: null,
        endsAt: null,
        timezone: "UTC",
        periodStatus: "active",
        uses: 3,
        lastUsedAt: expect.any(Date),
        byOutcome: { answer: 2, escalate: 1 },
      },
      {
        id: shippingId,
        topic: "Shipping",
        enabled: true,
        startsAt: null,
        endsAt: ago(DAY),
        timezone: "UTC",
        periodStatus: "expired",
        uses: 1,
        lastUsedAt: ago(10 * MINUTE),
        byOutcome: { answer: 1 },
      },
    ]);
    expectNothingPrivate(stats);
  });

  it("shows a playbook that was never used with no uses", async () => {
    const [holidays] = await listPlaybookStats(database.db, otherId, NOW);

    expect(holidays).toMatchObject({ topic: "Holidays", uses: 0, lastUsedAt: null, byOutcome: {} });
  });

  it("pages through the audit log newest first and says who acted", async () => {
    const adminId = await addUser("admin@example.com", { role: "admin" });

    await database.db.insert(adminAuditLog).values([
      {
        action: "user.signed_out",
        targetUserId: memberId,
        targetEmail: "member@example.com",
        createdAt: ago(3 * DAY),
      },
      {
        action: "admin.created_by_cli",
        targetUserId: adminId,
        targetEmail: "admin@example.com",
        createdAt: ago(2 * DAY),
      },
      {
        adminUserId: adminId,
        action: "user.banned",
        targetUserId: memberId,
        targetEmail: "member@example.com",
        reason: "Spam",
        createdAt: ago(DAY),
      },
    ]);

    const first = await listAuditLog(database.db, { page: 1, pageSize: 1 });
    const second = await listAuditLog(database.db, { page: 2, pageSize: 1 });
    const third = await listAuditLog(database.db, { page: 3, pageSize: 1 });

    expect(first).toEqual({
      entries: [
        {
          id: expect.any(String),
          action: "user.banned",
          adminEmail: "admin@example.com",
          actor: "admin",
          targetUserId: memberId,
          targetEmail: "member@example.com",
          reason: "Spam",
          createdAt: ago(DAY),
        },
      ],
      total: 3,
      page: 1,
      pageSize: 1,
    });
    expect(second.entries).toEqual([
      expect.objectContaining({ action: "admin.created_by_cli", actor: "command_line" }),
    ]);
    expect(third.entries).toEqual([
      expect.objectContaining({
        action: "user.signed_out",
        adminEmail: null,
        actor: "deleted_admin",
      }),
    ]);
  });
});

function expectNothingPrivate(value: unknown) {
  const text = JSON.stringify(value);

  for (const secret of PRIVATE) {
    expect(text).not.toContain(secret);
  }
}
