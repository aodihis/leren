import { loadAccountsOrNone } from "../channels/load-channel-accounts";
import { loadEmailTemplatesOrNone } from "../email-templates/load-email-templates";

/**
 * Loads the choices of the playbook form: the user's channel accounts and email templates. Each
 * list is empty when it cannot be loaded, so the form still opens.
 */
export async function loadPlaybookFormOptions() {
  const [accounts, emailTemplates] = await Promise.all([
    loadAccountsOrNone(),
    loadEmailTemplatesOrNone(),
  ]);

  return { accounts, emailTemplates };
}
