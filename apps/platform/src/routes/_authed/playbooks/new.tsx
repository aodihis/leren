import { createFileRoute } from "@tanstack/react-router";

import { PlaybookForm } from "../../../modules/playbooks/components/playbook-form";
import { loadPlaybookFormOptions } from "../../../modules/playbooks/load-form-options";

export const Route = createFileRoute("/_authed/playbooks/new")({
  loader: loadPlaybookFormOptions,
  component: NewPlaybookPage,
});

function NewPlaybookPage() {
  const { accounts, emailTemplates } = Route.useLoaderData();

  return <PlaybookForm accounts={accounts} emailTemplates={emailTemplates} />;
}
