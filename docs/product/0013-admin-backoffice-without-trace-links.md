# 0013. Admins see usage and pipeline health, never the content of mail, and failures without traces

- Status: Accepted
- Date: 2026-12-01
- Supersedes: [0012](0012-admin-backoffice.md)
- Affects: backoffice, users, apps/backoffice, apps/api, apps/worker

## Context

The people who run Leren need to see who uses it, whether emails are being processed, and how playbooks are used, and they need to stop a user who abuses it. Users hand Leren their mailboxes, and the people who write to them never agreed to an operator reading their mail, so the admin's view must stop at numbers and states.

Product decision [0012](0012-admin-backoffice.md) linked each pipeline failure to its trace. The traces in Lens are not keyed by the email, so a failure cannot be linked to its trace, and the backoffice shows failures without one. The backoffice also shows the outcomes of the emails that used each playbook, which 0012 did not list.

## Decision

### What an admin sees

- Overview: users in total, new in the last 7 and 30 days, and banned; mailboxes by provider and state; emails waiting and in progress now, and those stuck in progress; emails by status and by outcome; failed deliveries; playbooks in total, enabled and active.
- Users: email address, name, when they joined and last signed in, whether they are banned, and their numbers of mailboxes, playbooks, processed emails and failures.
- One user: the above, their mailboxes by provider and state, and for each playbook its topic, whether it is on, its period, how often it was used, the outcomes of the emails that used it, and when it was last used.
- Pipelines: the emails waiting or in progress across all users, each named by its id and marked when it has been stuck for over an hour, and failures grouped by reason. A failure is not linked to its trace until traces are keyed by the email.
- Audit log: every action an admin took.

Numbers cover the three months of data that Leren keeps (product decision [0009](0009-email-data-is-kept-for-three-months.md)).

### What an admin never sees

- Mailbox and connector credentials, sign-in codes, session and access tokens.
- The subject, body or addresses of any email, and any reply that Leren wrote.
- The information and instruction of a playbook, email templates, and the user's default reply instruction.
- Assistant chat history, and the IP address and browser of a session.

### What an admin can do

- Ban a user, with a reason. A banned user is signed out, cannot sign in, loses their access tokens, and Leren stops reading their mailboxes. Unbanning reverses it.
- Sign a user out of every session.
- Delete a user and all their data, after typing their email address to confirm.
- An admin cannot act on their own account, cannot act as another user, and cannot change a user's playbooks, mailboxes or mail.

### Who is an admin

- An admin is created from the command line. Signing in to the backoffice never creates an account.

## Consequences

- An admin cannot investigate a single email's content. The user, or a trace in Lens with its own access control, is the way to do that.
- Every admin action is recorded and can be reviewed.
