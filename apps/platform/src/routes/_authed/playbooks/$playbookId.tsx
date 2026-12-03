import { createFileRoute, notFound } from "@tanstack/react-router";

import { api } from "../../../modules/api/api-client";
import { PlaybookForm } from "../../../modules/playbooks/components/playbook-form";
import { loadPlaybookFormOptions } from "../../../modules/playbooks/load-form-options";

export const Route = createFileRoute("/_authed/playbooks/$playbookId")({
  gcTime: 0,
  loader: async ({ params }) => {
    const [response, options] = await Promise.all([
      api.api.playbooks[":id"].$get({ param: { id: params.playbookId } }),
      loadPlaybookFormOptions(),
    ]);

    if (response.status === 404) {
      throw notFound();
    }

    if (!response.ok) {
      throw new Error("Could not load the playbook.");
    }

    const { playbook } = await response.json();

    return { playbook, ...options };
  },
  notFoundComponent: () => <p className="text-muted-foreground">This playbook does not exist.</p>,
  component: EditPlaybookPage,
});

function EditPlaybookPage() {
  const { playbook, accounts, emailTemplates } = Route.useLoaderData();

  return (
    <PlaybookForm
      key={playbook.id}
      playbook={playbook}
      accounts={accounts}
      emailTemplates={emailTemplates}
    />
  );
}
