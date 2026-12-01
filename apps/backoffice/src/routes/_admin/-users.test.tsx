import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authClient = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
}));

const userApi = vi.hoisted(() => ({
  $get: vi.fn(),
  $delete: vi.fn(),
  ban: { $post: vi.fn() },
  unban: { $post: vi.fn() },
  "sign-out": { $post: vi.fn() },
}));

const usersApi = vi.hoisted(() => ({ $get: vi.fn(), ":id": userApi }));

vi.mock("../../modules/auth/auth-client", () => ({ authClient }));

vi.mock("../../modules/api/api-client", () => ({
  api: { api: { admin: { users: usersApi } } },
}));

import { renderApp } from "../../testing";

const ADMIN_ID = "a1";
const MEMBER_ID = "11111111-1111-4111-8111-111111111111";

const SUMMARY = {
  id: MEMBER_ID,
  email: "dewi@example.com",
  name: "Dewi Lestari",
  role: "user",
  banned: false,
  banReason: null,
  createdAt: "2026-11-02T09:00:00.000Z",
  lastSignInAt: "2026-11-30T09:00:00.000Z",
  mailboxes: 1,
  playbooks: 3,
  emails: 42,
  failedEmails: 2,
};

const DETAIL = {
  ...SUMMARY,
  mailboxes: [
    {
      id: "m1",
      channel: "email",
      provider: "google",
      status: "active",
      createdAt: "2026-11-02T09:05:00.000Z",
    },
  ],
  playbooks: [
    {
      id: "p1",
      topic: "Refunds",
      enabled: true,
      startsAt: null,
      endsAt: null,
      timezone: "UTC",
      periodStatus: "active",
      uses: 3,
      lastUsedAt: "2026-11-30T10:00:00.000Z",
      byOutcome: { answer: 2, escalate: 1 },
    },
    {
      id: "p2",
      topic: "Holiday hours",
      enabled: false,
      startsAt: "2026-12-20T00:00:00.000Z",
      endsAt: null,
      timezone: "UTC",
      periodStatus: "scheduled",
      uses: 0,
      lastUsedAt: null,
      byOutcome: {},
    },
  ],
  activeSessions: 1,
  accessTokens: 0,
};

const noContent = () => new Response(null, { status: 204 });

describe("users", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authClient.getSession.mockResolvedValue({
      data: { user: { id: ADMIN_ID, name: "", email: "admin@example.com", role: "admin" } },
      error: null,
    });
    usersApi.$get.mockImplementation(async () =>
      Response.json({ users: [SUMMARY], total: 1, page: 1, pageSize: 25 }),
    );
    userApi.$get.mockImplementation(async () => Response.json(DETAIL));
  });

  it("lists users with their usage", async () => {
    await renderApp("/users");

    const row = (await screen.findByRole("link", { name: "dewi@example.com" })).closest("tr");

    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("Dewi Lestari")).toBeTruthy();
    expect(within(row as HTMLElement).getByText("42")).toBeTruthy();
  });

  it("puts the search in the address and sends it to the API", async () => {
    const user = userEvent.setup();
    const router = await renderApp("/users");

    await user.type(await screen.findByLabelText("Search by email or name"), "dewi");
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(router.state.location.search).toEqual({ search: "dewi" });
    expect(usersApi.$get).toHaveBeenLastCalledWith({
      query: { search: "dewi", page: "1", pageSize: "25" },
    });
  });

  it("links back to the first page from a page past the end", async () => {
    usersApi.$get.mockImplementation(async () =>
      Response.json({ users: [], total: 1, page: 2, pageSize: 25 }),
    );

    await renderApp("/users?page=2");

    expect(await screen.findByText(/This page has no users/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the first page" })).toBeTruthy();
  });

  it("shows how the pipeline used each of the user's playbooks", async () => {
    await renderApp(`/users/${MEMBER_ID}`);

    const refunds = (await screen.findByText("Refunds")).closest("tr") as HTMLElement;
    const holidays = screen.getByText("Holiday hours").closest("tr") as HTMLElement;

    expect(within(refunds).getByText("Active")).toBeTruthy();
    expect(within(refunds).getByText("2 answered, 1 escalated")).toBeTruthy();
    expect(within(holidays).getByText("Off")).toBeTruthy();
    expect(within(holidays).getByText("0")).toBeTruthy();
  });

  it("shows an error when an action does not reach the server", async () => {
    const user = userEvent.setup();

    userApi["sign-out"].$post.mockRejectedValue(new TypeError("Failed to fetch"));
    await renderApp(`/users/${MEMBER_ID}`);

    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sign out everywhere" }),
    );

    expect(await screen.findByText("That did not work. Try again in a moment.")).toBeTruthy();
  });

  it("bans a user with a reason", async () => {
    const user = userEvent.setup();

    userApi.ban.$post.mockImplementation(async () => noContent());
    await renderApp(`/users/${MEMBER_ID}`);

    await user.click(await screen.findByRole("button", { name: "Ban user" }));
    await user.type(screen.getByLabelText("Reason"), "Sends spam");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Ban user" }));

    expect(userApi.ban.$post).toHaveBeenCalledWith({
      param: { id: MEMBER_ID },
      json: { reason: "Sends spam" },
    });
    expect(await screen.findByText("Banned dewi@example.com")).toBeTruthy();
  });

  it("shows the API's message for a missing reason", async () => {
    const user = userEvent.setup();

    userApi.ban.$post.mockImplementation(async () =>
      Response.json({ fieldErrors: { reason: ["Enter a reason"] } }, { status: 400 }),
    );
    await renderApp(`/users/${MEMBER_ID}`);

    await user.click(await screen.findByRole("button", { name: "Ban user" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Ban user" }));

    expect(await screen.findByText("Enter a reason")).toBeTruthy();
  });

  it("unbans a banned user", async () => {
    const user = userEvent.setup();

    userApi.$get.mockImplementation(async () =>
      Response.json({ ...DETAIL, banned: true, banReason: "Sends spam" }),
    );
    userApi.unban.$post.mockImplementation(async () => noContent());
    await renderApp(`/users/${MEMBER_ID}`);

    expect(await screen.findByText("Banned: Sends spam")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Unban user" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Unban user" }),
    );

    expect(userApi.unban.$post).toHaveBeenCalledWith({ param: { id: MEMBER_ID } });
  });

  it("signs a user out everywhere", async () => {
    const user = userEvent.setup();

    userApi["sign-out"].$post.mockImplementation(async () => noContent());
    await renderApp(`/users/${MEMBER_ID}`);

    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sign out everywhere" }),
    );

    expect(userApi["sign-out"].$post).toHaveBeenCalledWith({ param: { id: MEMBER_ID } });
    expect(await screen.findByText("Signed dewi@example.com out everywhere")).toBeTruthy();
  });

  it("deletes a user only after their email address is typed", async () => {
    const user = userEvent.setup();

    userApi.$delete.mockImplementation(async () => noContent());
    const router = await renderApp(`/users/${MEMBER_ID}`);

    await user.click(await screen.findByRole("button", { name: "Delete user" }));

    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete user" });

    await user.type(within(dialog).getByLabelText("Type dewi@example.com to confirm"), "dewi@");

    expect(confirm).toHaveProperty("disabled", true);

    await user.type(
      within(dialog).getByLabelText("Type dewi@example.com to confirm"),
      "example.com",
    );
    await user.click(confirm);

    expect(userApi.$delete).toHaveBeenCalledWith({
      param: { id: MEMBER_ID },
      json: { confirmEmail: "dewi@example.com" },
    });
    expect(await screen.findByRole("heading", { name: "Users" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/users");
  });

  it("offers no action on the admin's own account", async () => {
    userApi.$get.mockImplementation(async () =>
      Response.json({ ...DETAIL, id: ADMIN_ID, email: "admin@example.com", role: "admin" }),
    );

    await renderApp(`/users/${ADMIN_ID}`);

    expect(await screen.findByText(/Admins cannot act on their own account/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete user" })).toBeNull();
  });

  it("says when a user does not exist", async () => {
    userApi.$get.mockImplementation(async () =>
      Response.json({ error: "Not found" }, { status: 404 }),
    );

    await renderApp(`/users/${MEMBER_ID}`);

    expect(await screen.findByText(/This user does not exist/)).toBeTruthy();
  });
});
