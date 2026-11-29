# 0073. Keep the subject of every email, and link to it in the mailbox

- Status: Accepted
- Date: 2026-11-29
- Affects: packages/inbox, apps/worker, packages/channels, apps/api, apps/platform, packages/mcp-server, docs/overview/README.md

## Context

[0059](0059-redact-stored-email-text-after-processing.md) replaces the email addresses and phone numbers in the subject and the body of a message when its processing ends, so a subject such as "Invoice for ana@example.com" can no longer be searched for or recognised. Users want to find a processed email by its subject and open it in their mailbox. This decision replaces 0059.

## Decision

### Redaction

- The subject of a message is never redacted. It is kept as it was received, so the user can find the email.
- The body of a processed message is redacted when its processing ends, as 0059 decides: email addresses and phone numbers become `[redacted]`, in the same transaction as the move to `not_applicable`, `escalated`, `sent` or `failed`, and a `drafted` message keeps its text until the delivery of its reply ends. Everything else that 0059 decides about the body applies unchanged.

### A link to the email

- The API adds `mailboxUrl` to a message, a link that opens the email in the web mailbox of its account when the provider has one. Gmail links by the account address and the message id. Outlook has no reliable link, because a personal account and a Microsoft 365 account open on different sites that the stored account cannot tell apart, and neither have Zoho Mail, IMAP and Mailpit, so `mailboxUrl` is `null` for them.

## Consequences

- The user can find a processed email by its subject, and open it in the mailbox where the provider allows it.
- Contact details in a subject stay in the database until the email is deleted ([0074](0074-email-retention-and-cleanup.md)).
- The record of an email that no playbook handles is still deleted by the gate, as [0064](0064-skipped-emails-are-not-kept.md) decides, so the subjects that are kept are those of the emails that reach the pipeline.
