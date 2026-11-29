# 0008. Email templates wrap replies

- Status: Accepted
- Date: 2026-11-29
- Affects: apps/platform, apps/api, apps/worker, docs/overview/README.md, docs/overview/guide.md

## Context

A reply is written in full by the assistant. Users want every reply on a topic to look the same around the answer, with their own logo, header or footer, without asking the model to copy it each time.

## Decision

- A user creates email templates on the profile page. An email template has a name and a formatted body, and the body must contain the reply placeholder `{reply}` exactly once. The assistant's reply goes where the placeholder is.
- An email template can show images, such as a logo, from an external `https` address. Leren does not host images, so the user links to one that is already online.
- A playbook can choose one email template. A playbook with none replies as before.
- When a reply uses several playbooks, it is wrapped only when all of them choose the same email template. Otherwise it is sent without one.
- Deleting an email template removes it from the playbooks that chose it, and they reply without one. When an enabled playbook that is in its period or before it uses the email template, the platform lists those playbooks and asks the user to confirm.
- An edited email template applies to the replies written after the change.

## Consequences

- The reply already has its greeting and sign-off, so a new email template holds only the placeholder. A greeting or a sign-off added to the email template appears twice. The user keeps them in the instruction.
- Replies with an email template are sent as formatted email.
