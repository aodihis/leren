# 0089. Login sessions are cached in Redis

- Status: Accepted
- Date: 2026-12-03
- Affects: apps/api, packages/session-store, docs/rules/backend.md, docs/rules/packages.md

## Context

[0013](0013-better-auth-email-code.md) keeps login sessions as cookies backed by the `sessions` table, so every authenticated request reads Postgres. [0053](0053-redis-and-per-user-mcp-rate-limit.md) asks for a decision for every new use of Redis.

## Decision

- Add `@leren/session-store`. Its `createRedisSessionStorage` implements Better Auth's `secondaryStorage` on Redis, and the API passes it to `createAuth`. Keys start with `sessions:`.
- Postgres stays the durable record: `storeSessionInDatabase` is on, so a sign-in writes the session to both stores. A request reads the session from Redis only, and falls back to the `sessions` row when Redis has no copy or cannot be reached.
- A failed Redis read is a miss and a failed write is dropped, so a Redis outage never blocks a sign-in or a request. While Redis is not connected, reads and writes fail at once instead of waiting for the connection. A failed delete throws.
- Verification codes stay in Postgres and are never cached. Better Auth's rate limits stay in memory.
- `auth.endUserSessions(userId)` ends every session of a user in Postgres and in Redis. Better Auth only logs a failed cache write, so it reads back the revocation time that Better Auth records for the user, and throws unless that time covers the call. A cached session never outlives its revocation. The admin actions ban, sign out and delete a user call it after their transaction, and answer `503` when it throws. The admin repeats the sign-out once Redis is back.

## Consequences

- An authenticated request no longer reads the session from Postgres while Redis is reachable.
- A cached session carries a copy of its user. A profile update writes through Better Auth's `internalAdapter.updateUser`, which refreshes that copy. The admin role or ban state of a user changes in a running session only through Better Auth or `auth.endUserSessions`. The `promote` command of the CLI does not reach Redis, so a promoted user signs in again to use the backoffice.
- A delete of a user whose sessions could not be cleared leaves cached sessions of a user who no longer exists until they expire. Their requests find no data.
- While Redis is unreachable, a sign-out fails and the user stays signed in, because a failed delete must not leave a valid cached session. Signing in and every request still work.
- Sessions are cached with their own expiry, so Redis never holds a session longer than Postgres does.
