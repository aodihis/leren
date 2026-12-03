import type { Db } from "@leren/db";
import { Hono } from "hono";
import type { Context } from "hono";

import { validate } from "../../validation";
import { requireAdmin } from "../auth/middleware";
import type { AdminVariables } from "../auth/middleware";
import type { Auth } from "../auth/service";
import {
  banBodySchema,
  deleteBodySchema,
  listUsersQuerySchema,
  pageQuerySchema,
  userParamsSchema,
} from "./schema";
import { banUser, deleteUser, getUser, listUsers, signOutUser, unbanUser } from "./service";
import type { AdminActionInput, AdminRefusal } from "./service";
import { getOverview, getPipelines, listAuditLog } from "./stats";

type AdminContext = Context<{ Variables: AdminVariables }>;

const NOT_FOUND = { error: "Not found" } as const;

/** The admin and the user that the route's validated `:id` names. */
function actionInput(c: AdminContext): AdminActionInput {
  return { adminUserId: c.get("adminUserId"), userId: c.req.param("id") ?? "" };
}

function refuse(c: Context, refusal: AdminRefusal) {
  return refusal.status === "self"
    ? c.json({ error: "You cannot act on your own account" } as const, 409)
    : c.json(NOT_FOUND, 404);
}

const SESSIONS_NOT_ENDED = {
  error:
    "The action was applied, but the sessions of the user could not be ended. Sign them out again.",
} as const;

function answerEnded(c: AdminContext, ended: boolean) {
  return ended ? c.body(null, 204) : c.json(SESSIONS_NOT_ENDED, 503);
}

/**
 * Mounts the backoffice routes under `/api/admin` (decision 0076). They are the one exception to
 * scoping queries by the signed-in user, so every route sits behind `requireAdmin`, and every
 * response leaves out what product decision 0013 keeps from admins.
 */
export function createAdminRouter(
  auth: Auth,
  db: Db,
  requestKnowledgeIndex: (playbookId: string) => Promise<void>,
) {
  /** Ends the sessions of the user that the route names, and reports whether the cache was cleared. */
  const sessionsEnded = (c: AdminContext) =>
    auth.endUserSessions(c.req.param("id") ?? "").then(
      () => true,
      () => false,
    );

  return new Hono<{ Variables: AdminVariables }>()
    .use("/api/admin/*", requireAdmin(auth))
    .get("/api/admin/overview", async (c) => {
      return c.json(await getOverview(db), 200);
    })
    .get("/api/admin/pipelines", async (c) => {
      return c.json(await getPipelines(db), 200);
    })
    .get("/api/admin/audit-log", validate("query", pageQuerySchema), async (c) => {
      return c.json(await listAuditLog(db, c.req.valid("query")), 200);
    })
    .get("/api/admin/users", validate("query", listUsersQuerySchema), async (c) => {
      return c.json(await listUsers(db, c.req.valid("query")), 200);
    })
    .get("/api/admin/users/:id", validate("param", userParamsSchema), async (c) => {
      const user = await getUser(db, c.req.valid("param").id);

      return user ? c.json(user, 200) : c.json(NOT_FOUND, 404);
    })
    .post(
      "/api/admin/users/:id/ban",
      validate("param", userParamsSchema),
      validate("json", banBodySchema),
      async (c) => {
        const result = await banUser(db, { ...actionInput(c), reason: c.req.valid("json").reason });

        if (result.status !== "done") {
          return refuse(c, result);
        }

        return answerEnded(c, await sessionsEnded(c));
      },
    )
    .post("/api/admin/users/:id/unban", validate("param", userParamsSchema), async (c) => {
      const result = await unbanUser(db, actionInput(c));

      return result.status === "done" ? c.body(null, 204) : refuse(c, result);
    })
    .post("/api/admin/users/:id/sign-out", validate("param", userParamsSchema), async (c) => {
      const result = await signOutUser(db, actionInput(c));

      if (result.status !== "done") {
        return refuse(c, result);
      }

      return answerEnded(c, await sessionsEnded(c));
    })
    .delete(
      "/api/admin/users/:id",
      validate("param", userParamsSchema),
      validate("json", deleteBodySchema),
      async (c) => {
        const result = await deleteUser(db, {
          ...actionInput(c),
          confirmEmail: c.req.valid("json").confirmEmail,
        });

        if (result.status === "mismatch") {
          return c.json(
            { fieldErrors: { confirmEmail: ["The email address does not match"] } },
            400,
          );
        }

        if (result.status !== "deleted") {
          return refuse(c, result);
        }

        const ended = await sessionsEnded(c);

        await Promise.all(result.playbookIds.map((id) => requestKnowledgeIndex(id)));

        return answerEnded(c, ended);
      },
    );
}
