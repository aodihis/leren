import type { InferResponseType } from "hono/client";

import type { api } from "../api/api-client";

/** An email template as the API returns it, with the playbooks that choose it. */
export type EmailTemplate = InferResponseType<
  (typeof api.api)["email-templates"]["$get"],
  200
>["emailTemplates"][number];
