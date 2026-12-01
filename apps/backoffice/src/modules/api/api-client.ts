import type { AppType } from "@leren/api/client";
import { hc } from "hono/client";

/**
 * A typed client for the API, with types from the API's routes through Hono RPC (decision 0017).
 * Requests go to `/api` on the same origin, whatever the backoffice's base path is.
 */
export const api = hc<AppType>("/");
