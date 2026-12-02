import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authClient = vi.hoisted(() => ({ getSession: vi.fn() }));

const messagesApi = vi.hoisted(() => ({
  $get: vi.fn(),
  senders: { $get: vi.fn() },
  ":id": { $get: vi.fn() },
}));

vi.mock("../../../modules/auth/auth-client", () => ({ authClient }));

vi.mock("../../../modules/api/api-client", () => ({
  api: { api: { messages: messagesApi } },
}));

import { renderApp } from "../../../testing";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const MESSAGE_ID = "11111111-1111-4111-8111-111111111111";
const PLAYBOOK_ID = "22222222-2222-4222-8222-222222222222";

const summary = {
  id: MESSAGE_ID,
  from: "sender@example.com",
  to: ["owner@example.com"],
  subject: "Deadline",
  status: "drafted",
  statusReason: null,
  receivedAt: "2026-11-23T10:00:00.000Z",
  outcome: "answer",
  deliveryState: "completed",
  cc: [],
  mailboxUrl: null,
};

const detail = {
  ...summary,
  body: "When is the deadline?",
  decision: {
    outcome: "answer",
    body: "The deadline is Friday.",
    category: "project_question",
    citations: [PLAYBOOK_ID],
    citedPlaybooks: [{ id: PLAYBOOK_ID, topic: "Deadline" }],
    playbookIds: [PLAYBOOK_ID],
    reasons: [],
    revisions: 1,
    evaluations: [{ pass: true, issues: [] }],
    createdAt: "2026-11-23T10:00:01.000Z",
    delivery: {
      mode: "draft",
      state: "completed",
      request: { to: "sender@example.com" },
      response: { id: "draft-1" },
      attempts: 1,
      startedAt: "2026-11-23T10:00:02.000Z",
      finishedAt: "2026-11-23T10:00:03.000Z",
      mailboxDraftId: "draft-1",
      sentMessageId: null,
      error: null,
    },
  },
};

async function openFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /^Filters/ }));
}

describe("processed emails routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    messagesApi.senders.$get.mockImplementation(() =>
      jsonResponse({
        domains: [{ value: "@acme.com", count: 3 }],
        addresses: [{ value: "boss@acme.com", count: 2 }],
      }),
    );
    authClient.getSession.mockResolvedValue({
      data: { user: { id: "u1", name: "Ada", email: "ada@example.com" } },
      error: null,
    });
  });

  it("lists the emails with their status, outcome and delivery state", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({
        messages: [
          summary,
          {
            ...summary,
            id: "m2",
            subject: "Newsletter",
            status: "not_applicable",
            outcome: null,
            deliveryState: null,
          },
        ],
        nextCursor: null,
      }),
    );

    await renderApp("/emails");

    expect(await screen.findByRole("link", { name: "Deadline" })).toBeTruthy();
    const table = within(screen.getByRole("table"));

    expect(table.getByText("Reply ready")).toBeTruthy();
    expect(table.getByText("Answer")).toBeTruthy();
    expect(table.getByText("Delivered")).toBeTruthy();
    expect(table.getByText("Ignored")).toBeTruthy();
    expect(messagesApi.$get).toHaveBeenCalledWith({
      query: { limit: "25", status: undefined, cursor: undefined },
    });
  });

  it("explains when there is nothing to show", async () => {
    messagesApi.$get.mockImplementation(() => jsonResponse({ messages: [], nextCursor: null }));

    await renderApp("/emails");

    expect(await screen.findByText("No email has been processed yet.")).toBeTruthy();
    expect(screen.getByText("Emails appear here after the assistant receives them.")).toBeTruthy();
  });

  it("says that the filters matched nothing, and how to widen the search", async () => {
    messagesApi.$get.mockImplementation(() => jsonResponse({ messages: [], nextCursor: null }));

    const sender = encodeURIComponent('["@acme.com","ana@example.org"]');

    await renderApp(`/emails?status=sent&sender=${sender}&since=2026-11-20T00:00:00.000Z`);

    const notice = await screen.findByRole("status");

    expect(within(notice).getByText("No email matches these filters.")).toBeTruthy();
    expect(within(notice).getByText(/use @domain to match every address of a domain/)).toBeTruthy();
    expect(within(notice).getByText(/Try a wider time range/)).toBeTruthy();
    expect(within(notice).getByRole("link", { name: "Show all emails" })).toBeTruthy();
  });

  it("suggests removing a filter when no sender or time range is set", async () => {
    messagesApi.$get.mockImplementation(() => jsonResponse({ messages: [], nextCursor: null }));

    await renderApp("/emails?outcome=escalate&failed=true");

    const notice = await screen.findByRole("status");

    expect(within(notice).getByText("Try removing a filter.")).toBeTruthy();
  });

  it("says that no sender matches a search, and how to filter by one anyway", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    messagesApi.senders.$get.mockImplementation(() => jsonResponse({ domains: [], addresses: [] }));
    const user = userEvent.setup();

    await renderApp("/emails");
    await user.type(await screen.findByRole("combobox", { name: "Sender" }), "zzz");

    expect(
      await screen.findByText(/No sender matches "zzz"\. Type a full address, or @domain/),
    ).toBeTruthy();
  });

  it("filters by the status in the address and offers the next page", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: "next-page" }),
    );

    await renderApp("/emails?status=drafted");

    expect(await screen.findByRole("link", { name: "Older emails" })).toBeTruthy();
    expect(messagesApi.$get).toHaveBeenCalledWith({
      query: { limit: "25", status: "drafted", cursor: undefined },
    });
  });

  it("loads the list again with the status that the user chooses", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await openFilters(user);
    await user.selectOptions(screen.getByLabelText("Status"), "failed");

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: { limit: "25", status: "failed", cursor: undefined },
      }),
    );
  });

  it("loads the list again with the outcome that the user chooses", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await openFilters(user);
    await user.selectOptions(screen.getByLabelText("Outcome"), "escalate");

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({ outcome: "escalate" }),
      }),
    );
  });

  it("loads the list again with the delivery state that the user chooses", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await openFilters(user);
    await user.selectOptions(screen.getByLabelText("Delivery"), "failed");

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({ deliveryState: "failed" }),
      }),
    );
  });

  it("filters by the time range and the senders in the address", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );

    const range = "since=2026-11-20T00:00:00.000Z&until=2026-11-22T00:00:00.000Z";

    await renderApp(
      `/emails?${range}&sender=${encodeURIComponent('["@acme.com","Boss@Acme.com"]')}`,
    );

    expect(await screen.findByText("@acme.com")).toBeTruthy();
    expect(screen.getByText("boss@acme.com")).toBeTruthy();
    expect(messagesApi.$get).toHaveBeenCalledWith({
      query: expect.objectContaining({
        since: "2026-11-20T00:00:00.000Z",
        until: "2026-11-22T00:00:00.000Z",
        sender: ["@acme.com", "boss@acme.com"],
      }),
    });
  });

  it("drops a sender that is not an address or a domain, and an end before the start", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );

    const range = "since=2026-11-22T00:00:00.000Z&until=2026-11-20T00:00:00.000Z";

    await renderApp(`/emails?${range}&sender=${encodeURIComponent('["acme.com"]')}`);

    expect(await screen.findByRole("link", { name: "Deadline" })).toBeTruthy();
    expect(messagesApi.$get).toHaveBeenCalledWith({
      query: expect.objectContaining({
        since: "2026-11-22T00:00:00.000Z",
        until: undefined,
        sender: undefined,
      }),
    });
  });

  it("loads the list again with the time that the user enters", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await openFilters(user);
    await user.type(screen.getByLabelText("Received from"), "2026-11-20T10:30");

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({
          since: new Date("2026-11-20T10:30").toISOString(),
        }),
      }),
    );
  });

  it("searches the senders, and filters by the domain that the user picks", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await user.type(await screen.findByRole("combobox", { name: "Sender" }), "@acme");
    await vi.waitFor(() =>
      expect(messagesApi.senders.$get).toHaveBeenCalledWith({ query: { q: "@acme" } }),
    );
    await user.click(await screen.findByRole("option", { name: /^@acme\.com/ }));

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({ sender: ["@acme.com"] }),
      }),
    );
  });

  it("offers an address that the user types even when no mail came from it", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await user.type(await screen.findByRole("combobox", { name: "Sender" }), "new@other.io");
    await user.click(await screen.findByRole("option", { name: "new@other.io" }));

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({ sender: ["new@other.io"] }),
      }),
    );
  });

  it("clears every filter from the Filters panel", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails?status=drafted&outcome=answer");
    await openFilters(user);

    const panel = await screen.findByRole("dialog");

    expect((within(panel).getByLabelText("Status") as HTMLSelectElement).value).toBe("drafted");

    await user.click(within(panel).getByRole("button", { name: "Reset filters" }));

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: { limit: "25", cursor: undefined },
      }),
    );
    expect((within(panel).getByLabelText("Status") as HTMLSelectElement).value).toBe("");
  });

  it("sets the failed filter from the Filters panel, and counts it", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails");
    await openFilters(user);
    await user.click(
      within(await screen.findByRole("dialog")).getByLabelText("Failed emails only"),
    );

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({ failed: "true" }),
      }),
    );
    expect(screen.getByRole("button", { name: /^Filters/, hidden: true }).textContent).toContain(
      "1",
    );
  });

  it("keeps the selected senders while the user types a search", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    messagesApi.senders.$get.mockImplementation(() => jsonResponse({ domains: [], addresses: [] }));
    const user = userEvent.setup();
    const sender = encodeURIComponent('["@acme.com","ana@example.org"]');

    await renderApp(`/emails?sender=${sender}`);
    await user.type(await screen.findByRole("combobox", { name: "Sender" }), "zzz");

    expect(await screen.findByText(/No sender matches "zzz"/)).toBeTruthy();
    expect(screen.getByText("@acme.com")).toBeTruthy();
    expect(screen.getByText("ana@example.org")).toBeTruthy();
  });

  it("clears every filter at once", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails?status=drafted&outcome=answer");
    await user.click(await screen.findByRole("link", { name: "Clear all filters" }));

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: { limit: "25", cursor: undefined },
      }),
    );
    expect(screen.queryByRole("link", { name: "Clear all filters" })).toBeNull();
  });

  it("shows the filters from the address as chips, and removes one at a time", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );
    const user = userEvent.setup();

    await renderApp("/emails?failed=true&since=2026-11-20T00:00:00.000Z");

    const chips = await screen.findByRole("list", { name: "Active filters" });

    expect(within(chips).getByText("Failed emails only")).toBeTruthy();
    expect(within(chips).getByText(/Received from/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Filters/ }).textContent).toContain("2");
    expect(messagesApi.$get).toHaveBeenCalledWith({
      query: expect.objectContaining({ failed: "true", since: "2026-11-20T00:00:00.000Z" }),
    });

    await user.click(screen.getByRole("button", { name: "Remove filter Failed emails only" }));

    await vi.waitFor(() =>
      expect(messagesApi.$get).toHaveBeenLastCalledWith({
        query: expect.objectContaining({ failed: undefined, since: "2026-11-20T00:00:00.000Z" }),
      }),
    );
    expect(screen.queryByText("Failed emails only")).toBeNull();
  });

  it("drops a malformed instant from the address and shows every email since a valid one", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [{ ...summary, subject: "" }], nextCursor: null }),
    );

    await renderApp("/emails?since=yesterday");

    expect(await screen.findByRole("link", { name: "(no subject)" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Active filters" })).toBeNull();
    expect(messagesApi.$get).toHaveBeenCalledWith({
      query: expect.objectContaining({ since: undefined }),
    });
  });

  it("offers the newest page from a later page", async () => {
    messagesApi.$get.mockImplementation(() =>
      jsonResponse({ messages: [summary], nextCursor: null }),
    );

    await renderApp("/emails?cursor=page-2&since=2026-11-20T00:00:00.000Z");

    expect(await screen.findByRole("link", { name: "Newest emails" })).toBeTruthy();
    expect(screen.getByText(/Received from/)).toBeTruthy();
  });

  it("explains when the list cannot be loaded", async () => {
    messagesApi.$get.mockImplementation(() => jsonResponse({ error: "boom" }, 500));

    await renderApp("/emails");

    expect(await screen.findByText(/Could not load your processed emails/)).toBeTruthy();
  });

  it("shows the received email first and the decision in its own tab", async () => {
    messagesApi[":id"].$get.mockImplementation(() => jsonResponse(detail));
    const user = userEvent.setup();
    const router = await renderApp(`/emails/${MESSAGE_ID}`);

    expect(await screen.findByRole("heading", { name: "Deadline" })).toBeTruthy();
    expect(screen.getByText("When is the deadline?")).toBeTruthy();
    expect(screen.queryByText("Back to processed emails")).toBeNull();
    expect(screen.queryByText("The deadline is Friday.")).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Decision" }));

    expect(router.state.location.search).toEqual({ tab: "decision" });
    expect(await screen.findByText("The deadline is Friday.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Deadline", description: "" })).toBeTruthy();
    expect(screen.getByText("Delivered")).toBeTruthy();
    expect(screen.getByText("Technical details")).toBeTruthy();
  });

  it("shows a delivery error as a label and not as its code", async () => {
    messagesApi[":id"].$get.mockImplementation(() =>
      jsonResponse({
        ...detail,
        status: "failed",
        statusReason: "delivery_unavailable",
        decision: {
          ...detail.decision,
          delivery: {
            ...detail.decision.delivery,
            state: "failed",
            error: { code: "delivery_unavailable", detail: null },
          },
        },
      }),
    );

    await renderApp(`/emails/${MESSAGE_ID}?tab=decision`);

    expect(await screen.findByText("The mailbox cannot send or save drafts")).toBeTruthy();
    expect(screen.queryByText("delivery_unavailable")).toBeNull();
  });

  it("links to the email in its mailbox when the provider has a link", async () => {
    messagesApi[":id"].$get.mockImplementation(() =>
      jsonResponse({ ...detail, mailboxUrl: "https://mail.google.com/mail/#all/1" }),
    );

    await renderApp(`/emails/${MESSAGE_ID}`);

    expect(
      (await screen.findByRole("link", { name: "Open in mailbox" })).getAttribute("href"),
    ).toBe("https://mail.google.com/mail/#all/1");
  });

  it("shows the HTML and the plain text of a reply that an email template wrapped", async () => {
    messagesApi[":id"].$get.mockImplementation(() =>
      jsonResponse({
        ...detail,
        decision: {
          ...detail.decision,
          bodyHtml: "<p>The deadline is Friday.</p><hr /><p>Acme</p>",
        },
      }),
    );

    await renderApp(`/emails/${MESSAGE_ID}?tab=decision`);

    const frame = await screen.findByTitle("HTML reply");

    expect(frame.getAttribute("srcdoc")).toContain("<p>Acme</p>");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(screen.getByText("The deadline is Friday.")).toBeTruthy();
  });

  it("says so when the assistant has not decided yet", async () => {
    messagesApi[":id"].$get.mockImplementation(() =>
      jsonResponse({
        ...detail,
        status: "queued",
        outcome: null,
        deliveryState: null,
        decision: null,
      }),
    );

    await renderApp(`/emails/${MESSAGE_ID}?tab=decision`);

    expect(
      await screen.findByText("The assistant has not decided on this email yet."),
    ).toBeTruthy();
  });

  it("shows an escalation that has no reply, no citation and no delivery", async () => {
    messagesApi[":id"].$get.mockImplementation(() =>
      jsonResponse({
        ...detail,
        subject: "",
        to: [],
        status: "escalated",
        decision: {
          ...detail.decision,
          outcome: "escalate",
          body: null,
          citations: [],
          citedPlaybooks: [],
          reasons: ["No playbook matches the email reliably."],
          delivery: {
            ...detail.decision.delivery,
            mode: null,
            state: null,
            attempts: 0,
            startedAt: null,
            finishedAt: null,
            mailboxDraftId: null,
            request: null,
            response: null,
          },
        },
      }),
    );

    await renderApp(`/emails/${MESSAGE_ID}?tab=decision`);

    expect(await screen.findByRole("heading", { name: "(no subject)" })).toBeTruthy();
    expect(screen.getByText("No playbook matches the email reliably.")).toBeTruthy();
    expect(screen.getByText("The assistant wrote no reply.")).toBeTruthy();
    expect(screen.getByText("The reply cites no playbook.")).toBeTruthy();
    expect(screen.queryByText("Technical details")).toBeNull();
  });

  it("explains when the email cannot be loaded", async () => {
    messagesApi[":id"].$get.mockImplementation(() => jsonResponse({ error: "boom" }, 500));

    await renderApp(`/emails/${MESSAGE_ID}`);

    expect(await screen.findByText(/Could not load the email/)).toBeTruthy();
  });

  it("shows a message for an email that does not exist", async () => {
    messagesApi[":id"].$get.mockImplementation(() => jsonResponse({ error: "Not found" }, 404));

    await renderApp(`/emails/${MESSAGE_ID}`);

    expect(await screen.findByText("This email does not exist.")).toBeTruthy();
  });
});
