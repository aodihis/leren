import { adminAuditLog, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { createInMemoryEmailSender } from "@leren/email/testing";
import type { InMemoryEmailSender } from "@leren/email/testing";
import type { Logger } from "@leren/logger";
import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { requireAdmin } from "./middleware";
import { BACKOFFICE_CLIENT, CLIENT_HEADER, createAdmin, createAuth, grantAdmin } from "./service";
import type { Auth } from "./service";

const ORIGIN = "http://localhost:5173";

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

function createProtectedApp(auth: Auth) {
  return new Hono()
    .use(requireAdmin(auth))
    .get("/", (c) => c.json({ adminUserId: c.get("adminUserId") }));
}

describe("backoffice admins", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let auth: Auth;
  let app: ReturnType<typeof createApp>;

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
      body: JSON.stringify(body),
    });

  const backoffice = { [CLIENT_HEADER]: BACKOFFICE_CLIENT };

  /** Requests a code with `codeHeaders` and signs in with `headers`, so the two can differ. */
  const signIn = async (
    email: string,
    headers: Record<string, string> = {},
    codeHeaders: Record<string, string> = headers,
  ) => {
    await post(
      "/api/auth/email-otp/send-verification-otp",
      { email, type: "sign-in" },
      codeHeaders,
    );

    const code = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];
    const response = await post("/api/auth/sign-in/email-otp", { email, otp: code }, headers);

    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");

    return { response, cookie };
  };

  const countUsers = async () => {
    const [row] = await database.db.select({ value: count() }).from(users);

    return row?.value ?? 0;
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    sender = createInMemoryEmailSender();

    const logger = createSilentLogger();

    auth = createAuth({
      db: database.db,
      emailSender: sender,
      logger,
      secret: "test-secret-test-secret-test-secret-1234",
      baseURL: "http://localhost:3000",
      trustedOrigins: [ORIGIN],
    });

    app = createApp({
      auth,
      db: database.db,
      logger,
      requestKnowledgeIndex: vi.fn(),
      mcp: { secret: "an-mcp-test-secret-of-at-least-32-chars" },
    });
  });

  afterAll(async () => {
    await database.drop();
  });

  describe("createAdmin", () => {
    it("creates a verified admin and records it", async () => {
      const result = await createAdmin(database.db, {
        email: " First@Example.com ",
        firstName: "Ada",
        lastName: "Lovelace",
      });

      const [row] = await database.db.select().from(users).where(eq(users.id, result.userId));

      const audit = await database.db
        .select()
        .from(adminAuditLog)
        .where(eq(adminAuditLog.targetUserId, result.userId));

      expect(result.outcome).toBe("created");
      expect(row).toMatchObject({
        email: "first@example.com",
        emailVerified: true,
        name: "Ada Lovelace",
        role: "admin",
      });
      expect(audit).toMatchObject([{ action: "admin.created_by_cli", adminUserId: null }]);
    });

    it("promotes a banned user and lifts the ban", async () => {
      const [user] = await database.db
        .insert(users)
        .values({ email: "promote@example.com", banned: true, banReason: "spam" })
        .returning({ id: users.id });

      const userId = user?.id ?? "";
      const result = await createAdmin(database.db, { email: "promote@example.com" });
      const [row] = await database.db.select().from(users).where(eq(users.id, userId));

      expect(result).toEqual({ userId, outcome: "promoted" });
      expect(row).toMatchObject({ role: "admin", banned: false, banReason: null });
    });

    it("changes nothing for an active admin", async () => {
      await createAdmin(database.db, { email: "twice@example.com" });
      const second = await createAdmin(database.db, { email: "twice@example.com" });

      const audit = await database.db
        .select()
        .from(adminAuditLog)
        .where(eq(adminAuditLog.targetEmail, "twice@example.com"));

      expect(second.outcome).toBe("unchanged");
      expect(audit).toHaveLength(1);
    });
  });

  describe("grantAdmin", () => {
    it("makes an existing user an admin and records it", async () => {
      await database.db
        .insert(users)
        .values({ email: "existing@example.com", emailVerified: true });

      const result = await grantAdmin(database.db, " Existing@Example.com ");

      const [row] = await database.db
        .select()
        .from(users)
        .where(eq(users.email, "existing@example.com"));

      const audit = await database.db
        .select()
        .from(adminAuditLog)
        .where(eq(adminAuditLog.targetEmail, "existing@example.com"));

      expect(result?.outcome).toBe("promoted");
      expect(row?.role).toBe("admin");
      expect(audit).toMatchObject([{ action: "admin.granted_by_cli" }]);
    });

    it("creates nobody for an unknown email", async () => {
      const before = await countUsers();

      const result = await grantAdmin(database.db, "nobody@example.com");

      expect(result).toBeNull();
      expect(await countUsers()).toBe(before);
    });
  });

  describe("backoffice sign-in", () => {
    it.each([
      ["an unknown address", "stranger@example.com", false],
      ["a user who is not an admin", "member@example.com", true],
    ])("sends no code to %s and creates no user", async (_case, email, exists) => {
      if (exists) {
        await database.db.insert(users).values({ email, emailVerified: true });
      }

      const before = await countUsers();
      const sent = sender.sent.length;

      const response = await post(
        "/api/auth/email-otp/send-verification-otp",
        { email, type: "sign-in" },
        backoffice,
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true });
      expect(sender.sent).toHaveLength(sent);
      expect(await countUsers()).toBe(before);
    });

    it("does not register an unknown address that holds a code from the platform", async () => {
      const before = await countUsers();

      const { response } = await signIn("sneaky@example.com", backoffice, {});

      expect(response.status).toBe(400);
      expect(await countUsers()).toBe(before);
    });

    it("gives no session to a user who is not an admin", async () => {
      await database.db.insert(users).values({ email: "regular@example.com", emailVerified: true });

      const { response } = await signIn("regular@example.com", backoffice, {});

      expect(response.status).toBe(400);
      expect(response.headers.getSetCookie()).toEqual([]);
    });

    it("signs in an admin whose ban has expired", async () => {
      await createAdmin(database.db, { email: "returning@example.com" });
      await database.db
        .update(users)
        .set({ banned: true, banExpires: new Date(Date.now() - 60_000) })
        .where(eq(users.email, "returning@example.com"));

      const { response } = await signIn("returning@example.com", backoffice);

      expect(response.status).toBe(200);
    });

    it("signs an admin in", async () => {
      await createAdmin(database.db, { email: "boss@example.com" });

      const { response } = await signIn("boss@example.com", backoffice);

      expect(response.status).toBe(200);
    });

    it("still registers an unknown address without the backoffice header", async () => {
      const { response } = await signIn("newcomer@example.com");

      expect(response.status).toBe(200);
    });

    it("refuses the admin plugin's own routes", async () => {
      const { cookie } = await signIn("boss@example.com", backoffice);

      const response = await app.request("/api/auth/admin/list-users", {
        headers: { origin: ORIGIN, cookie },
      });

      expect(response.status).toBe(404);
    });
  });

  describe("requireAdmin", () => {
    it("rejects a request without a session", async () => {
      const response = await createProtectedApp(auth).request("/");

      expect(response.status).toBe(401);
    });

    it("rejects a user who is not an admin", async () => {
      const { cookie } = await signIn("plain@example.com");

      const response = await createProtectedApp(auth).request("/", { headers: { cookie } });

      expect(response.status).toBe(403);
    });

    it("lets an admin through with their ID", async () => {
      const { userId } = await createAdmin(database.db, { email: "chief@example.com" });
      const { cookie } = await signIn("chief@example.com", backoffice);

      const response = await createProtectedApp(auth).request("/", { headers: { cookie } });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ adminUserId: userId });
    });
  });
});
