# 0075. The assistant's tools set the reply mode, and the To role is not a setting

- Status: Accepted
- Date: 2026-12-01
- Affects: apps/api, apps/worker, packages/auto-reply, packages/db, packages/mcp-server, tooling/demo, docs/overview/README.md
- Supersedes: [0039](0039-email-record-reply-mode-and-gate.md), and the reply-mode rule that [0064](0064-skipped-emails-are-not-kept.md) keeps from it

## Context

[0039](0039-email-record-reply-mode-and-gate.md) says that the assistant's tools cannot set the reply mode, and [0064](0064-skipped-emails-are-not-kept.md) keeps that rule. Product decision [0010](../product/0010-assistant-may-set-the-reply-mode.md) now lets the user ask the assistant to set it. Product decision [0011](../product/0011-messages-to-the-user-in-to-are-always-answered.md) removes the To role from the settings, which [0033](0033-reply-conditions-table.md) lists as `replyWhenTo`.

## Decision

- The email conditions of the playbook tools accept `replyMode`. A field that the caller leaves out keeps its current value, so a change that does not name the mode never resets it. The tool description says to choose `send` only when the user asks for replies without review.
- The confirmation of a write that sets `send` stays a prompt rule, as for every other write (0036). No code enforces it.
- `replyWhenTo` is not part of the email settings. `evaluateEmailConditions` always allows the To role, and `requireSoleRecipient` still applies to it.
- The migration removes `replyWhenTo` from every stored email setting.
- Everything else that 0039 and 0064 decide applies unchanged.

## Consequences

- A prompt injection in text that the assistant reads, or a misread user turn, can save a playbook in `send` mode if the user confirms the write. Its replies are then sent without review.
- A request that still sends `replyWhenTo` is accepted, and the API ignores the field.
- The email settings that 0033 lists no longer include `replyWhenTo`.
- The deploy runs the migration before it replaces the containers. A worker of the previous release rejects the settings without `replyWhenTo`, so an email that reaches it in that window is skipped and deleted. This loss is accepted while the product is in development.
