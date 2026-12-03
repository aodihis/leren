export const SCOPES = ["playbooks:read", "playbooks:write", "messages:read"] as const;

export type Scope = (typeof SCOPES)[number];

export const CLIENT_ROLES = ["assistant", "reply"] as const;

export type ClientRole = (typeof CLIENT_ROLES)[number];

export const ROLE_SCOPES: Record<ClientRole, readonly Scope[]> = {
  assistant: ["playbooks:read", "playbooks:write", "messages:read"],
  reply: ["playbooks:read"],
};

export function isScope(value: string): value is Scope {
  return (SCOPES as readonly string[]).includes(value);
}
