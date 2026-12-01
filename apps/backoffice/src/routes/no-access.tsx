import { Button } from "@leren/ui";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { authClient } from "../modules/auth/auth-client";
import { useSignOut } from "../modules/auth/hooks/use-sign-out";
import { Logo } from "../modules/layout/components/logo";

export const Route = createFileRoute("/no-access")({
  beforeLoad: async () => {
    const { data } = await authClient.getSession({ query: { disableCookieCache: true } });

    if (!data) {
      throw redirect({ to: "/login" });
    }

    return { email: data.user.email };
  },
  component: NoAccessPage,
});

/**
 * Shown to a signed-in user who is not an admin. The backoffice shares its session with the
 * platform, so signing out here also signs them out of the platform.
 */
function NoAccessPage() {
  const { email } = Route.useRouteContext();
  const signOut = useSignOut();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas p-6 text-center">
      <Logo />
      <h1 className="text-title font-semibold">No access</h1>
      <p className="max-w-sm text-body-sm text-ink-muted">
        {email} is not an admin. Sign out, then sign in with an admin account. Signing out also
        signs you out of Leren in this browser.
      </p>
      <Button onClick={signOut}>Sign out</Button>
    </div>
  );
}
