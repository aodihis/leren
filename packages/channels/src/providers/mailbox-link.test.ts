import { describe, expect, it } from "vitest";

import { mailboxLink } from "./mailbox-link";

describe("mailboxLink", () => {
  it("opens a Gmail message in the account that received it", () => {
    expect(
      mailboxLink({ provider: "google", providerMessageId: "18c2a", accountAddress: "me+a@x.com" }),
    ).toBe("https://mail.google.com/mail/?authuser=me%2Ba%40x.com#all/18c2a");
  });

  it.each(["microsoft", "zoho", "imap", "mailpit"])("has no link for %s", (provider) => {
    expect(
      mailboxLink({ provider, providerMessageId: "1", accountAddress: "me@x.com" }),
    ).toBeNull();
  });
});
