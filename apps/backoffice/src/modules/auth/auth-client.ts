import type { Auth } from "@leren/api/client";
import { adminClient, emailOTPClient, inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  fetchOptions: { headers: { "x-leren-client": "backoffice" } },
  plugins: [emailOTPClient(), adminClient(), inferAdditionalFields<Auth>()],
});
