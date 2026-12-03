import type { InferResponseType } from "hono/client";

import type { api } from "../api/api-client";

type Emails = InferResponseType<typeof api.api.admin.overview.$get, 200>["emails"];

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

export const OUTCOME_LABELS = {
  answer: "Answered",
  escalate: "Escalated",
  ignore: "Ignored",
} as const satisfies Record<keyof Emails["byOutcome"], string>;
