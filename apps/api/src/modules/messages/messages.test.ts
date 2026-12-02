import { isSenderAllowed } from "@leren/auto-reply";
import { channelAccounts, messages, playbooks, replyDecisions, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { createInMemoryEmailSender } from "@leren/email/testing";
import type { InMemoryEmailSender } from "@leren/email/testing";
import { recordInboundEmail } from "@leren/inbox";
import type { Logger } from "@leren/logger";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createAuth } from "../auth/service";

const ORIGIN = "http://localhost:5173";
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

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

type ListResponse = {
  messages: { id: string; status: string; subject: string; preview: string }[];
  nextCursor: string | null;
};

describe("messages API", () => {
  let database: TestDatabase;
  let sender: InMemoryEmailSender;
  let app: ReturnType<typeof createApp>;
  const publish = vi.fn();

  const post = (path: string, payload: unknown, cookie = "") =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(payload),
    });

  const get = (path: string, cookie: string) => app.request(path, { headers: { cookie } });

  const signIn = async (email: string) => {
    await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });

    const otp = /\b\d{6}\b/.exec(sender.sent.at(-1)?.text ?? "")?.[0];
    const response = await post("/api/auth/sign-in/email-otp", { email, otp });

    return response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
  };

  const addAccount = async (email: string) => {
    const [user] = await database.db.select().from(users).where(eq(users.email, email));

    const [account] = await database.db
      .insert(channelAccounts)
      .values({
        userId: user?.id ?? "",
        channel: "email",
        provider: "mailpit",
        providerAccountId: email,
        label: email,
      })
      .returning({ id: channelAccounts.id });

    return { userId: user?.id ?? "", accountId: account?.id ?? "" };
  };

  const addMessage = async (
    owner: { userId: string; accountId: string },
    subject: string,
    receivedAt: string,
    fromAddress = "sender@example.com",
  ) => {
    const [row] = await database.db
      .insert(messages)
      .values({
        userId: owner.userId,
        channelAccountId: owner.accountId,
        channel: "email",
        provider: "mailpit",
        providerMessageId: crypto.randomUUID(),
        fromAddress,
        subject,
        body: "b".repeat(1000),
        receivedAt: new Date(receivedAt),
      })
      .returning({ id: messages.id });

    return row?.id ?? "";
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    sender = createInMemoryEmailSender();

    const auth = createAuth({
      db: database.db,
      emailSender: sender,
      logger: createSilentLogger(),
      secret: "test-secret-test-secret-test-secret-1234",
      baseURL: "http://localhost:3000",
      trustedOrigins: [ORIGIN],
    });

    app = createApp({
      auth,
      db: database.db,
      logger: createSilentLogger(),
      requestKnowledgeIndex: async () => {},
      inbox: {
        recordEmail: (email) => recordInboundEmail({ db: database.db, queue: { publish } }, email),
        simulate: true,
      },
      mcp: { secret: "an-mcp-test-secret-of-at-least-32-chars" },
    });
  });

  beforeEach(async () => {
    await database.db.delete(messages);
  });

  afterAll(async () => {
    await database.drop();
  });

  it("requires a session", async () => {
    expect((await app.request("/api/messages")).status).toBe(401);
    expect((await app.request(`/api/messages/${MISSING_ID}`)).status).toBe(401);
    expect((await post("/api/messages/simulate", { from: "a@b.co", body: "x" })).status).toBe(401);
  });

  it("lists only the signed-in user's messages, newest first, with a preview", async () => {
    const cookie = await signIn("list-a@example.com");
    const mine = await addAccount("list-a@example.com");

    await signIn("list-b@example.com");

    const theirs = await addAccount("list-b@example.com");

    await addMessage(mine, "older", "2026-11-20T10:00:00Z");
    await addMessage(mine, "newer", "2026-11-21T10:00:00Z");
    await addMessage(theirs, "not mine", "2026-11-22T10:00:00Z");

    const body = (await (await get("/api/messages", cookie)).json()) as ListResponse;

    expect(body.messages.map((message) => message.subject)).toEqual(["newer", "older"]);
    expect(body.messages[0]?.preview).toHaveLength(300);
    expect(body.nextCursor).toBeNull();
  });

  it("filters by status and pages with a cursor", async () => {
    const cookie = await signIn("page@example.com");
    const owner = await addAccount("page@example.com");

    const ids = [
      await addMessage(owner, "one", "2026-11-20T10:00:00Z"),
      await addMessage(owner, "two", "2026-11-21T10:00:00Z"),
      await addMessage(owner, "three", "2026-11-22T10:00:00Z"),
    ];

    await database.db
      .update(messages)
      .set({ status: "failed" })
      .where(eq(messages.id, ids[0] ?? ""));

    const first = (await (await get("/api/messages?limit=2", cookie)).json()) as ListResponse;

    expect(first.messages.map((message) => message.subject)).toEqual(["three", "two"]);
    expect(first.nextCursor).not.toBeNull();

    const second = (await (
      await get(`/api/messages?limit=2&cursor=${first.nextCursor}`, cookie)
    ).json()) as ListResponse;

    expect(second.messages.map((message) => message.subject)).toEqual(["one"]);
    expect(second.nextCursor).toBeNull();

    const failed = (await (
      await get("/api/messages?status=failed", cookie)
    ).json()) as ListResponse;

    expect(failed.messages.map((message) => message.subject)).toEqual(["one"]);
  });

  it("filters by the outcome of the decision", async () => {
    const cookie = await signIn("outcome@example.com");
    const owner = await addAccount("outcome@example.com");
    const escalated = await addMessage(owner, "escalated", "2026-11-20T10:00:00Z");

    await addMessage(owner, "answered", "2026-11-21T10:00:00Z");
    await addMessage(owner, "undecided", "2026-11-22T10:00:00Z");

    await database.db
      .insert(replyDecisions)
      .values({ messageId: escalated, userId: owner.userId, outcome: "escalate" });

    const body = (await (
      await get("/api/messages?outcome=escalate", cookie)
    ).json()) as ListResponse;

    expect(body.messages.map((message) => message.subject)).toEqual(["escalated"]);
    expect((await get("/api/messages?outcome=nonsense", cookie)).status).toBe(400);

    const recent = (await (
      await get("/api/messages?since=2026-11-21T00:00:00Z", cookie)
    ).json()) as ListResponse;

    expect(recent.messages.map((message) => message.subject)).toEqual(["undecided", "answered"]);
    expect((await get("/api/messages?since=yesterday", cookie)).status).toBe(400);
  });

  it("filters the failures: a failed message and a failed delivery", async () => {
    const cookie = await signIn("failures@example.com");
    const owner = await addAccount("failures@example.com");
    const failedMessage = await addMessage(owner, "failed message", "2026-11-20T10:00:00Z");
    const failedDelivery = await addMessage(owner, "failed delivery", "2026-11-21T10:00:00Z");

    await addMessage(owner, "fine", "2026-11-22T10:00:00Z");

    await database.db
      .update(messages)
      .set({ status: "failed" })
      .where(eq(messages.id, failedMessage));

    await database.db.insert(replyDecisions).values({
      messageId: failedDelivery,
      userId: owner.userId,
      outcome: "answer",
      deliveryMode: "draft",
      deliveryState: "failed",
    });

    const body = (await (await get("/api/messages?failed=true", cookie)).json()) as ListResponse;

    expect(body.messages.map((message) => message.subject)).toEqual([
      "failed delivery",
      "failed message",
    ]);
    expect((await get("/api/messages?failed=false", cookie)).status).toBe(400);
  });

  it("filters by sender the way a rule's allowlist reads its entries", async () => {
    const cookie = await signIn("senders@example.com");
    const owner = await addAccount("senders@example.com");

    const senders = [
      "Boss@Acme.com",
      "dev@acme.com",
      "x@evil-acme.com",
      "a_b@other.org",
      "axb@other.org",
    ];

    for (const [index, from] of senders.entries()) {
      await addMessage(owner, from, `2026-11-2${index}T10:00:00Z`, from);
    }

    const entries = [
      ["@acme.com"],
      ["boss@acme.com"],
      ["a_b@other.org"],
      ["@acme.com", "a_b@other.org"],
      ["@nobody.io"],
    ];

    for (const allowlist of entries) {
      const query = allowlist.map((entry) => `sender=${encodeURIComponent(entry)}`).join("&");
      const body = (await (await get(`/api/messages?${query}`, cookie)).json()) as ListResponse;

      expect(body.messages.map((message) => message.subject).toSorted()).toEqual(
        senders.filter((from) => isSenderAllowed(from, allowlist)).toSorted(),
      );
    }
  });

  it("rejects a sender entry that is neither an address nor a domain", async () => {
    const cookie = await signIn("bad-sender@example.com");

    expect((await get("/api/messages?sender=acme.com", cookie)).status).toBe(400);
    expect((await get("/api/messages?sender=%40", cookie)).status).toBe(400);
  });

  it("filters by an end time that is exclusive and by the delivery state", async () => {
    const cookie = await signIn("range@example.com");
    const owner = await addAccount("range@example.com");

    await addMessage(owner, "early", "2026-11-20T10:00:00Z");

    const delivered = await addMessage(owner, "middle", "2026-11-21T10:00:00Z");

    await addMessage(owner, "late", "2026-11-22T10:00:00Z");

    await database.db.insert(replyDecisions).values({
      messageId: delivered,
      userId: owner.userId,
      outcome: "answer",
      deliveryMode: "draft",
      deliveryState: "pending",
    });

    const range = "since=2026-11-21T00:00:00Z&until=2026-11-22T10:00:00Z";
    const inRange = (await (await get(`/api/messages?${range}`, cookie)).json()) as ListResponse;

    expect(inRange.messages.map((message) => message.subject)).toEqual(["middle"]);

    const byState = (await (
      await get("/api/messages?deliveryState=pending", cookie)
    ).json()) as ListResponse;

    expect(byState.messages.map((message) => message.subject)).toEqual(["middle"]);
    expect((await get("/api/messages?deliveryState=nonsense", cookie)).status).toBe(400);
    const backwards = "since=2026-11-22T00:00:00Z&until=2026-11-21T00:00:00Z";

    expect((await get(`/api/messages?${backwards}`, cookie)).status).toBe(400);
  });

  it("suggests the user's senders and domains, most frequent first", async () => {
    const cookie = await signIn("suggest-a@example.com");
    const mine = await addAccount("suggest-a@example.com");

    await signIn("suggest-b@example.com");

    const theirs = await addAccount("suggest-b@example.com");

    await addMessage(mine, "1", "2026-11-20T10:00:00Z", "a@acme.com");
    await addMessage(mine, "2", "2026-11-21T10:00:00Z", "A@acme.com");
    await addMessage(mine, "3", "2026-11-22T10:00:00Z", "b@acme.com");
    await addMessage(mine, "4", "2026-11-23T10:00:00Z", "c@other.org");
    await addMessage(theirs, "5", "2026-11-24T10:00:00Z", "secret@acme.com");
    await addMessage(mine, "6", "2026-11-25T10:00:00Z", "MAILER-DAEMON");
    await addMessage(mine, "7", "2026-11-26T10:00:00Z", " padded@other.org ");

    const suggest = async (q: string) =>
      (await (await get(`/api/messages/senders?q=${encodeURIComponent(q)}`, cookie)).json()) as {
        addresses: { value: string; count: number }[];
        domains: { value: string; count: number }[];
      };

    expect(await suggest("@acme")).toEqual({
      addresses: [
        { value: "a@acme.com", count: 2 },
        { value: "b@acme.com", count: 1 },
      ],
      domains: [{ value: "@acme.com", count: 3 }],
    });
    expect((await suggest("")).domains).toEqual([
      { value: "@acme.com", count: 3 },
      { value: "@other.org", count: 2 },
    ]);
    expect((await suggest("100%")).addresses).toEqual([]);
  });

  it("rejects an invalid filter or cursor", async () => {
    const cookie = await signIn("invalid@example.com");

    expect((await get("/api/messages?status=nonsense", cookie)).status).toBe(400);
    expect((await get("/api/messages?cursor=not-a-cursor", cookie)).status).toBe(400);
    expect((await get("/api/messages?limit=1000", cookie)).status).toBe(400);
  });

  it("returns one message with its full body, and not found for another user's", async () => {
    const cookie = await signIn("one-a@example.com");
    const mine = await addAccount("one-a@example.com");

    await signIn("one-b@example.com");

    const theirs = await addAccount("one-b@example.com");
    const ownId = await addMessage(mine, "mine", "2026-11-20T10:00:00Z");
    const otherId = await addMessage(theirs, "theirs", "2026-11-20T10:00:00Z");

    const found = await get(`/api/messages/${ownId}`, cookie);

    expect(found.status).toBe(200);
    expect(((await found.json()) as { body: string }).body).toHaveLength(1000);
    expect((await get(`/api/messages/${otherId}`, cookie)).status).toBe(404);
    expect((await get(`/api/messages/${MISSING_ID}`, cookie)).status).toBe(404);
  });

  it("links a Gmail message to the mailbox of its account, and a Mailpit one to nothing", async () => {
    const cookie = await signIn("link@example.com");
    const owner = await addAccount("link@example.com");
    const mailpitId = await addMessage(owner, "mailpit", "2026-11-20T10:00:00Z");
    const gmailId = await addMessage(owner, "gmail", "2026-11-20T11:00:00Z");

    await database.db
      .update(messages)
      .set({ provider: "google", providerMessageId: "18c2a" })
      .where(eq(messages.id, gmailId));

    const gmail = (await (await get(`/api/messages/${gmailId}`, cookie)).json()) as {
      mailboxUrl: string | null;
    };

    const mailpit = (await (await get(`/api/messages/${mailpitId}`, cookie)).json()) as {
      mailboxUrl: string | null;
    };

    expect(gmail.mailboxUrl).toBe(
      "https://mail.google.com/mail/?authuser=link%40example.com#all/18c2a",
    );
    expect(mailpit.mailboxUrl).toBeNull();
  });

  it("returns the outcome and the delivery state in the list, and null before a decision", async () => {
    const cookie = await signIn("decision-list@example.com");
    const mine = await addAccount("decision-list@example.com");
    const decided = await addMessage(mine, "decided", "2026-11-21T10:00:00Z");

    await addMessage(mine, "undecided", "2026-11-20T10:00:00Z");
    await database.db.insert(replyDecisions).values({
      messageId: decided,
      userId: mine.userId,
      outcome: "answer",
      body: "Friday.",
      deliveryMode: "draft",
      deliveryState: "pending",
    });

    const body = (await (await get("/api/messages", cookie)).json()) as {
      messages: { subject: string; outcome: string | null; deliveryState: string | null }[];
    };

    expect(
      body.messages.map(({ subject, outcome, deliveryState }) => [subject, outcome, deliveryState]),
    ).toEqual([
      ["decided", "answer", "pending"],
      ["undecided", null, null],
    ]);
  });

  it("returns the whole decision of one message with the playbooks that it cites", async () => {
    const cookie = await signIn("decision-one@example.com");
    const mine = await addAccount("decision-one@example.com");
    const id = await addMessage(mine, "with a decision", "2026-11-20T10:00:00Z");

    const [playbook] = await database.db
      .insert(playbooks)
      .values({ userId: mine.userId, topic: "Deadline", information: "Friday.", timezone: "UTC" })
      .returning({ id: playbooks.id });

    await database.db.insert(replyDecisions).values({
      messageId: id,
      userId: mine.userId,
      outcome: "answer",
      body: "The deadline is Friday.",
      citations: [playbook?.id ?? ""],
      reasons: [],
      deliveryMode: "send",
      deliveryState: "started",
      deliveryRequest: { to: "sender@example.com" },
      deliveryAttempts: 1,
      deliveryStartedAt: new Date("2026-11-23T10:00:00Z"),
    });

    const detail = (await (await get(`/api/messages/${id}`, cookie)).json()) as {
      outcome: string;
      decision: {
        body: string;
        citedPlaybooks: { id: string; topic: string }[];
        delivery: {
          mode: string;
          state: string;
          request: unknown;
          attempts: number;
          startedAt: string;
        };
      };
    };

    expect(detail.outcome).toBe("answer");
    expect(detail.decision.body).toBe("The deadline is Friday.");
    expect(detail.decision.citedPlaybooks).toEqual([{ id: playbook?.id, topic: "Deadline" }]);
    expect(detail.decision.delivery).toMatchObject({
      mode: "send",
      state: "started",
      request: { to: "sender@example.com" },
      attempts: 1,
      startedAt: "2026-11-23T10:00:00.000Z",
    });
  });

  it("returns a null decision for a message that the pipeline has not decided", async () => {
    const cookie = await signIn("decision-none@example.com");
    const mine = await addAccount("decision-none@example.com");
    const id = await addMessage(mine, "pending", "2026-11-20T10:00:00Z");

    expect(
      ((await (await get(`/api/messages/${id}`, cookie)).json()) as { decision: unknown }).decision,
    ).toBeNull();
  });

  it("lists a playbook once when the decision cites it twice, and skips a citation that is not an id", async () => {
    const cookie = await signIn("decision-dup@example.com");
    const mine = await addAccount("decision-dup@example.com");
    const id = await addMessage(mine, "duplicate citations", "2026-11-20T10:00:00Z");

    const [playbook] = await database.db
      .insert(playbooks)
      .values({ userId: mine.userId, topic: "Deadline", information: "Friday.", timezone: "UTC" })
      .returning({ id: playbooks.id });

    await database.db.insert(replyDecisions).values({
      messageId: id,
      userId: mine.userId,
      outcome: "answer",
      body: "Reply",
      citations: [playbook?.id ?? "", "not-an-id", playbook?.id ?? ""],
    });

    const detail = (await (await get(`/api/messages/${id}`, cookie)).json()) as {
      decision: { citedPlaybooks: unknown[] };
    };

    expect(detail.decision.citedPlaybooks).toEqual([{ id: playbook?.id, topic: "Deadline" }]);
  });

  it("does not return the cited playbook of another user", async () => {
    const cookie = await signIn("decision-scope@example.com");
    const mine = await addAccount("decision-scope@example.com");

    await signIn("decision-scope-other@example.com");

    const theirs = await addAccount("decision-scope-other@example.com");
    const id = await addMessage(mine, "scoped", "2026-11-20T10:00:00Z");

    const [foreign] = await database.db
      .insert(playbooks)
      .values({ userId: theirs.userId, topic: "Secret", information: "No.", timezone: "UTC" })
      .returning({ id: playbooks.id });

    await database.db.insert(replyDecisions).values({
      messageId: id,
      userId: mine.userId,
      outcome: "answer",
      body: "Reply",
      citations: [foreign?.id ?? ""],
    });

    const detail = (await (await get(`/api/messages/${id}`, cookie)).json()) as {
      decision: { citedPlaybooks: unknown[] };
    };

    expect(detail.decision.citedPlaybooks).toEqual([]);
  });

  it("records a simulated email on the user's development account and publishes it", async () => {
    const cookie = await signIn("sim@example.com");
    const owner = await addAccount("sim@example.com");

    const response = await post(
      "/api/messages/simulate",
      { from: "Boss@Example.com", subject: "Plan", body: "Hello", providerMessageId: "p-1" },
      cookie,
    );

    const { messageId, created } = (await response.json()) as {
      messageId: string;
      created: boolean;
    };

    expect(response.status).toBe(201);
    expect(created).toBe(true);

    const [row] = await database.db.select().from(messages).where(eq(messages.id, messageId));

    expect(row).toMatchObject({
      userId: owner.userId,
      channelAccountId: owner.accountId,
      provider: "mailpit",
      providerMessageId: "p-1",
      fromAddress: "boss@example.com",
      toAddresses: ["sim@example.com"],
      status: "received",
    });

    expect(publish).toHaveBeenCalledOnce();
  });

  it("answers a simulation for a user with no development account with a conflict", async () => {
    const cookie = await signIn("noaccount@example.com");

    const response = await post("/api/messages/simulate", { from: "a@b.co", body: "x" }, cookie);

    expect(response.status).toBe(409);
  });

  it("rejects an invalid simulated email", async () => {
    const cookie = await signIn("badsim@example.com");

    expect((await post("/api/messages/simulate", { body: "x" }, cookie)).status).toBe(400);
  });

  it("does not offer the simulation route when it is turned off", async () => {
    const closed = createApp({
      auth: createAuth({
        db: database.db,
        emailSender: sender,
        logger: createSilentLogger(),
        secret: "test-secret-test-secret-test-secret-1234",
        baseURL: "http://localhost:3000",
        trustedOrigins: [ORIGIN],
      }),
      db: database.db,
      logger: createSilentLogger(),
      requestKnowledgeIndex: async () => {},
      mcp: { secret: "an-mcp-test-secret-of-at-least-32-chars" },
    });

    const cookie = await signIn("closed@example.com");

    await addAccount("closed@example.com");

    const response = await closed.request("/api/messages/simulate", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ from: "a@b.co", body: "x" }),
    });

    const invalid = await closed.request("/api/messages/simulate", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(404);
    expect(invalid.status).toBe(404);
  });

  it("does not split an emoji at the end of the preview", async () => {
    const cookie = await signIn("emoji@example.com");
    const owner = await addAccount("emoji@example.com");
    const id = await addMessage(owner, "emoji", "2026-11-20T10:00:00Z");

    await database.db
      .update(messages)
      .set({ body: `${"a".repeat(299)}😀 tail` })
      .where(eq(messages.id, id));

    const body = (await (await get("/api/messages", cookie)).json()) as ListResponse;

    expect(body.messages[0]?.preview).toBe("a".repeat(299));
  });
});
