# 0011. A message to the user in To is always considered

- Status: Accepted
- Date: 2026-12-01
- Affects: playbooks, apps/api, apps/worker, apps/platform, packages/auto-reply, packages/db, docs/overview/README.md

## Context

A playbook chooses which recipient roles it answers: To, Cc and Bcc. A message addressed to the user in To is the main case that a playbook exists for, and a playbook that turns To off answers almost nothing. The setting adds a choice that no user needs and a way to make a playbook silently useless.

## Decision

- A playbook always considers a message that names the user in To. The To role is not a setting, and neither the form nor the assistant offers it.
- Cc and Bcc stay optional, and `requireSoleRecipient` and the mention override keep their meaning.

## Consequences

- The gate always considers a message to the user in To. A playbook that had turned To off now considers those messages.
- The engineering change is decision [0075](../decision/0075-assistant-sets-the-reply-mode-and-to-is-always-answered.md).
