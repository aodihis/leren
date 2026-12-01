import type { Auth } from "@leren/api/client";
import { adminClient, emailOTPClient, inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * The Better Auth client of the backoffice. Every request carries `x-leren-client: backoffice`, so
 * the API sends sign-in codes only to admins and never registers a new user (decision 0076). The
 * admin plugin only types the session's role: its own routes answer `404`.
 */
export const authClient = createAuthClient({
  fetchOptions: { headers: { "x-leren-client": "backoffice" } },
  plugins: [emailOTPClient(), adminClient(), inferAdditionalFields<Auth>()],
});
