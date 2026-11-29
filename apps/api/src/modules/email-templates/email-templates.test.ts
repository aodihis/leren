import { channelAccounts, playbooks, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { createInMemoryEmailSender } from "@leren/email/testing";
import type { InMemoryEmailSender } from "@leren/email/testing";
import type { Logger } from "@leren/logger";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createAuth } from "../auth/service";

const ORIGIN = "http://localhost:5173";
const PATH = "/api/email-templates";
const MISSING_ID = "00000000-0000-4000-8000-000000000000";
const PAST = "2000-01-01T00:00:00.000Z";
const BODY = "<p>Hi,</p><p>{reply}</p><p>Regards, Erin</p>";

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

type TemplateView = {
  id: string;
  name: string;
  body: string;
  playbooks: { id: string; topic: string; inUse: boolean }[];
};

describe("email templates API", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let app: ReturnType<typeof createApp>;

  const post = (path: string, payload: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(payload),
    });

  const signIn = async (email: string) => {
    await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });

    const otp = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];
    const response = await post("/api/auth/sign-in/email-otp", { email, otp });

    return response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
  };

  const call = (cookie: string, method: string, path: string, payload?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });

  const createTemplate = async (cookie: string, name = "Signature", body = BODY) => {
    const response = await call(cookie, "POST", PATH, { name, body });
    const { emailTemplate } = await response.json();

    return emailTemplate as TemplateView;
  };

  const list = async (cookie: string) => {
    const response = await call(cookie, "GET", PATH);
    const { emailTemplates } = await response.json();

    return emailTemplates as TemplateView[];
  };

  const playbookBody = async (email: string, overrides: Record<string, unknown> = {}) => {
    const [owner] = await database.db.select().from(users).where(eq(users.email, email));

    const [account] = await database.db
      .insert(channelAccounts)
      .values({
        userId: owner?.id ?? "",
        channel: "email",
        provider: "google",
        providerAccountId: `${email}-${crypto.randomUUID()}`,
        label: email,
      })
      .returning();

    return {
      enabled: true,
      topic: "Office hours",
      information: "The office is open from 9 to 5.",
      instruction: "",
      startsAt: null,
      endsAt: null,
      timezone: "Asia/Jakarta",
      conditions: [
        {
          channel: "email",
          channelAccountId: account?.id,
          replyMode: "draft",
          senderMode: "any",
          senderAllowlist: [],
          replyWhenTo: true,
          replyWhenCc: false,
          replyWhenBcc: false,
          requireSoleRecipient: false,
          mentionOverrides: false,
          mentionDetection: "alias",
          mentionAliases: [],
          threadMode: "both",
          skipBulkMail: true,
        },
      ],
      ...overrides,
    };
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
      requestKnowledgeIndex: vi.fn(async () => {}),
      mcp: { secret: "an-mcp-test-secret-of-at-least-32-chars" },
    });
  });

  afterAll(async () => {
    await database.drop();
  });

  it("rejects every route without a session", async () => {
    for (const [method, path] of [
      ["GET", PATH],
      ["POST", PATH],
      ["PUT", `${PATH}/${MISSING_ID}`],
      ["DELETE", `${PATH}/${MISSING_ID}`],
    ]) {
      const response = await app.request(path, { method });

      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it("creates, lists, replaces and deletes an email template", async () => {
    const cookie = await signIn("crud@example.com");
    const created = await createTemplate(cookie);

    expect(created).toMatchObject({ name: "Signature", body: BODY, playbooks: [] });
    expect(await list(cookie)).toEqual([created]);

    const replaced = await call(cookie, "PUT", `${PATH}/${created.id}`, {
      name: "Short",
      body: "<p>{reply}</p>",
    });

    expect(replaced.status).toBe(200);
    expect((await list(cookie))[0]).toMatchObject({ name: "Short", body: "<p>{reply}</p>" });

    const deleted = await call(cookie, "DELETE", `${PATH}/${created.id}`);

    expect(deleted.status).toBe(204);
    expect(await list(cookie)).toEqual([]);
  });

  it.each([
    ["no placeholder", "<p>Regards</p>"],
    ["two placeholders", "<p>{reply}</p><p>{reply}</p>"],
  ])("rejects a body with %s", async (_label, body) => {
    const cookie = await signIn("invalid@example.com");
    const response = await call(cookie, "POST", PATH, { name: "Bad", body });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      fieldErrors: { body: ["The email template must contain {reply} exactly once"] },
    });
  });

  it("stores the body without disallowed markup", async () => {
    const cookie = await signIn("sanitize@example.com");

    const created = await createTemplate(
      cookie,
      "Unsafe",
      '<p onclick="x()">Hi</p><script>alert(1)</script><p>{reply}</p>',
    );

    expect(created.body).toBe("<p>Hi</p><p>{reply}</p>");
  });

  it("hides the email templates of another user", async () => {
    const owner = await signIn("owner@example.com");
    const other = await signIn("other@example.com");
    const created = await createTemplate(owner);

    expect(await list(other)).toEqual([]);

    const replaced = await call(other, "PUT", `${PATH}/${created.id}`, { name: "X", body: BODY });
    const deleted = await call(other, "DELETE", `${PATH}/${created.id}`);

    expect(replaced.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(await list(owner)).toHaveLength(1);
  });

  describe("playbooks", () => {
    it("lets a playbook choose an email template and marks whether it is in use", async () => {
      const email = "usage@example.com";
      const cookie = await signIn(email);
      const template = await createTemplate(cookie);

      const active = await call(
        cookie,
        "POST",
        "/api/playbooks",
        await playbookBody(email, { emailTemplateId: template.id }),
      );

      const expired = await call(
        cookie,
        "POST",
        "/api/playbooks",
        await playbookBody(email, { topic: "Old", endsAt: PAST, emailTemplateId: template.id }),
      );

      expect(active.status).toBe(201);
      expect(expired.status).toBe(201);
      expect((await active.json()).playbook.emailTemplateId).toBe(template.id);

      const [listed] = await list(cookie);

      expect(listed?.playbooks).toEqual([
        expect.objectContaining({ topic: "Office hours", inUse: true }),
        expect.objectContaining({ topic: "Old", inUse: false }),
      ]);
    });

    it("rejects an email template of another user", async () => {
      const owner = await signIn("template-owner@example.com");
      const email = "thief@example.com";
      const thief = await signIn(email);
      const template = await createTemplate(owner);

      const response = await call(
        thief,
        "POST",
        "/api/playbooks",
        await playbookBody(email, { emailTemplateId: template.id }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        fieldErrors: { emailTemplateId: ["Choose one of your own email templates"] },
      });
    });

    it("removes a deleted email template from its playbooks", async () => {
      const email = "unlink@example.com";
      const cookie = await signIn(email);
      const template = await createTemplate(cookie);

      const response = await call(
        cookie,
        "POST",
        "/api/playbooks",
        await playbookBody(email, { emailTemplateId: template.id }),
      );

      const { playbook } = await response.json();

      await call(cookie, "DELETE", `${PATH}/${template.id}`);

      const [row] = await database.db.select().from(playbooks).where(eq(playbooks.id, playbook.id));

      expect(row?.emailTemplateId).toBeNull();
    });
  });
});
