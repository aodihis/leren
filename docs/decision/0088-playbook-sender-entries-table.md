# 0088. The sender allowlist of a playbook is also stored one entry per row

- Status: Accepted
- Date: 2026-12-03
- Affects: packages/db, apps/api, apps/platform, docs/overview/README.md

## Context

The playbook list can be filtered by sender, so a user can find the playbooks that would answer an address or a domain: those whose allowlist names it, and those that answer any sender. The allowlist is an array inside the `settings` JSON of `reply_conditions` ([0033](0033-reply-conditions-table.md)), which a B-tree index cannot search, and `settings` is defined per channel, so an index on it would serve one channel only.

## Decision

- The table `playbook_sender_entries` holds one row for each entry of the sender allowlist of a playbook: `playbook_id` and `entry`, with the two as the primary key and an index on `entry`. It deletes with the playbook.
- The allowlist in `settings` stays the source of truth that the gate reads. The playbook service replaces the rows of a playbook in the transaction that creates or replaces the playbook, so the rows always equal the allowlist that applies. A playbook that answers any sender has no rows, even when an allowlist is stored. Turning a playbook on or off does not change them.
- The list filter matches a playbook that answers any sender, and a playbook whose allowlist names any of the given senders. An address also matches a playbook that has the `@domain` of that address, as `isSenderAllowed` reads an allowlist, and a `@domain` also matches the addresses of that domain.
- `GET /api/playbooks/senders?q=` suggests the entries of the user's playbooks, most used first, from the same table.
- The migration fills the table from the existing allowlists.

## Consequences

- A change of the allowlist writes two places, and only the service writes them.
- A new channel with its own allowlist needs its own entries or a channel column in this table.
