import type { Db } from "@leren/db";
import { OpenAPIHono, createRoute } from "@hono/zod-openapi";

import { errorSchema, fieldErrorsSchema, json, validationHook } from "../../validation";
import { requireUser } from "../auth/middleware";
import type { AuthVariables } from "../auth/middleware";
import type { Auth } from "../auth/service";
import {
  playbookEnabledSchema,
  playbookListQuerySchema,
  playbookListResponseSchema,
  playbookParamsSchema,
  playbookResponseSchema,
  playbookSchema,
  playbookSenderSuggestionsQuerySchema,
  playbookSenderSuggestionsResponseSchema,
} from "./schema";
import {
  PlaybookReferenceError,
  createPlaybook,
  deletePlaybook,
  getPlaybook,
  listPlaybooks,
  setPlaybookEnabled,
  suggestSenders,
  updatePlaybook,
} from "./service";

/** A rejected reference of a playbook, as the field it belongs to and a message for the user. */
type Rejection = Pick<PlaybookReferenceError, "field" | "message">;

/**
 * The body of a 400 answer for a rejected reference. It has the type of the field errors that
 * request validation returns, so that a client sees one shape for every 400 of a playbook route.
 */
function rejectionFieldErrors({ field, message }: Rejection): {
  fieldErrors: Record<string, string[] | undefined>;
} {
  return { fieldErrors: { [field]: [message] } };
}

type Attempt<Value> = { ok: true; value: Value } | { ok: false; rejection: Rejection };

/**
 * Runs a write and reports a rejected reference as a value and not as an error, so that the route
 * can answer with a field error. Any other failure is thrown again.
 */
async function attempt<Value>(write: Promise<Value>): Promise<Attempt<Value>> {
  try {
    return { ok: true, value: await write };
  } catch (error) {
    if (error instanceof PlaybookReferenceError) {
      return { ok: false, rejection: { field: error.field, message: error.message } };
    }

    throw error;
  }
}

const tags = ["Playbooks"];
const security = [{ cookieAuth: [] }];

const unauthorized = json(errorSchema, "There is no valid session.");
const notFound = json(errorSchema, "The playbook does not exist or belongs to another user.");
const invalid = json(fieldErrorsSchema, "The request is invalid. Each field lists its messages.");

const listRoute = createRoute({
  method: "get",
  path: "/api/playbooks",
  tags,
  security,
  summary: "List playbooks",
  request: { query: playbookListQuerySchema },
  responses: {
    200: json(playbookListResponseSchema, "The playbooks of the signed-in user."),
    400: invalid,
    401: unauthorized,
  },
});

const sendersRoute = createRoute({
  method: "get",
  path: "/api/playbooks/senders",
  tags,
  security,
  summary: "Suggest sender entries",
  description:
    "Suggests the addresses and domains in the sender allowlists of the user's playbooks that contain the search, most used first.",
  request: { query: playbookSenderSuggestionsQuerySchema },
  responses: {
    200: json(playbookSenderSuggestionsResponseSchema, "The matching addresses and domains."),
    400: invalid,
    401: unauthorized,
  },
});

const createPlaybookRoute = createRoute({
  method: "post",
  path: "/api/playbooks",
  tags,
  security,
  summary: "Create a playbook",
  request: {
    body: { required: true, content: { "application/json": { schema: playbookSchema } } },
  },
  responses: {
    201: json(playbookResponseSchema, "The created playbook."),
    400: invalid,
    401: unauthorized,
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/api/playbooks/{id}",
  tags,
  security,
  summary: "Get a playbook",
  request: { params: playbookParamsSchema },
  responses: {
    200: json(playbookResponseSchema, "The playbook."),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});

const replaceRoute = createRoute({
  method: "put",
  path: "/api/playbooks/{id}",
  tags,
  security,
  summary: "Replace a playbook",
  request: {
    params: playbookParamsSchema,
    body: { required: true, content: { "application/json": { schema: playbookSchema } } },
  },
  responses: {
    200: json(playbookResponseSchema, "The saved playbook."),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});

const toggleRoute = createRoute({
  method: "patch",
  path: "/api/playbooks/{id}",
  tags,
  security,
  summary: "Turn a playbook on or off",
  request: {
    params: playbookParamsSchema,
    body: { required: true, content: { "application/json": { schema: playbookEnabledSchema } } },
  },
  responses: {
    200: json(playbookResponseSchema, "The saved playbook."),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/api/playbooks/{id}",
  tags,
  security,
  summary: "Delete a playbook",
  request: { params: playbookParamsSchema },
  responses: {
    204: { description: "The playbook was deleted." },
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});

/**
 * Mounts the playbook routes under `/api/playbooks`. Every route requires a session and is scoped
 * to its user. After every written change, `requestIndex` asks for the playbook's vector index to
 * be updated.
 */
export function createPlaybooksRouter(
  auth: Auth,
  db: Db,
  requestIndex: (playbookId: string) => Promise<void>,
) {
  const router = new OpenAPIHono<{ Variables: AuthVariables }>({ defaultHook: validationHook });

  router.use("/api/playbooks/*", requireUser(auth));
  router.use("/api/playbooks", requireUser(auth));

  return router
    .openapi(listRoute, async (c) => {
      const playbooks = await listPlaybooks(db, c.get("userId"), c.req.valid("query"));

      return c.json({ playbooks }, 200);
    })
    .openapi(sendersRoute, async (c) => {
      return c.json(await suggestSenders(db, c.get("userId"), c.req.valid("query").q), 200);
    })
    .openapi(createPlaybookRoute, async (c) => {
      const created = await attempt(createPlaybook(db, c.get("userId"), c.req.valid("json")));

      if (!created.ok) {
        return c.json(rejectionFieldErrors(created.rejection), 400);
      }

      await requestIndex(created.value.id);

      return c.json({ playbook: created.value }, 201);
    })
    .openapi(getRoute, async (c) => {
      const playbook = await getPlaybook(db, c.get("userId"), c.req.valid("param").id);

      return playbook ? c.json({ playbook }, 200) : c.json({ error: "Not found" }, 404);
    })
    .openapi(replaceRoute, async (c) => {
      const updated = await attempt(
        updatePlaybook(db, c.get("userId"), c.req.valid("param").id, c.req.valid("json")),
      );

      if (!updated.ok) {
        return c.json(rejectionFieldErrors(updated.rejection), 400);
      }

      if (updated.value.status !== "saved") {
        return c.json({ error: "Not found" }, 404);
      }

      await requestIndex(updated.value.playbook.id);

      return c.json({ playbook: updated.value.playbook }, 200);
    })
    .openapi(toggleRoute, async (c) => {
      const toggled = await attempt(
        setPlaybookEnabled(
          db,
          c.get("userId"),
          c.req.valid("param").id,
          c.req.valid("json").enabled,
        ),
      );

      if (!toggled.ok) {
        return c.json(rejectionFieldErrors(toggled.rejection), 400);
      }

      if (toggled.value.status !== "saved") {
        return c.json({ error: "Not found" }, 404);
      }

      await requestIndex(toggled.value.playbook.id);

      return c.json({ playbook: toggled.value.playbook }, 200);
    })
    .openapi(deleteRoute, async (c) => {
      const { id } = c.req.valid("param");
      const deleted = await deletePlaybook(db, c.get("userId"), id);

      if (!deleted) {
        return c.json({ error: "Not found" }, 404);
      }

      await requestIndex(id);

      return c.body(null, 204);
    });
}
