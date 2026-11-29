# 0072. Email templates

- Status: Accepted
- Date: 2026-11-29
- Affects: packages/db, packages/inbox, packages/channels, packages/ui, packages/mcp-server, packages/assistant-agent, apps/api, apps/worker, apps/platform, docs/overview/README.md, docs/overview/guide.md, docs/plans/0001-auto-reply-roadmap.md, docs/rules/packages.md

## Context

The reply pipeline writes the whole reply as plain text ([0042](0042-reply-agent-pipeline.md)), which says that a template can wrap the draft body later. Users want a fixed frame around a reply, such as a logo, a header or a legal footer, that the model does not rewrite. Product decision [0008](../product/0008-email-templates-wrap-replies.md) describes the behaviour.

## Decision

### Storage

- The table `email_templates` holds the email templates of a user: `id`, `user_id`, `name`, `body`, `created_at` and `updated_at`. `body` is HTML.
- `playbooks.email_template_id` names the email template of a playbook. It is null when the playbook has none, and it becomes null when the email template is deleted (`ON DELETE SET NULL`).
- A playbook may only name an email template of its own user. The API checks this in the same transaction that saves the playbook.

### The reply placeholder

- The body of an email template must contain the placeholder `{reply}` exactly once, in its text. The API removes the placeholder from attributes and rejects any other body with a field error on `body`.
- The API sanitizes the body before it stores it, with an allowlist of paragraphs, line breaks, headings, bold, italic, underline, strike, lists, block quotes, dividers, links and images. A link must be an absolute `http`, `https` or `mailto` address, and any other link address is removed. Tables, scripts and every style except the text alignment of paragraphs and headings are removed. An image keeps its `width` and `height`.
- An image must load from an absolute `https` address. An image that is embedded as a `data:` URL, attached by `cid:`, or given by a relative, protocol-relative or `http` address is removed. Nothing is uploaded or stored, so the image is only as available as the server that hosts it.

### Rendering

- The worker chooses the email template when the pipeline ends, from the playbooks that the decision used, in the same step that chooses the delivery mode ([0046](0046-reply-delivery.md)). A reply is wrapped only when every one of those playbooks names the same email template. Otherwise it is not wrapped.
- The reply is escaped as HTML, its paragraphs become `<p>` elements and its single line breaks become `<br>`, and it replaces the placeholder. The plain text version is the body of the email template converted to text, with the reply in place of the placeholder. Headings keep their case and images are left out of the plain text.
- The decision stores the plain text in `body` and the HTML in `body_html`, and keeps no reference to the email template. Editing or deleting the email template after the pipeline ended does not change the reply.
- The deliverer sends `body_html`, when it is set, together with `body` as a `multipart/alternative` message. A reply without an email template stays plain text.

### The editor

- The platform edits an email template with Tiptap, which is headless, so its toolbar uses the components of `@leren/ui`. The placeholder is an atomic block that the user inserts with a button and that is stored as `<p>{reply}</p>`, so the paragraphs of a reply sit between the blocks of the email template.
- The editor component is `RichTextEditor` in `@leren/ui`. It aligns paragraphs and headings, and it inserts links and images by their address, at an optional width and height for an image. The platform checks each address with the same rule as the API, so an address that the API would remove is refused in the editor. An image is resized by dragging its edges or corners, and Shift keeps its proportions. The editor does not accept a pasted or dropped image file.
- The placeholder, the link rule and the image rule live in `@leren/inbox/email-template-rules`, which has no dependencies, so the platform and the API share them.

## Consequences

- A reply with an email template is HTML email. Each provider sends HTML: Gmail through the MIME message, Outlook and Zoho Mail through their HTML body formats, and IMAP and SMTP through Nodemailer.
- Many email clients block remote images until the reader allows them, so an email template must still read well without its images.
- The judge and the style step see the reply without the email template, and the reply has its own greeting and sign-off. A new email template therefore starts with only the placeholder, and a greeting or a sign-off added to it appears twice.
- Deleting an email template changes the replies of every playbook that used it. The platform warns before it deletes one that an enabled playbook in or before its period uses.
- The MCP tools show the email template of a playbook by id and name, `list_email_templates` lists the user's templates, and `create_playbook` and `update_playbook` take an `emailTemplateId`. An update that leaves it out keeps the email template. The assistant and the MCP tools cannot write or edit a template.
