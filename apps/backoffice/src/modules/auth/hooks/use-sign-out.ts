import { useNavigate } from "@tanstack/react-router";

import { authClient } from "../auth-client";

/** Returns a handler that signs the user out and opens the sign-in page. */
export function useSignOut() {
  const navigate = useNavigate();

  return async () => {
    await authClient.signOut();
    await navigate({ to: "/login" });
  };
}
