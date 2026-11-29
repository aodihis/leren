# 0073. Keep the subject of every email, and the record of an email that is ignored

- Status: Superseded
- Date: 2026-11-29
- Affects: packages/inbox, apps/worker, packages/channels, apps/api, apps/platform, packages/mcp-server, docs/overview/README.md, docs/overview/guide.md
- Superseded by: [0075](0075-keep-email-subjects-and-skip-unhandled-emails.md)

## Context

[0064](0064-skipped-emails-are-not-kept.md) deletes the record of an email that no playbook handles, so the user cannot see what the assistant ignored or why. [0059](0059-redact-stored-email-text-after-processing.md) replaces the email addresses and phone numbers in the subject and the body of a message when its processing ends, so a subject such as "Invoice for ana@example.com" can no longer be searched for or recognised. Users want a short log of every email, ignored or processed, that they can find by its subject. This decision replaces 0059 and 0064.

## Decision

### Ignored emails

- The gate keeps the record of a message that no playbook handles. It moves the message from `received` to `not_applicable` with the reason of the skip and empties the body in the same conditional update. The subject, the sender, the recipients and the times are kept.
- The reason is `account_unavailable` when the account is missing or not active, `no_active_playbook` when no usable playbook names the account, and the skip reason of the first playbook otherwise, such as `sender_not_allowed` or `bulk_mail`.
- The reasons of the gate are a fixed set, `GATE_SKIP_REASONS` in `@leren/inbox`, so a message is ignored by the gate exactly when it is `not_applicable` with one of them. The API returns this as `ignored`, and the dashboard leaves such messages out of its counts.
- A message that the user's own account sent is still deleted, as 0064 decides, because it is the user's own mail and not something the assistant ignored.
- The update is conditional on the status `received`, so a record that has already been queued is never changed, and a repeated `email.received` does nothing.

### Redaction

- The subject of a message is never redacted. It is kept as it was received.
- The body of a processed message is redacted when its processing ends, as 0059 decides: email addresses and phone numbers become `[redacted]`, in the same transaction as the move to `not_applicable`, `escalated`, `sent` or `failed`, and a `drafted` message keeps its text until the delivery of its reply ends. Everything else that 0059 decides about the body applies unchanged.

### A link to the email

- The API adds `mailboxUrl` to a message, a link that opens the email in the web mailbox of its account when the provider has one. Gmail links by the account address and the message id. Outlook has no reliable link, because a personal account and a Microsoft 365 account open on different sites that the stored account cannot tell apart, and neither have Zoho Mail, IMAP and Mailpit, so `mailboxUrl` is `null` for them.

## Consequences

- The Emails page lists ignored emails as Ignored, with their subject and the reason, and the user can open each one in the mailbox where the provider allows it.
- An email that a provider delivers again after it was ignored keeps its record, because the idempotency key is kept, so it is not processed again even when a playbook that handles it was enabled in the meantime.
- Contact details in a subject stay in the database. The body of an ignored email is never stored after the gate, and the body of a processed email is redacted as before.
- The table grows with every email that arrives on a connected account, though by a subject and a few addresses for each ignored email.
