# 0010. The assistant may set the reply mode of a playbook

- Status: Accepted
- Date: 2026-12-01
- Affects: playbooks, apps/api, docs/overview/README.md, docs/overview/guide.md, README.md
- Supersedes: [0002](0002-draft-mode-creates-a-mailbox-draft.md)

## Context

[0002](0002-draft-mode-creates-a-mailbox-draft.md) says that only the user chooses the reply mode, on the Rules tab, and that the assistant cannot change it. A user who builds playbooks in the assistant chat then has to open the form to finish each playbook that should send its replies. The assistant already asks the user to confirm every write, so the choice stays with the user.

## Decision

- Each playbook has a **reply mode** for each channel that it listens on: `draft` or `send`. The default is `draft`.
- In `draft` mode, the reply is created as a draft in the user's own mailbox, in the thread of the email that it answers. The user opens it in their mail client, edits it and sends it, or deletes it. The product does not send a draft and does not wait for the user's approval, and it has no approval screen.
- In `send` mode, a reply is sent as soon as it is produced and no check blocks it. The user does not see it first.
- The user chooses the mode on the Rules tab of the playbook, or asks the assistant to set it. The assistant sets `send` only when the user asks for replies to be sent without review, and it confirms the write like any other. A playbook that the assistant creates is in `draft` mode unless the user asks otherwise, and a change that does not name the mode keeps it.
- The agents never send and never create a draft. The reply deliverer in the worker does both, a draft in `draft` mode and a sent reply in `send` mode.
- The mode applies only to messages that a playbook handles. Messages that no playbook handles are never answered.
- A message that the pipeline cannot answer has no draft. The user sees it as escalated in the message log, with the reason.
- The product does not learn what the user does with a draft. A draft that the user sends, changes or deletes in the mail client is not seen by the product.

## Consequences

- The tools that create and change playbooks accept the reply mode. Their description tells the assistant to choose `send` only on the user's request.
- Whether the assistant switches a playbook to `send` rests on a prompt rule and the user's confirmation, not on a mechanism. A playbook it saves in `send` mode sends at once.
- The interface still labels `send` as sending without approval.
- Changing the mode of a playbook does not change replies that already exist.
