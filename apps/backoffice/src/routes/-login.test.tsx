import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authClient = vi.hoisted(() => ({
  getSession: vi.fn(),
  emailOtp: { sendVerificationOtp: vi.fn() },
  signIn: { emailOtp: vi.fn() },
  signOut: vi.fn(),
}));

const usersApi = vi.hoisted(() => ({ $get: vi.fn() }));

const overviewApi = vi.hoisted(() => ({ $get: vi.fn() }));

vi.mock("../modules/auth/auth-client", () => ({ authClient }));

vi.mock("../modules/api/api-client", () => ({
  api: { api: { admin: { users: usersApi, overview: overviewApi } } },
}));

import { OVERVIEW } from "../fixtures";
import { renderApp } from "../testing";

const ADMIN_SESSION = {
  data: { user: { id: "a1", name: "", email: "admin@example.com", role: "admin" } },
  error: null,
};

describe("backoffice sign-in", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authClient.getSession.mockResolvedValue({ data: null, error: null });
    usersApi.$get.mockImplementation(async () =>
      Response.json({ users: [], total: 0, page: 1, pageSize: 25 }),
    );
    overviewApi.$get.mockImplementation(async () => Response.json(OVERVIEW));
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    const router = await renderApp("/users");

    expect(router.state.location.pathname).toBe("/login");
    expect(await screen.findByText("Sign in to the backoffice")).toBeTruthy();
  });

  it("does not say whether the address belongs to an admin", async () => {
    const user = userEvent.setup();

    authClient.emailOtp.sendVerificationOtp.mockResolvedValue({ error: null });
    await renderApp("/login");

    await user.type(await screen.findByLabelText("Email"), "someone@example.com");
    await user.click(screen.getByRole("button", { name: "Send code" }));

    expect(
      await screen.findByText(
        "If someone@example.com belongs to an admin, we sent it a 6-digit code.",
      ),
    ).toBeTruthy();
  });

  it("opens the overview after a valid code", async () => {
    const user = userEvent.setup();

    authClient.emailOtp.sendVerificationOtp.mockResolvedValue({ error: null });
    authClient.signIn.emailOtp.mockImplementation(async () => {
      authClient.getSession.mockResolvedValue(ADMIN_SESSION);

      return { data: {}, error: null };
    });

    const router = await renderApp("/login");

    await user.type(await screen.findByLabelText("Email"), "admin@example.com");
    await user.click(screen.getByRole("button", { name: "Send code" }));
    await user.type(await screen.findByLabelText("Sign-in code"), "123456");

    expect(await screen.findByRole("heading", { name: "Overview" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows the error of an invalid code", async () => {
    const user = userEvent.setup();

    authClient.emailOtp.sendVerificationOtp.mockResolvedValue({ error: null });
    authClient.signIn.emailOtp.mockResolvedValue({ data: null, error: { message: "Invalid OTP" } });

    await renderApp("/login");

    await user.type(await screen.findByLabelText("Email"), "admin@example.com");
    await user.click(screen.getByRole("button", { name: "Send code" }));
    await user.type(await screen.findByLabelText("Sign-in code"), "123456");

    expect(await screen.findByText("Invalid OTP")).toBeTruthy();
  });

  it("tells a signed-in user who is not an admin that they have no access", async () => {
    authClient.getSession.mockResolvedValue({
      data: { user: { id: "u1", name: "", email: "member@example.com", role: "user" } },
      error: null,
    });

    const router = await renderApp("/users");

    expect(await screen.findByRole("heading", { name: "No access" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/no-access");
    expect(usersApi.$get).not.toHaveBeenCalled();
  });
});
