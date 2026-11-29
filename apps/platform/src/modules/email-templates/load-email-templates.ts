import { api } from "../api/api-client";
import type { EmailTemplate } from "./types";

/**
 * Loads the signed-in user's email templates for a screen that works without them, such as the
 * profile and the playbook form. A failure gives an empty list.
 */
export async function loadEmailTemplatesOrNone(): Promise<EmailTemplate[]> {
  try {
    const response = await api.api["email-templates"].$get();

    return response.ok ? (await response.json()).emailTemplates : [];
  } catch {
    return [];
  }
}
