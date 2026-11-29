/**
 * Builds a link that opens an email in its web mailbox (decision 0073), or `null` when the provider
 * has no reliable one. Only Gmail has one, picking the Google account by its address. Outlook has
 * none, because personal and Microsoft 365 accounts open on different sites.
 */
export function mailboxLink(input: {
  provider: string;
  providerMessageId: string;
  accountAddress: string;
}): string | null {
  if (input.provider !== "google") {
    return null;
  }

  const account = encodeURIComponent(input.accountAddress);

  return `https://mail.google.com/mail/?authuser=${account}#all/${encodeURIComponent(input.providerMessageId)}`;
}
