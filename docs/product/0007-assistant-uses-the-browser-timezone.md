# 0007. The assistant uses the browser's timezone for a new playbook

- Status: Accepted
- Date: 2026-11-29
- Affects: apps/platform, apps/api/src/modules/assistant, packages/assistant-agent, packages/assistant-agent/skills

## Context

Every playbook needs a timezone. The web form fills it in with the timezone of the browser, but the assistant asked the user for it, which added a question to almost every new playbook. Most users want the timezone they are in.

## Decision

- The chat sends the browser's timezone with every message. The API keeps it only when it is a known IANA timezone name.
- When the timezone is known, the assistant uses it for a new playbook and does not ask for it. It shows the timezone in the confirmation, so the user can change it before anything is saved.
- When the timezone is not known, the assistant asks for it as before.
- The MCP tools still require a timezone, because a coding agent that calls them has no browser.

## Consequences

- Adding a playbook in the chat needs one question less, and the assistant behaves like the web form.
- A user who wants another timezone must say so, before or at the confirmation.
