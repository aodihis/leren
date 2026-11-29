import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authClient = vi.hoisted(() => ({ getSession: vi.fn() }));

const patchProfile = vi.hoisted(() => vi.fn());

vi.mock("../../modules/auth/auth-client", () => ({ authClient }));

const listPlaybooks = vi.hoisted(() => vi.fn());

const emailTemplatesApi = vi.hoisted(() => ({
  $get: vi.fn(),
  $post: vi.fn(),
  ":id": { $put: vi.fn(), $delete: vi.fn() },
}));

vi.mock("../../modules/api/api-client", () => ({
  api: {
    api: {
      me: { $patch: patchProfile },
      playbooks: { $get: listPlaybooks },
      "email-templates": emailTemplatesApi,
    },
  },
}));

import { renderApp } from "../../testing";

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("profile route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listPlaybooks.mockImplementation(async () => Response.json({ playbooks: [] }));
    emailTemplatesApi.$get.mockImplementation(async () => Response.json({ emailTemplates: [] }));
    authClient.getSession.mockResolvedValue({
      data: {
        user: {
          id: "u1",
          name: "Ada Lovelace",
          email: "ada@example.com",
          firstName: "Ada",
          lastName: null,
        },
      },
      error: null,
    });
  });

  it("shows the user's email and current name", async () => {
    await renderApp("/profile");

    const main = within(await screen.findByRole("main"));

    expect(main.getByText("ada@example.com")).toBeTruthy();
    expect((screen.getByLabelText("First name") as HTMLInputElement).value).toBe("Ada");
    expect((screen.getByLabelText("Last name") as HTMLInputElement).value).toBe("");
  });

  it("saves the edited name and opens the home page", async () => {
    patchProfile.mockResolvedValue(jsonResponse({ user: {} }, 200));
    const user = userEvent.setup();
    const router = await renderApp("/profile");

    await user.type(await screen.findByLabelText("Last name"), "Lovelace");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("heading", { name: "Overview" })).toBeTruthy();
    expect(patchProfile).toHaveBeenCalledExactlyOnceWith({
      json: { firstName: "Ada", lastName: "Lovelace", replyInstruction: "" },
    });
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows the API's field errors next to the fields it rejects", async () => {
    patchProfile.mockResolvedValue(
      jsonResponse({ fieldErrors: { firstName: ["First name is required"] } }, 400),
    );
    const user = userEvent.setup();
    const router = await renderApp("/profile");

    await user.click(await screen.findByRole("button", { name: "Save" }));

    expect(await screen.findByText("First name is required")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/profile");
  });

  it("shows a general error when the save fails for another reason", async () => {
    patchProfile.mockResolvedValue(jsonResponse({ error: "boom" }, 500));
    const user = userEvent.setup();
    const router = await renderApp("/profile");

    await user.click(await screen.findByRole("button", { name: "Save" }));

    expect(await screen.findByText("Could not save your profile")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/profile");
  });

  describe("email templates", () => {
    const signature = {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Signature",
      body: "<p>Hi,</p><p>{reply}</p>",
      updatedAt: "2026-11-29T00:00:00.000Z",
      playbooks: [
        { id: "p1", topic: "Office hours", inUse: true },
        { id: "p2", topic: "Old sale", inUse: false },
      ],
    };

    it("creates an email template with the reply placeholder in its body", async () => {
      emailTemplatesApi.$post.mockResolvedValue(jsonResponse({ emailTemplate: signature }, 201));
      const user = userEvent.setup();

      const router = await renderApp("/profile");
      await user.click(await screen.findByRole("tab", { name: "Email templates" }));

      expect(router.state.location.search).toEqual({ tab: "email-templates" });

      await user.click(await screen.findByRole("button", { name: "New email template" }));

      const dialog = within(await screen.findByRole("dialog"));

      expect(dialog.getByRole("button", { name: "Insert reply" })).toHaveProperty("disabled", true);

      await user.type(dialog.getByLabelText("Name"), "Signature");
      await user.click(dialog.getByRole("button", { name: "Create email template" }));

      expect(emailTemplatesApi.$post).toHaveBeenCalledExactlyOnceWith({
        json: { name: "Signature", body: expect.stringContaining("{reply}") },
      });
    });

    it("shows the API's message for a rejected body", async () => {
      emailTemplatesApi.$post.mockResolvedValue(
        jsonResponse(
          { fieldErrors: { body: ["The email template must contain {reply} exactly once"] } },
          400,
        ),
      );
      const user = userEvent.setup();

      await renderApp("/profile?tab=email-templates");
      await user.click(await screen.findByRole("button", { name: "New email template" }));

      const dialog = within(await screen.findByRole("dialog"));

      await user.type(dialog.getByLabelText("Name"), "Signature");
      await user.click(dialog.getByRole("button", { name: "Create email template" }));

      expect(
        await dialog.findByText("The email template must contain {reply} exactly once"),
      ).toBeTruthy();
    });

    it("names the enabled playbooks that use an email template before it is deleted", async () => {
      emailTemplatesApi.$get.mockImplementation(async () =>
        Response.json({ emailTemplates: [signature] }),
      );
      emailTemplatesApi[":id"].$delete.mockResolvedValue(new Response(null, { status: 204 }));
      const user = userEvent.setup();

      await renderApp("/profile?tab=email-templates");
      await user.click(await screen.findByRole("button", { name: "Delete Signature" }));

      const dialog = within(await screen.findByRole("alertdialog"));

      expect(dialog.getByText("Office hours")).toBeTruthy();
      expect(dialog.queryByText("Old sale")).toBeNull();

      await user.click(dialog.getByRole("button", { name: "Delete email template" }));

      expect(emailTemplatesApi[":id"].$delete).toHaveBeenCalledExactlyOnceWith({
        param: { id: signature.id },
      });
    });
  });
});
