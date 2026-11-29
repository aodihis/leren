# 0074. Email data is deleted after the retention period, and a stuck queued email is removed

- Status: Accepted
- Date: 2026-11-29
- Affects: apps/worker, packages/inbox, packages/db, apps/api, apps/platform, .env.example, docs/overview/README.md

## Context

Product decision [0009](../product/0009-email-data-is-kept-for-three-months.md) keeps email data for three months, and nothing deletes a message record today. Separately, a message can stay `queued` for good: when the gate job gives up after it moved the message to `queued` and before its publish to `email.process`, nothing sends the message on, and when `email.received` is delivered again after the playbook stopped handling the message, the gate deletes only `received` records.

## Decision

### The cleaner

- A worker job consumes `email.cleanup` in the `processor` role ([0045](0045-worker-roles.md)). The processor publishes it when it starts and every `EMAIL_CLEANUP_INTERVAL_MINUTES`, 60 by default and at most 35,791, the longest interval a Node.js timer allows.
- A run deletes every message that Leren recorded more than `EMAIL_RETENTION_DAYS` ago, 90 by default, whatever its status. It reads `created_at`, the time of recording, and not `received_at`, which comes from the email and can be in the past. The decision of a message goes with it by `ON DELETE CASCADE`.
- It deletes one batch of 1,000 records per statement until a batch comes back short. The rows of a batch are selected `FOR UPDATE SKIP LOCKED`, so runs that overlap, such as those of two processors, share the rows instead of waiting on each other. An index on `created_at` keeps each batch from scanning the table.

### A message that stays queued

- The same run sends every message that has been `queued` for more than an hour to the gate again, on `email.received`, and records the time in `messages.requeued_at`. A message is sent again at most once, so a message that waits in a long `email.process` queue is not published again on every run. An index on `status` and `status_changed_at` serves this lookup.
- A processor without the reply pipeline does not send queued messages again, because nothing consumes `email.process` and the messages wait there on purpose.
- The gate publishes a message that a playbook still handles to `email.process`, which handles a message it sees twice once. It deletes a message that no playbook handles any more, while it is `received` or `queued`. It moves a `queued` message whose account is no longer active to `failed` with the reason `account_unavailable`, so the message is neither dropped silently nor sent to the gate again every hour.

## Consequences

- The `messages` and `reply_decisions` tables hold at most the retention period of mail.
- A message that is still being processed when it reaches the cutoff is deleted too. No message stays in progress for that long in practice.
- A message whose publish to `email.process` was lost is published again. A message that waits in a long `email.process` queue for more than an hour is published a second time, and the pipeline processes it once.
- A message whose second publish is lost too stays `queued` until the retention period deletes it.
