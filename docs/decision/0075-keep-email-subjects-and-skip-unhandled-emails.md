# 0075. Keep the subject of every email, link to it in the mailbox, and skip unhandled emails

- Status: Accepted
- Date: 2026-11-29
- Affects: packages/inbox, apps/worker, packages/channels, apps/api, apps/platform, packages/mcp-server, packages/db, docs/overview/README.md

## Context

[0073](0073-keep-email-subjects.md) kept the record of every email that no playbook handles, with its subject and without its body, so that the user could see what was ignored. Users only need the emails that reach the assistant: an email that the playbook rules do not accept is not something the assistant handled, and keeping it only fills the table. Users still want to find a processed email by its subject and open it in their mailbox, which 0073 also decided.

## Decision

### Unhandled emails

- The gate deletes the record of an email that no playbook handles, and of one that the user's own account sent, as [0064](0064-skipped-emails-are-not-kept.md) decides. Only emails that reach the pipeline are kept, whatever its outcome.
- "Ignored" therefore means only the outcome of the pipeline: the assistant decided that the email needs no reply.
- The records that 0073 kept are deleted once, in the migration that adds the indexes of [0074](0074-email-retention-and-cleanup.md).

### Redaction

- The subject of a message is never redacted. It is kept as it was received, so the user can find the email.
- The body of a processed message is redacted when its processing ends, as [0059](0059-redact-stored-email-text-after-processing.md) decides: email addresses and phone numbers become `[redacted]`, in the same transaction as the move to `not_applicable`, `escalated`, `sent` or `failed`, and a `drafted` message keeps its text until the delivery of its reply ends.

### A link to the email

- The API adds `mailboxUrl` to a message, a link that opens the email in the web mailbox of its account when the provider has one. Gmail links by the account address and the message id. Outlook has no reliable link, because a personal account and a Microsoft 365 account open on different sites that the stored account cannot tell apart, and neither have Zoho Mail, IMAP and Mailpit, so `mailboxUrl` is `null` for them.

## Consequences

- The Processed emails page and the dashboard list only the emails that the assistant considered.
- The user can find a processed email by its subject, and open it in the mailbox where the provider allows it.
- Contact details in a subject stay in the database until the email is deleted (0074).
