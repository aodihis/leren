import type { Db } from "@leren/db";
import { OpenAPIHono, createRoute } from "@hono/zod-openapi";

import { errorSchema, fieldErrorsSchema, json, validationHook } from "../../validation";
import { requireUser } from "../auth/middleware";
import type { AuthVariables } from "../auth/middleware";
import type { Auth } from "../auth/service";
import {
  emailTemplateListResponseSchema,
  emailTemplateParamsSchema,
  emailTemplateResponseSchema,
  emailTemplateSchema,
} from "./schema";
import {
  createEmailTemplate,
  deleteEmailTemplate,
  listEmailTemplates,
  updateEmailTemplate,
} from "./service";

const tags = ["Email templates"];
const security = [{ cookieAuth: [] }];

const unauthorized = json(errorSchema, "There is no valid session.");
const notFound = json(errorSchema, "The email template does not exist or belongs to another user.");
const invalid = json(fieldErrorsSchema, "The request is invalid. Each field lists its messages.");
const body = { required: true, content: { "application/json": { schema: emailTemplateSchema } } };

const listRoute = createRoute({
  method: "get",
  path: "/api/email-templates",
  tags,
  security,
  summary: "List email templates",
  responses: {
    200: json(emailTemplateListResponseSchema, "The email templates of the signed-in user."),
    401: unauthorized,
  },
});

const createTemplateRoute = createRoute({
  method: "post",
  path: "/api/email-templates",
  tags,
  security,
  summary: "Create an email template",
  request: { body },
  responses: {
    201: json(emailTemplateResponseSchema, "The created email template."),
    400: invalid,
    401: unauthorized,
  },
});

const replaceRoute = createRoute({
  method: "put",
  path: "/api/email-templates/{id}",
  tags,
  security,
  summary: "Replace an email template",
  request: { params: emailTemplateParamsSchema, body },
  responses: {
    200: json(emailTemplateResponseSchema, "The saved email template."),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/api/email-templates/{id}",
  tags,
  security,
  summary: "Delete an email template",
  request: { params: emailTemplateParamsSchema },
  responses: {
    204: { description: "The email template was deleted, and its playbooks have none." },
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});

/**
 * Mounts the email template routes under `/api/email-templates`. Every route requires a session and
 * is scoped to its user.
 */
export function createEmailTemplatesRouter(auth: Auth, db: Db) {
  const router = new OpenAPIHono<{ Variables: AuthVariables }>({ defaultHook: validationHook });

  router.use("/api/email-templates/*", requireUser(auth));
  router.use("/api/email-templates", requireUser(auth));

  return router
    .openapi(listRoute, async (c) => {
      const emailTemplates = await listEmailTemplates(db, c.get("userId"));

      return c.json({ emailTemplates }, 200);
    })
    .openapi(createTemplateRoute, async (c) => {
      const emailTemplate = await createEmailTemplate(db, c.get("userId"), c.req.valid("json"));

      return c.json({ emailTemplate }, 201);
    })
    .openapi(replaceRoute, async (c) => {
      const emailTemplate = await updateEmailTemplate(
        db,
        c.get("userId"),
        c.req.valid("param").id,
        c.req.valid("json"),
      );

      return emailTemplate ? c.json({ emailTemplate }, 200) : c.json({ error: "Not found" }, 404);
    })
    .openapi(deleteRoute, async (c) => {
      const deleted = await deleteEmailTemplate(db, c.get("userId"), c.req.valid("param").id);

      return deleted ? c.body(null, 204) : c.json({ error: "Not found" }, 404);
    });
}
