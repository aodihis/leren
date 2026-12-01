# 0076. A backoffice app for admins, with roles from Better Auth's admin plugin

- Status: Accepted
- Date: 2026-12-01
- Affects: apps/api, apps/backoffice, apps/worker, packages/db, tooling/build, docker, docs/rules/architecture.md, docs/rules/backend.md, docs/rules/frontend.md, README.md

## Context

Leren has no admin. Every route is scoped to the signed-in user, so nobody can see how many people use the product, whether the reply pipeline is keeping up, or stop a user who abuses it. Product decision [0012](../product/0012-admin-backoffice.md) decides what an admin may see and do. This decision covers how it is built.

## Decision

### Roles and bans

- Better Auth's `admin` plugin stores the role and the ban. Migration `0025_admin_role_and_audit_log` adds `role` (default `user`), `banned`, `ban_reason` and `ban_expires` to `users`, and `impersonated_by` to `sessions` because the plugin requires it.
- The plugin refuses a new session to a banned user. Its own HTTP routes under `/api/auth/admin/*` answer `404`, so impersonation, role changes and password routes are not reachable. Admin actions go only through the API's admin module.
- The admin role is granted only by the operator command line, `apps/api/src/cli.ts`. `admin create <email>` creates the user when it does not exist, and `admin grant <email>` promotes an existing user and fails for an unknown email. Both lift any ban. There is no route that changes a role.
- The command line is built next to the API as `dist/cli.js`, so the production image runs it with `node dist/cli.js` and only needs `DATABASE_URL`.

### Sign-in

- The backoffice signs in with the same emailed code as the platform and sends the header `x-leren-client: backoffice` with every auth request.
- With that header, an address that is not an admin, or is banned, gets the usual answer to a code request but no email, and its sign-in fails with an invalid-code error. No user is ever registered through the backoffice, and the answer does not reveal which addresses are admins.
- Without the header the platform flow is unchanged. Leaving the header out only registers an ordinary user, which the admin routes refuse.

### API

- The `admin` module serves `/api/admin/*` behind `requireAdmin`, which answers `401` without a session and `403` for a user who is not an active admin. These routes are the one exception to scoping every query by the signed-in user.
- Admin responses use their own schemas and select only the columns that product decision 0012 allows. Credentials, tokens, message and reply content, addresses, playbook text and chat history are never selected.
- Counts are computed when read, as [0048](0048-dashboard-and-playbook-report.md) decides, and cover only the data that retention keeps ([0074](0074-email-retention-and-cleanup.md)).
- Every admin action, and every admin that the command creates, is a row in `admin_audit_log`. The row keeps the target's email, so the record of a deleted user still names them.

### App and hosting

- `apps/backoffice` is a separate Vite and React app with the platform's stack. It is served on the same host as the platform under `/_backoffice/`, so it shares the origin, the session cookie and the trusted origins. The path is not a security control.
- The backoffice imports `AppType` and `Auth` from `@leren/api/client` with `import type`, the same exception that [0017](0017-hono-rpc-for-api-types.md) makes for the platform.

## Consequences

- An admin can read every user's email address and usage counts, but not their mail.
- Signing in to both apps in one browser shares one session, because they share an origin.
- A banned user keeps their data until an admin deletes them.
- The first admin of a deployment needs shell access to run the command.
