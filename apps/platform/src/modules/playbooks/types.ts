import type { InferRequestType, InferResponseType } from "hono/client";

import type { api } from "../api/api-client";

type PlaybooksEndpoint = (typeof api.api)["playbooks"];

/**
 * The body that creates or replaces a playbook, as the API declares it.
 */
export type PlaybookInput = InferRequestType<PlaybooksEndpoint["$post"]>["json"];

/** A playbook as the API returns it, with its derived period status and availability. */
export type Playbook = InferResponseType<PlaybooksEndpoint["$get"], 200>["playbooks"][number];

/**
 * The reply conditions of the `email` channel, as the API returns them.
 */
export type EmailConditions = Extract<Playbook["conditions"][number], { channel: "email" }>;

/** The values of the playbook form. */
export interface PlaybookFormValues {
  enabled: boolean;
  emailTemplateId: string;
  topic: string;
  information: string;
  instruction: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  email: Omit<EmailConditions, "channel" | "senderAllowlist" | "mentionAliases"> & {
    senderAllowlist: string;
    mentionAliases: string;
  };
}
