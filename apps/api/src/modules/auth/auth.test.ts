import { sessions, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { createInMemoryEmailSender } from "@leren/email/testing";
import type { InMemoryEmailSender } from "@leren/email/testing";
import type { Logger } from "@leren/logger";
import { createInMemorySessionStorage } from "@leren/session-store/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createAuth, formatDisplayName } from "./service";

const ORIGIN = "http://localhost:5173";

const MCP_SECRET = "an-mcp-test-secret-of-at-least-32-chars";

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

describe("formatDisplayName", () => {
  it("joins the first and last name", () => {
    expect(formatDisplayName(" Ada ", "Lovelace")).toBe("Ada Lovelace");
  });

  it("skips missing parts", () => {
    expect(formatDisplayName("Ada", null)).toBe("Ada");
    expect(formatDisplayName(undefined, undefined)).toBe("");
  });
});

describe("email code authentication", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let app: ReturnType<typeof createApp>;

  const post = (path: string, body: unknown, cookie = "") =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    });

  const signIn = async (email: string) => {
    const sendResponse = await post("/api/auth/email-otp/send-verification-otp", {
      email,
      type: "sign-in",
    });

    expect(sendResponse.status).toBe(200);

    const code = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];
    const response = await post("/api/auth/sign-in/email-otp", { email, otp: code });

    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");

    return { response, cookie };
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    sender = createInMemoryEmailSender();

    const logger = createSilentLogger();

    const auth = createAuth({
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
      mcp: { secret: MCP_SECRET },
    });
  });

  afterAll(async () => {
    await database.drop();
  });

  it("sends Better Auth's own errors to the API logger with their stack", async () => {
    const logger = createSilentLogger();
    const failure = new Error("adapter failed");

    const auth = createAuth({
      db: database.db,
      emailSender: sender,
      logger,
      secret: "test-secret-test-secret-test-secret-1234",
      baseURL: "http://localhost:3000",
      trustedOrigins: [ORIGIN],
    });

    const context = await auth.$context;

    context.logger.error("Could not save", failure, { table: "user" });

    expect(logger.error).toHaveBeenCalledWith("Could not save", {
      error: failure,
      details: [{ table: "user" }],
    });
  });

  it("emails a code to the address", async () => {
    await post("/api/auth/email-otp/send-verification-otp", {
      email: "mail@example.com",
      type: "sign-in",
    });

    expect(sender.sent.at(-1)?.to).toBe("mail@example.com");
  });

  it("registers an unknown address when its code is verified", async () => {
    const { response, cookie } = await signIn("new@example.com");
    const me = await app.request("/api/me", { headers: { cookie } });

    expect(response.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { email: "new@example.com" } });
  });

  it("rejects a wrong code", async () => {
    await post("/api/auth/email-otp/send-verification-otp", {
      email: "wrong@example.com",
      type: "sign-in",
    });

    const response = await post("/api/auth/sign-in/email-otp", {
      email: "wrong@example.com",
      otp: "000000",
    });

    expect(response.status).toBe(400);
  });

  it("rejects /api/me without a session", async () => {
    const response = await app.request("/api/me");

    expect(response.status).toBe(401);
  });

  it("stores the first and last name and derives the display name", async () => {
    const { cookie } = await signIn("named@example.com");

    const update = await post(
      "/api/auth/update-user",
      { firstName: "Ada", lastName: "Lovelace" },
      cookie,
    );

    const me = await app.request("/api/me", { headers: { cookie } });

    expect(update.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { firstName: "Ada", lastName: "Lovelace" } });
  });

  it("keeps the stored last name when only the first name changes", async () => {
    const { cookie } = await signIn("partial@example.com");

    await post("/api/auth/update-user", { firstName: "Ada", lastName: "Lovelace" }, cookie);
    await post("/api/auth/update-user", { firstName: "Augusta" }, cookie);

    const [row] = await database.db
      .select()
      .from(users)
      .where(eq(users.email, "partial@example.com"));

    expect(row?.name).toBe("Augusta Lovelace");
  });

  it("updates the profile through PATCH /api/me", async () => {
    const { cookie } = await signIn("patch@example.com");

    const response = await app.request("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ firstName: "Grace", lastName: "Hopper" }),
    });

    const [row] = await database.db
      .select()
      .from(users)
      .where(eq(users.email, "patch@example.com"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { firstName: "Grace", lastName: "Hopper" },
    });
    expect(row?.name).toBe("Grace Hopper");
  });

  it("saves the default instruction and keeps it when a later update omits it", async () => {
    const { cookie } = await signIn("instruction@example.com");

    const patch = (body: object) =>
      app.request("/api/me", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      });

    await patch({ firstName: "Ada", lastName: "Lovelace", replyInstruction: "Sign as Erin." });
    const second = await patch({ firstName: "Grace", lastName: "Hopper" });

    const [row] = await database.db
      .select()
      .from(users)
      .where(eq(users.email, "instruction@example.com"));

    expect(second.status).toBe(200);
    expect(row?.replyInstruction).toBe("Sign as Erin.");
    expect(row?.name).toBe("Grace Hopper");
  });

  it("rejects an invalid profile with field errors", async () => {
    const { cookie } = await signIn("invalid@example.com");

    const response = await app.request("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ firstName: " ", lastName: "Hopper" }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      fieldErrors: { firstName: ["Enter your first name"] },
    });
  });

  it("does not let a signed-out request update a profile", async () => {
    const response = await app.request("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ firstName: "A", lastName: "B" }),
    });

    expect(response.status).toBe(401);
  });

  it("returns each user only their own profile", async () => {
    const userA = await signIn("a@example.com");
    const userB = await signIn("b@example.com");

    const profileA = await app.request("/api/me", { headers: { cookie: userA.cookie } });
    const profileB = await app.request("/api/me", { headers: { cookie: userB.cookie } });

    expect(await profileA.json()).toMatchObject({ user: { email: "a@example.com" } });
    expect(await profileB.json()).toMatchObject({ user: { email: "b@example.com" } });
  });
});

describe("login sessions cached in a session storage", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  const storage = createInMemorySessionStorage();

  const signIn = async (email: string) => {
    const headers = { "content-type": "application/json", origin: ORIGIN };

    await app.request("/api/auth/email-otp/send-verification-otp", {
      method: "POST",
      headers,
      body: JSON.stringify({ email, type: "sign-in" }),
    });

    const otp = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];

    const response = await app.request("/api/auth/sign-in/email-otp", {
      method: "POST",
      headers,
      body: JSON.stringify({ email, otp }),
    });

    return response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
  };

  const status = async (cookie: string) =>
    (await app.request("/api/me", { headers: { cookie } })).status;

  const userIdOf = async (email: string) =>
    (await database.db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]?.id ??
    "";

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
      sessionStorage: storage,
    });

    app = createApp({
      auth,
      db: database.db,
      logger,
      requestKnowledgeIndex: vi.fn(),
      mcp: { secret: MCP_SECRET },
    });
  });

  afterAll(async () => {
    await database.drop();
  });

  it("serves a signed-in request from the cache without reading the session row", async () => {
    const cookie = await signIn("cached@example.com");

    await database.db
      .delete(sessions)
      .where(eq(sessions.userId, await userIdOf("cached@example.com")));

    expect(await status(cookie)).toBe(200);
  });

  it("falls back to the session row when the cache cannot be read", async () => {
    const cookie = await signIn("fallback@example.com");

    storage.unreachable = true;

    try {
      expect(await status(cookie)).toBe(200);
    } finally {
      storage.unreachable = false;
    }
  });

  it("ends the cached and stored sessions of a user", async () => {
    const cookie = await signIn("ended@example.com");

    await auth.endUserSessions(await userIdOf("ended@example.com"));

    expect(await status(cookie)).toBe(401);
  });

  it("shows a profile update in the cached session", async () => {
    const cookie = await signIn("renamed@example.com");

    const update = await app.request("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ firstName: "Grace", lastName: "Hopper" }),
    });

    expect(update.status).toBe(200);

    const session = await app.request("/api/auth/get-session", { headers: { cookie } });

    expect(await session.json()).toMatchObject({ user: { name: "Grace Hopper" } });
  });

  it("fails to end the sessions of a user when the cache cannot be cleared", async () => {
    const cookie = await signIn("stuck@example.com");

    storage.unreachable = true;

    try {
      await expect(auth.endUserSessions(await userIdOf("stuck@example.com"))).rejects.toThrow();
    } finally {
      storage.unreachable = false;
    }

    expect(await status(cookie)).toBe(200);
  });
});
