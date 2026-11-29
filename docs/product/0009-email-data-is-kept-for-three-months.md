# 0009. Email data is kept for three months

- Status: Accepted
- Date: 2026-11-29
- Affects: apps/worker, docs/overview/README.md, docs/overview/guide.md

## Context

Leren keeps a record of every email that a playbook handles, with the decision of the assistant, its reply and the delivery record. These hold the text of the user's mail and the addresses of the people who wrote it, so they should not stay longer than the user needs them to follow up.

## Decision

- An email and everything stored with it, which is its decision, its reply and its delivery record, are deleted three months after Leren received the email.
- This applies to every email, whatever its status: answered, escalated, ignored, failed or still waiting.
- An email that no playbook handles is not kept at all, as before.

## Consequences

- The Processed emails page and the dashboard show at most the last three months.
- A reply that is still a draft in the mailbox stays there, because only Leren's record of it is deleted.
- Traces in Lens are kept for as long as Lens keeps them, which this decision does not change.
