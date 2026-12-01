import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authClient = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));

const adminApi = vi.hoisted(() => ({
  overview: { $get: vi.fn() },
  pipelines: { $get: vi.fn() },
  "audit-log": { $get: vi.fn() },
  users: { $get: vi.fn(), ":id": { $get: vi.fn() } },
}));

vi.mock("../../modules/auth/auth-client", () => ({ authClient }));

vi.mock("../../modules/api/api-client", () => ({ api: { api: { admin: adminApi } } }));

import { OVERVIEW } from "../../fixtures";
import { renderApp } from "../../testing";

const MEMBER_ID = "11111111-1111-4111-8111-111111111111";

/** Finds the number that a `Stat` shows under `label`, inside `container`. */
function statOf(container: HTMLElement, label: string) {
  return within(container).getByText(label).nextElementSibling?.textContent;
}

describe("statistics", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authClient.getSession.mockResolvedValue({
      data: { user: { id: "a1", name: "", email: "admin@example.com", role: "admin" } },
      error: null,
    });
    adminApi.overview.$get.mockImplementation(async () => Response.json(OVERVIEW));
  });

  it("shows the overview, with a zero for a status that no email has", async () => {
    await renderApp("/");

    const emailsNow = (await screen.findByText("Emails now")).closest("[data-slot=card]");
    const byStatus = screen.getByText("Emails by status").closest("[data-slot=card]");

    expect(statOf(emailsNow as HTMLElement, "Stuck")).toBe("1");
    expect(statOf(byStatus as HTMLElement, "Reply ready")).toBe("31");
    expect(statOf(byStatus as HTMLElement, "Escalated")).toBe("0");
    expect(screen.getByText("microsoft")).toBeTruthy();
  });

  it("lists the emails in progress and marks the stuck ones", async () => {
    adminApi.pipelines.$get.mockImplementation(async () =>
      Response.json({
        inProgress: [
          {
            id: "e1",
            userId: MEMBER_ID,
            userEmail: "dewi@example.com",
            status: "queued",
            since: "2026-12-01T08:00:00.000Z",
            stuck: true,
          },
          {
            id: "e2",
            userId: MEMBER_ID,
            userEmail: "dewi@example.com",
            status: "processing",
            since: "2026-12-01T09:55:00.000Z",
            stuck: false,
          },
        ],
        inProgressTotal: 2,
        failures: [
          { reason: "pipeline_error", total: 3, lastAt: "2026-12-01T09:00:00.000Z" },
          { reason: "new_reason", total: 1, lastAt: "2026-12-01T09:00:00.000Z" },
        ],
      }),
    );

    await renderApp("/pipelines");

    const stuck = (await screen.findByText("e1")).closest("tr") as HTMLElement;
    const running = screen.getByText("e2").closest("tr") as HTMLElement;

    expect(within(stuck).getByText("Stuck")).toBeTruthy();
    expect(within(running).queryByText("Stuck")).toBeNull();
    expect(screen.getByText("The reply pipeline stopped with an error")).toBeTruthy();
    expect(screen.getAllByText("new_reason")).toHaveLength(2);
  });

  it("names who acted in the audit log, including the command line", async () => {
    adminApi["audit-log"].$get.mockImplementation(async () =>
      Response.json({
        entries: [
          {
            id: "l2",
            action: "user.banned",
            adminEmail: "admin@example.com",
            actor: "admin",
            targetUserId: MEMBER_ID,
            targetEmail: "dewi@example.com",
            reason: "Sends spam",
            createdAt: "2026-12-01T09:00:00.000Z",
          },
          {
            id: "l1",
            action: "admin.created_by_cli",
            adminEmail: null,
            actor: "command_line",
            targetUserId: null,
            targetEmail: "ops@example.com",
            reason: null,
            createdAt: "2026-11-30T09:00:00.000Z",
          },
        ],
        total: 51,
        page: 1,
        pageSize: 50,
      }),
    );

    await renderApp("/audit-log");

    const ban = (await screen.findByText("Sends spam")).closest("tr") as HTMLElement;
    const created = screen.getByText("ops@example.com").closest("tr") as HTMLElement;

    expect(within(ban).getByRole("link", { name: "dewi@example.com" })).toBeTruthy();
    expect(within(created).getByText("Command line")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Next page" })).toBeTruthy();
  });
});
