# 0015. The playbook form edits Markdown with a toolbar

- Status: Accepted
- Date: 2026-12-07
- Supersedes: [0014](0014-playbook-text-is-markdown.md)
- Affects: playbooks, apps/platform, packages/ui

## Context

The information and the instruction of a playbook are Markdown, but many users who write them are not technical and do not know Markdown syntax. A textarea with a preview asks them to learn it.

## Decision

- The information and the instruction of a playbook are Markdown. They are stored as the text the editor produces, and their length limits count the Markdown syntax.
- The playbook form edits each field in a rich text editor with a toolbar for bold text, bulleted lists and numbered lists. It has no preview, because the editor shows the formatting.
- The assistant may write lists and headings in the information it drafts, and keeps the lists of a source it reads.
- A reply is still a plain text email. The reply uses the facts of a playbook, never its Markdown syntax.

## Consequences

- A user can structure long information without knowing Markdown.
- Existing playbooks need no migration. Formatting that the toolbar cannot produce, such as a heading or a link, is kept when the editor loads and saves the text, but the toolbar does not offer it.
- The text that search embeds contains the Markdown syntax of the information.
