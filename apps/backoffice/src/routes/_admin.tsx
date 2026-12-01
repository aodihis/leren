import { Button, cn } from "@leren/ui";
import { Link, Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import {
  ActivityIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  ScrollTextIcon,
  UsersIcon,
} from "lucide-react";

import { authClient } from "../modules/auth/auth-client";
import { useSignOut } from "../modules/auth/hooks/use-sign-out";
import { Logo } from "../modules/layout/components/logo";

const ADMIN_ROLE = "admin";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: LayoutDashboardIcon, exact: true },
  { to: "/users", label: "Users", icon: UsersIcon, exact: false },
  { to: "/pipelines", label: "Pipelines", icon: ActivityIcon, exact: false },
  { to: "/audit-log", label: "Audit log", icon: ScrollTextIcon, exact: false },
] as const;

export const Route = createFileRoute("/_admin")({
  beforeLoad: async () => {
    const { data, error } = await authClient.getSession({ query: { disableCookieCache: true } });

    if (error && error.status !== 401) {
      throw new Error("Could not reach the server. Try again in a moment.");
    }

    if (!data) {
      throw redirect({ to: "/login" });
    }

    if (data.user.role !== ADMIN_ROLE) {
      throw redirect({ to: "/no-access" });
    }

    return { user: data.user };
  },
  component: AdminLayout,
});

/**
 * The backoffice shell: a sidebar from 768px and a header below that. A signed-in user who is not
 * an admin, such as one signed in to the platform in the same browser, is sent to the no-access
 * page. The API refuses them anyway, so the guard only explains why.
 */
function AdminLayout() {
  return (
    <div className="flex h-screen overflow-hidden bg-canvas max-md:flex-col">
      <aside aria-label="Sidebar" className="flex-none md:w-sidebar">
        <SidebarContent />
      </aside>
      <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-6">
        <div className="mx-auto max-w-280">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

/**
 * The brand, the navigation and the account row. On a narrow screen they form a header, and from
 * 768px a sidebar with the account row pinned to the bottom.
 */
function SidebarContent() {
  const { user } = Route.useRouteContext();
  const signOut = useSignOut();

  return (
    <div className="flex h-full items-center gap-2 border-b bg-sidebar px-3 py-2 md:flex-col md:items-stretch md:border-r md:border-b-0 md:py-4">
      <div className="flex items-center gap-2.5 px-1.5 text-title-sm font-semibold">
        <Logo />
        <span className="max-md:sr-only">Backoffice</span>
      </div>
      <nav aria-label="Primary" className="flex flex-1 gap-0.5 md:flex-none md:flex-col md:pt-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, exact }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact }}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-ink-muted outline-none",
              "hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              "aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand",
            )}
          >
            <Icon className="size-4.5 flex-none" strokeWidth={1.75} aria-hidden="true" />
            <span className="max-sm:sr-only">{label}</span>
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-2.5 md:mt-auto md:border-t md:pt-3">
        <div className="min-w-0 flex-1 text-body-sm max-md:sr-only">
          <div className="truncate font-semibold">{user.name || user.email}</div>
          <div className="truncate text-ink-muted">Admin</div>
        </div>
        <Button variant="ghost" size="icon" aria-label="Sign out" onClick={signOut}>
          <LogOutIcon strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}
