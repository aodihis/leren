import type { AppType } from "@leren/api/client";
import { hc } from "hono/client";

export const api = hc<AppType>("/");
