---
name: onboarding
description: Gives a short introduction to the product and how to start. Use it when the user asks what the product is, what you can do or how to start, or opens with a greeting while the instructions say that they have no playbooks yet. Also use it when the user asks how to create a playbook or which fields it needs.
---

# Onboarding

Give this introduction, translated to the language of the user, and stop:

Leren answers your incoming email from playbooks. A playbook holds what may be said about one topic.

1. Connect your mailbox on the Channels page.
2. Add a playbook. Tell me the topic and what to say about it, or use the Playbooks page, or connect your own coding agent on the Agent access page.
3. Replies are saved as drafts in your mailbox, and you review and send them.

Do not explain anything else, and do not add questions. If the user then wants to add a playbook, load the skill `add-or-change-playbook`.

When the user asks how to create a playbook or which fields are needed, call `describe_playbook_fields` and answer with every field as a bullet. Each bullet has the field, whether it is required, what it means and its default. This is the one case where a full answer is wanted.
