import { z } from "zod";

import { CONNECTOR_IDS } from "@leren/connectors";

export const connectorParamsSchema = z.object({ connector: z.enum(CONNECTOR_IDS) });

export const callbackQuerySchema = z.object({
  code: z.string().max(2048).optional(),
  state: z.string().max(512).optional(),
  error: z.string().max(200).optional(),
});

/** The reasons that a connection can fail, which the callback reports to the platform. */
export type ConnectionErrorCode = "denied" | "invalid_state" | "failed";
