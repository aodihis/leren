import { isBanInForce } from "@leren/db";
import { createMiddleware } from "hono/factory";

import { ADMIN_ROLE } from "./service";
import type { Auth } from "./service";

export type AuthVariables = { userId: string };

export type AdminVariables = { adminUserId: string };

/**
 * Rejects requests without a valid session with `401` and otherwise stores the session's user ID
 * as `userId` on the Hono context. Handlers must scope every query by that ID and never by an ID
 * taken from the request.
 */
export function requireUser(auth: Auth) {
  return createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });

    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    c.set("userId", session.user.id);

    await next();
  });
}

/**
 * Rejects requests without a valid session with `401`, and sessions of users who are not admins,
 * or are banned, with `403`. Otherwise stores the admin's ID as `adminUserId`. Routes behind it
 * may read every user's data, so their responses must leave out the fields that decision 0076
 * excludes.
 */
export function requireAdmin(auth: Auth) {
  return createMiddleware<{ Variables: AdminVariables }>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });

    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    if (session.user.role !== ADMIN_ROLE || isBanInForce(session.user)) {
      return c.json({ error: "Forbidden" }, 403);
    }

    c.set("adminUserId", session.user.id);

    await next();
  });
}
