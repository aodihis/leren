import { mcpSessions } from "@leren/db";
import type { Db } from "@leren/db";
import { and, eq, isNull } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";

import { CLIENT_ROLES, ROLE_SCOPES, isScope } from "./scopes";
import type { ClientRole, Scope } from "./scopes";

export const DEFAULT_SESSION_TTL_SECONDS = 15 * 60;

const MIN_SECRET_LENGTH = 32;

export type SessionDependencies = {
  db: Db;
  secret: string;
  now?: () => Date;
};

/** A verified MCP session. */
export type McpSession = {
  id: string;
  userId: string;
  role: ClientRole;
  scopes: readonly Scope[];
  messageId: string | null;
  playbookIds: readonly string[] | null;
  name: string | null;
};

export type MintSessionInput = {
  userId: string;
  role: ClientRole;
  scopes?: readonly Scope[];
  messageId?: string;
  playbookIds?: readonly string[];
  name?: string;
  ttlSeconds?: number;
};

export type MintedSession = {
  token: string;
  sessionId: string;
  expiresAt: Date;
};

function signingKey(secret: string): Uint8Array {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`The MCP session secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }

  return new TextEncoder().encode(secret);
}

/**
 * Creates a session row and returns a signed token for it. Throws when the request asks for a
 * scope outside the role, or when the message id does not fit the role.
 */
export async function mintSession(
  { db, secret, now = () => new Date() }: SessionDependencies,
  input: MintSessionInput,
): Promise<MintedSession> {
  const allowed = ROLE_SCOPES[input.role];
  const scopes = input.scopes ?? allowed;

  if (scopes.length === 0 || scopes.some((scope) => !allowed.includes(scope))) {
    throw new Error(`The scopes are not allowed for the ${input.role} role`);
  }

  if ((input.role === "reply") !== (input.messageId !== undefined)) {
    throw new Error("Only the reply role takes a message id, and it requires one");
  }

  if ((input.role === "reply") !== (input.playbookIds !== undefined)) {
    throw new Error("Only the reply role takes playbook ids, and it requires them");
  }

  const key = signingKey(secret);
  const issuedAt = now();

  const expiresAt = new Date(
    issuedAt.getTime() + (input.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS) * 1000,
  );

  const [row] = await db
    .insert(mcpSessions)
    .values({
      userId: input.userId,
      role: input.role,
      scopes: [...scopes],
      messageId: input.messageId ?? null,
      playbookIds: input.playbookIds ? [...new Set(input.playbookIds)] : null,
      name: input.name ?? null,
      expiresAt,
    })
    .returning({ id: mcpSessions.id });

  const token = await new SignJWT({ role: input.role, scopes: [...scopes] })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(row.id)
    .setSubject(input.userId)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(key);

  return { token, sessionId: row.id, expiresAt };
}

/**
 * Returns the session a token stands for, or `null` whenever it cannot be used, without saying why.
 * A reply session without its list of readable playbooks is rejected, so it fails closed and never
 * reads every playbook of the user.
 */
export async function verifySession(
  { db, secret, now = () => new Date() }: SessionDependencies,
  token: string,
): Promise<McpSession | null> {
  const key = signingKey(secret);
  const current = now();

  const payload = await jwtVerify(token, key, { algorithms: ["HS256"], currentDate: current })
    .then((result) => result.payload)
    .catch(() => null);

  if (!payload?.jti || !payload.sub) {
    return null;
  }

  const [row] = await db
    .select()
    .from(mcpSessions)
    .where(
      and(
        eq(mcpSessions.id, payload.jti),
        eq(mcpSessions.userId, payload.sub),
        isNull(mcpSessions.revokedAt),
      ),
    );

  if (!row || row.expiresAt <= current || !CLIENT_ROLES.includes(row.role)) {
    return null;
  }

  if ((row.role === "reply") !== (row.playbookIds !== null)) {
    return null;
  }

  const claimed = Array.isArray(payload.scopes) ? payload.scopes : [];
  const granted = row.scopes.filter(isScope);

  if (claimed.some((scope) => !granted.includes(scope))) {
    return null;
  }

  return {
    id: row.id,
    userId: row.userId,
    role: row.role,
    scopes: granted,
    messageId: row.messageId,
    playbookIds: row.playbookIds,
    name: row.name,
  };
}

/**
 * Revokes one session of `userId`. Returns `false` when the session does not exist, belongs to
 * another user or is already revoked, and the cases are indistinguishable.
 */
export async function revokeSession(
  { db, now = () => new Date() }: Pick<SessionDependencies, "db" | "now">,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const revoked = await db
    .update(mcpSessions)
    .set({ revokedAt: now() })
    .where(
      and(
        eq(mcpSessions.id, sessionId),
        eq(mcpSessions.userId, userId),
        isNull(mcpSessions.revokedAt),
      ),
    )
    .returning({ id: mcpSessions.id });

  return revoked.length > 0;
}
