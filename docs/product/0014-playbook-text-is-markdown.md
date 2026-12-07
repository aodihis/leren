# 0014. The information and instruction of a playbook are Markdown

- Status: Superseded
- Date: 2026-12-05
- Affects: playbooks, assistant, replies, apps/platform, packages/mcp-definitions, packages/assistant-agent, packages/reply-agent, prompts
- Superseded by: [0015](0015-playbook-text-is-edited-with-a-toolbar.md)

## Context

The information of a playbook is often a list, such as opening hours per day, prices per plan or the steps of a process. As plain text, a long list is hard to write and to read in the playbook form. Pages that the assistant reads from Notion or Google Docs already have lists and headings, which plain text loses.

## Decision

- The information and the instruction of a playbook are Markdown. They are stored as the text the user wrote, and their length limits count the Markdown syntax.
- The playbook form edits each field as text and can show a preview of how it is formatted.
- The assistant may write lists and headings in the information it drafts, and keeps the lists of a source it reads.
- A reply is still a plain text email. The reply uses the facts of a playbook, never its Markdown syntax.

## Consequences

- A user can structure long information without a new field or a change to how playbooks are stored.
- Existing playbooks are valid Markdown, so they need no migration. Text that looks like Markdown by accident, such as a line that starts with `#`, shows formatted in the preview.
- The text that search embeds contains the Markdown syntax of the information.
