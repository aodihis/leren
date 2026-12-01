import type { InferResponseType } from "hono/client";

import type { api } from "../api/api-client";

type Emails = InferResponseType<typeof api.api.admin.overview.$get, 200>["emails"];

type Playbook = InferResponseType<
  (typeof api.api.admin.users)[":id"]["$get"],
  200
>["playbooks"][number];

/** How each status of an email is named in the backoffice. */
export const STATUS_LABELS = {
  received: "Received",
  not_applicable: "Ignored",
  queued: "Waiting",
  processing: "In progress",
  drafted: "Reply ready",
  sent: "Sent",
  escalated: "Escalated",
  failed: "Failed",
} as const satisfies Record<keyof Emails["byStatus"], string>;

/** What the reply pipeline decided to do with an email. */
export const OUTCOME_LABELS = {
  answer: "Answered",
  escalate: "Escalated",
  ignore: "Ignored",
} as const satisfies Record<keyof Emails["byOutcome"], string>;

/** The status of a playbook's period, which decides whether the pipeline may use it. */
export const PERIOD_LABELS = {
  scheduled: "Scheduled",
  active: "Active",
  expired: "Expired",
} as const satisfies Record<Playbook["periodStatus"], string>;
