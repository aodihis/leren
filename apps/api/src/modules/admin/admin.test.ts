import {
  adminAuditLog,
  channelAccounts,
  mcpSessions,
  messages,
  playbooks,
  sessions,
  users,
} from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { createInMemoryEmailSender } from "@leren/email/testing";
import type { InMemoryEmailSender } from "@leren/email/testing";
import type { Logger } from "@leren/logger";
import { createInMemorySessionStorage } from "@leren/session-store/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { BACKOFFICE_CLIENT, CLIENT_HEADER, createAdmin, createAuth } from "../auth/service";

const ORIGIN = "http://localhost:5173";
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

/** Values that an admin must never see. Each appears in a row that belongs to the member. */
const PRIVATE = [
  "private-mailbox-label",
  "private-credentials",
  "private-playbook-information",
  "private-subject",
  "private-sender@example.com",
  "private-reply-instruction",
];

function createSilentLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    child: () => logger,
  };

  return logger;
}

const sessionCache = createInMemorySessionStorage();

describe("admin API", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let app: ReturnType<typeof createApp>;
  let adminId: string;
  let adminCookie: string;
  const requestKnowledgeIndex = vi.fn().mockResolvedValue(undefined);

  const send = (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const asAdmin = (method: string, path: string, body?: unknown) =>
    send(method, path, body, { cookie: adminCookie });

  const signIn = async (email: string, headers: Record<string, string> = {}) => {
    await send(
      "POST",
      "/api/auth/email-otp/send-verification-otp",
      { email, type: "sign-in" },
      headers,
    );

    const otp = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];
    const response = await send("POST", "/api/auth/sign-in/email-otp", { email, otp }, headers);

    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");

    return { status: response.status, cookie };
  };

  /** Signs a new member in and gives them a mailbox, a playbook, emails, a token and a chat. */
  const addMember = async (email: string) => {
    const { cookie } = await signIn(email);
    const [user] = await database.db.select().from(users).where(eq(users.email, email));
    const userId = user?.id ?? "";

    await database.db
      .update(users)
      .set({ replyInstruction: "private-reply-instruction" })
      .where(eq(users.id, userId));

    const [account] = await database.db
      .insert(channelAccounts)
      .values({
        userId,
        channel: "email",
        provider: "google",
        providerAccountId: email,
        label: "private-mailbox-label",
        credentials: "private-credentials",
      })
      .returning({ id: channelAccounts.id });

    const [playbook] = await database.db
      .insert(playbooks)
      .values({
        userId,
        topic: "Refunds",
        information: "private-playbook-information",
        timezone: "UTC",
      })
      .returning({ id: playbooks.id });

    for (const status of ["drafted", "failed"] as const) {
      await database.db.insert(messages).values({
        userId,
        channelAccountId: account?.id ?? null,
        channel: "email",
        provider: "google",
        providerMessageId: crypto.randomUUID(),
        fromAddress: "private-sender@example.com",
        subject: "private-subject",
        body: "body",
        receivedAt: new Date(),
        status,
      });
    }

    await database.db.insert(mcpSessions).values({
      userId,
      role: "assistant",
      scopes: ["playbooks:read"],
      name: "Claude Desktop",
      expiresAt: new Date(Date.now() + 60_000),
    });

    await database.db.execute(
      sql`insert into agent_memory_sessions (scope_key, session_id, user_id) values (${`scope-${userId}`}, 'chat', ${userId})`,
    );

    return { userId, cookie, playbookId: playbook?.id ?? "" };
  };

  const auditOf = (targetEmail: string) =>
    database.db
      .select({
        action: adminAuditLog.action,
        adminUserId: adminAuditLog.adminUserId,
        targetUserId: adminAuditLog.targetUserId,
        reason: adminAuditLog.reason,
      })
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetEmail, targetEmail));

  const sessionsOf = (userId: string) =>
    database.db.select().from(sessions).where(eq(sessions.userId, userId));

  beforeAll(async () => {
    database = await createTestDatabase();
    sender = createInMemoryEmailSender();

    const logger = createSilentLogger();

    const auth = createAuth({
      db: database.db,
      emailSender: sender,
      logger,
      sessionStorage: sessionCache,
      secret: "test-secret-test-secret-test-secret-1234",
      baseURL: "http://localhost:3000",
      trustedOrigins: [ORIGIN],
    });

    app = createApp({
      auth,
      db: database.db,
      logger,
      requestKnowledgeIndex,
      mcp: { secret: "an-mcp-test-secret-of-at-least-32-chars" },
    });

    adminId = (await createAdmin(database.db, { email: "admin@example.com" })).userId;
    adminCookie = (await signIn("admin@example.com", { [CLIENT_HEADER]: BACKOFFICE_CLIENT }))
      .cookie;
  });

  afterAll(async () => {
    await database.drop();
  });

  it.each([
    "/api/admin/users",
    "/api/admin/overview",
    "/api/admin/pipelines",
    "/api/admin/audit-log",
  ])("refuses %s to a user who is not an admin, and serves it to an admin", async (path) => {
    const { cookie } = await signIn("plain@example.com");

    const refused = await send("GET", path, undefined, { cookie });
    const served = await asAdmin("GET", path);

    expect(refused.status).toBe(403);
    expect(served.status).toBe(200);
  });

  describe("users list", () => {
    it("lists users with their usage and nothing private", async () => {
      await addMember("listed@example.com");

      const response = await asAdmin("GET", "/api/admin/users?search=listed");
      const text = await response.text();

      expect(response.status).toBe(200);
      expect(JSON.parse(text)).toEqual({
        users: [
          {
            id: expect.any(String),
            email: "listed@example.com",
            name: "",
            role: "user",
            banned: false,
            banReason: null,
            createdAt: expect.any(String),
            lastSignInAt: expect.any(String),
            mailboxes: 1,
            playbooks: 1,
            emails: 2,
            failedEmails: 1,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
      });

      for (const value of PRIVATE) {
        expect(text).not.toContain(value);
      }
    });

    it("treats the search as text, not as a pattern", async () => {
      const response = await asAdmin("GET", "/api/admin/users?search=%25");

      expect(await response.json()).toMatchObject({ users: [], total: 0 });
    });

    it("pages through the users", async () => {
      const response = await asAdmin("GET", "/api/admin/users?pageSize=1&page=2");
      const body = await response.json();

      expect(body).toMatchObject({ page: 2, pageSize: 1 });
      expect(body.users).toHaveLength(1);
      expect(body.total).toBeGreaterThan(1);
    });
  });

  describe("user detail", () => {
    it("shows a user's mailboxes by provider and state, and nothing private", async () => {
      const { userId } = await addMember("detail@example.com");

      const response = await asAdmin("GET", `/api/admin/users/${userId}`);
      const text = await response.text();

      expect(response.status).toBe(200);
      expect(JSON.parse(text)).toMatchObject({
        email: "detail@example.com",
        banReason: null,
        mailboxes: [
          {
            id: expect.any(String),
            channel: "email",
            provider: "google",
            status: "active",
            createdAt: expect.any(String),
          },
        ],
        playbooks: [
          {
            id: expect.any(String),
            topic: "Refunds",
            enabled: true,
            periodStatus: "active",
            uses: 0,
            lastUsedAt: null,
          },
        ],
        activeSessions: 1,
        accessTokens: 1,
      });

      for (const value of PRIVATE) {
        expect(text).not.toContain(value);
      }
    });

    it("answers 404 for an unknown user", async () => {
      const response = await asAdmin("GET", `/api/admin/users/${MISSING_ID}`);

      expect(response.status).toBe(404);
    });
  });

  describe("ban", () => {
    it("reports that the sessions could not be ended while the session cache is unreachable", async () => {
      const { userId } = await addMember("stuck@example.com");

      sessionCache.unreachable = true;

      try {
        const response = await asAdmin("POST", `/api/admin/users/${userId}/ban`, {
          reason: "Spam",
        });

        expect(response.status).toBe(503);
      } finally {
        sessionCache.unreachable = false;
      }

      expect((await asAdmin("POST", `/api/admin/users/${userId}/sign-out`)).status).toBe(204);
    });

    it("signs the user out, revokes their tokens, blocks sign-in and records the reason", async () => {
      const { userId, cookie } = await addMember("banned@example.com");

      const response = await asAdmin("POST", `/api/admin/users/${userId}/ban`, { reason: "Spam" });

      const [token] = await database.db
        .select({ revokedAt: mcpSessions.revokedAt })
        .from(mcpSessions)
        .where(eq(mcpSessions.userId, userId));

      const detail = await (await asAdmin("GET", `/api/admin/users/${userId}`)).json();

      expect(response.status).toBe(204);
      expect(await sessionsOf(userId)).toEqual([]);
      expect(detail.lastSignInAt).toEqual(expect.any(String));
      expect(token?.revokedAt).toBeInstanceOf(Date);
      expect((await send("GET", "/api/dashboard/overview", undefined, { cookie })).status).toBe(
        401,
      );
      expect((await signIn("banned@example.com")).cookie).toBe("");
      expect(await auditOf("banned@example.com")).toEqual([
        { action: "user.banned", adminUserId: adminId, targetUserId: userId, reason: "Spam" },
      ]);

      expect(detail).toMatchObject({ banned: true, banReason: "Spam" });
    });

    it("requires a reason", async () => {
      const { userId } = await addMember("no-reason@example.com");

      const response = await asAdmin("POST", `/api/admin/users/${userId}/ban`, { reason: " " });

      expect(response.status).toBe(400);
    });

    it("lets the user sign in again after an unban and skips the mail of the ban", async () => {
      const { userId } = await addMember("unbanned@example.com");

      await asAdmin("POST", `/api/admin/users/${userId}/ban`, { reason: "Mistake" });
      await database.db
        .update(channelAccounts)
        .set({ syncCursor: "before-the-ban" })
        .where(eq(channelAccounts.userId, userId));

      const response = await asAdmin("POST", `/api/admin/users/${userId}/unban`);

      const [mailbox] = await database.db
        .select({ syncCursor: channelAccounts.syncCursor })
        .from(channelAccounts)
        .where(eq(channelAccounts.userId, userId));

      expect(response.status).toBe(204);
      expect(mailbox?.syncCursor).toBeNull();
      expect((await signIn("unbanned@example.com")).status).toBe(200);
      expect((await auditOf("unbanned@example.com")).map((row) => row.action)).toEqual([
        "user.banned",
        "user.unbanned",
      ]);
    });
  });

  describe("sign-out", () => {
    it("ends every session of the user and keeps their tokens", async () => {
      const { userId, cookie } = await addMember("signed-out@example.com");

      const response = await asAdmin("POST", `/api/admin/users/${userId}/sign-out`);

      const [token] = await database.db
        .select({ revokedAt: mcpSessions.revokedAt })
        .from(mcpSessions)
        .where(eq(mcpSessions.userId, userId));

      expect(response.status).toBe(204);
      expect((await send("GET", "/api/dashboard/overview", undefined, { cookie })).status).toBe(
        401,
      );
      expect(token?.revokedAt).toBeNull();
      expect(await auditOf("signed-out@example.com")).toMatchObject([
        { action: "user.signed_out" },
      ]);
    });
  });

  describe("delete", () => {
    it("refuses an email address that does not match", async () => {
      const { userId } = await addMember("kept@example.com");

      const response = await asAdmin("DELETE", `/api/admin/users/${userId}`, {
        confirmEmail: "other@example.com",
      });

      expect(response.status).toBe(400);
      expect(await database.db.select().from(users).where(eq(users.id, userId))).toHaveLength(1);
    });

    it("removes the user, their data and their chat, and reindexes their playbooks", async () => {
      const { userId, playbookId } = await addMember("deleted@example.com");

      const response = await asAdmin("DELETE", `/api/admin/users/${userId}`, {
        confirmEmail: " Deleted@Example.com ",
      });

      const chats = await database.db.execute(
        sql`select 1 from agent_memory_sessions where user_id = ${userId}`,
      );

      expect(response.status).toBe(204);
      expect(await database.db.select().from(users).where(eq(users.id, userId))).toEqual([]);
      expect(
        await database.db.select().from(playbooks).where(eq(playbooks.userId, userId)),
      ).toEqual([]);
      expect(chats.rows).toEqual([]);
      expect(requestKnowledgeIndex).toHaveBeenCalledWith(playbookId);
      expect(await auditOf("deleted@example.com")).toEqual([
        { action: "user.deleted", adminUserId: adminId, targetUserId: null, reason: null },
      ]);
    });

    it("answers 404 for an unknown user", async () => {
      const response = await asAdmin("DELETE", `/api/admin/users/${MISSING_ID}`, {
        confirmEmail: "nobody@example.com",
      });

      expect(response.status).toBe(404);
    });
  });

  it.each([
    ["POST", "ban", { reason: "Test" }, "lowercase"],
    ["POST", "unban", undefined, "lowercase"],
    ["POST", "sign-out", undefined, "lowercase"],
    ["DELETE", "", { confirmEmail: "admin@example.com" }, "lowercase"],
    ["POST", "ban", { reason: "Test" }, "uppercase"],
    ["DELETE", "", { confirmEmail: "admin@example.com" }, "uppercase"],
  ])(
    "refuses to %s %s the admin's own account written in %s",
    async (method, action, body, form) => {
      const id = form === "uppercase" ? adminId.toUpperCase() : adminId;
      const path = action ? `/api/admin/users/${id}/${action}` : `/api/admin/users/${id}`;

      const response = await asAdmin(method, path, body);

      expect(response.status).toBe(409);
      expect(await sessionsOf(adminId)).not.toEqual([]);
    },
  );
});
