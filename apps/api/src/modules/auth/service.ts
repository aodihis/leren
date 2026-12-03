import { createVerificationCodeEmail } from "@leren/email";
import type { EmailSender } from "@leren/email";
import { accounts, adminAuditLog, isBanInForce, sessions, users, verifications } from "@leren/db";
import type { Db } from "@leren/db";
import type { Logger } from "@leren/logger";
import type { SessionStorage } from "@leren/session-store";
import { eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { emailOTP } from "better-auth/plugins/email-otp";

import type { UpdateProfileInput } from "./schema";

const CODE_LENGTH = 6;
const CODE_LIFETIME_SECONDS = 10 * 60;
const CODE_MAX_ATTEMPTS = 3;

/** The request header that the backoffice sends with every auth request, and its value. */
export const CLIENT_HEADER = "x-leren-client";
export const BACKOFFICE_CLIENT = "backoffice";

export const ADMIN_ROLE = "admin";

/**
 * The cache key prefix under which Better Auth records, per user, the time before which every
 * session of that user is revoked. A cached session created before that time is refused. It
 * mirrors a private key of Better Auth's internal adapter, which does not export it.
 */
const REVOKED_BEFORE_PREFIX = "revoked-sessions-before-";

export type CreateAuthOptions = {
  db: Db;
  emailSender: EmailSender;
  logger: Logger;
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  /** Caches login sessions. Without it, every request reads its session from Postgres. */
  sessionStorage?: SessionStorage;
};

/**
 * Joins a first and last name into the display name Better Auth stores in `name`. Missing parts
 * are skipped, so a user with only a first name gets that name.
 */
export function formatDisplayName(firstName?: string | null, lastName?: string | null): string {
  return [firstName ?? "", lastName ?? ""].flatMap((part) => part.trim() || []).join(" ");
}

function textOrFallback(value: unknown, fallback: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  return typeof fallback === "string" ? fallback : "";
}

/** Returns whether the user that `where` selects has the admin role and no ban in force. */
async function isActiveAdmin(db: Db, where: SQL) {
  const [row] = await db
    .select({ role: users.role, banned: users.banned, banExpires: users.banExpires })
    .from(users)
    .where(where);

  return row?.role === ADMIN_ROLE && !isBanInForce(row);
}

/**
 * Returns whether a request comes from the backoffice. Such a sign-in never registers anyone, and
 * gives an address that is not an active admin no email and no session.
 */
function isFromBackoffice(headers: Headers | null | undefined): boolean {
  return headers?.get(CLIENT_HEADER) === BACKOFFICE_CLIENT;
}

function invalidCode() {
  return new APIError("BAD_REQUEST", { message: "Invalid OTP", code: "INVALID_OTP" });
}

/** Refuses the admin plugin's HTTP routes, so admin actions go only through the API's admin module. */
const refuseAdminPluginRoutes = createAuthMiddleware(async (ctx) => {
  if (ctx.request && ctx.path.startsWith("/admin/")) {
    throw new APIError("NOT_FOUND");
  }
});

/**
 * Creates the Better Auth instance. Users sign in, and register, with a one-time code sent to their
 * email address, and there are no passwords. The code email is sent without awaiting delivery, so
 * the response time does not reveal whether an address is deliverable. A banned user cannot
 * sign in.
 */
export function createAuth(options: CreateAuthOptions) {
  const auth = betterAuth({
    appName: "Leren",
    secret: options.secret,
    baseURL: options.baseURL,
    trustedOrigins: options.trustedOrigins,
    database: drizzleAdapter(options.db, {
      provider: "pg",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    advanced: { database: { generateId: "uuid" } },
    ...(options.sessionStorage && {
      secondaryStorage: options.sessionStorage,
      session: { storeSessionInDatabase: true },
      verification: { storeInDatabase: true },
      rateLimit: { storage: "memory" },
    }),
    user: {
      additionalFields: {
        firstName: { type: "string", required: false, input: true },
        lastName: { type: "string", required: false, input: true },
        replyInstruction: { type: "string", required: false, input: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            if (
              isFromBackoffice(context?.headers) &&
              !(await isActiveAdmin(options.db, eq(users.id, session.userId)))
            ) {
              throw invalidCode();
            }
          },
          after: async (session) => {
            try {
              await options.db
                .update(users)
                .set({ lastSignInAt: session.createdAt })
                .where(eq(users.id, session.userId));
            } catch (error) {
              options.logger.warn("Could not record the sign-in time", {
                userId: session.userId,
                error,
              });
            }
          },
        },
      },
      user: {
        create: {
          before: async (_user, context) => {
            if (isFromBackoffice(context?.headers)) {
              throw invalidCode();
            }
          },
        },
        update: {
          before: async (data, context) => {
            const { firstName, lastName } = data;

            if (firstName === undefined && lastName === undefined) {
              return { data };
            }

            const current = context?.context.session?.user;

            return {
              data: {
                ...data,
                name: formatDisplayName(
                  textOrFallback(firstName, current?.firstName),
                  textOrFallback(lastName, current?.lastName),
                ),
              },
            };
          },
        },
      },
    },
    hooks: { before: refuseAdminPluginRoutes },
    plugins: [
      admin({ defaultRole: "user", adminRoles: [ADMIN_ROLE] }),
      emailOTP({
        otpLength: CODE_LENGTH,
        expiresIn: CODE_LIFETIME_SECONDS,
        allowedAttempts: CODE_MAX_ATTEMPTS,
        sendVerificationOTP: async ({ email, otp }, context) => {
          if (
            isFromBackoffice(context?.headers) &&
            !(await isActiveAdmin(options.db, eq(users.email, email.toLowerCase())))
          ) {
            return;
          }

          options.emailSender.send(createVerificationCodeEmail(email, otp)).catch((error) => {
            options.logger.error("Could not send the sign-in code", { error });
          });
        },
      }),
    ],
  });

  /**
   * Ends every login session of a user, in Postgres and in the session cache. Better Auth only logs
   * a failed cache write, so this reads back the revocation time it records and throws unless that
   * time covers this call, because a cached session must never outlive its revocation.
   */
  async function endUserSessions(userId: string): Promise<void> {
    const storage = options.sessionStorage;

    try {
      const startedAt = Date.now();
      const { internalAdapter } = await auth.$context;

      await internalAdapter.deleteUserSessions(userId);

      if (!storage) {
        return;
      }

      const revokedBefore = Number(await storage.get(`${REVOKED_BEFORE_PREFIX}${userId}`));

      if (Number.isNaN(revokedBefore) || revokedBefore < startedAt) {
        throw new Error("The session cache did not record the revocation");
      }
    } catch (error) {
      options.logger.error("Could not end the sessions of a user", { userId, error });

      throw error;
    }
  }

  return Object.assign(auth, { endUserSessions });
}

export type Auth = ReturnType<typeof createAuth>;

const profileColumns = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  replyInstruction: users.replyInstruction,
};

/**
 * Returns the public profile of a user, or `null` when the user does not exist. The query is
 * scoped to `userId`, so a caller can only read the profile it was authenticated as.
 */
export async function getProfile(db: Db, userId: string) {
  const [profile] = await db.select(profileColumns).from(users).where(eq(users.id, userId));

  return profile ?? null;
}

/**
 * Saves a user's first and last name and derives the display name from them. The default reply
 * instruction changes only when the input has one. It writes through Better Auth, which refreshes
 * the cached sessions of the user. Returns the updated profile, or `null` for an unknown user.
 */
export async function updateProfile(auth: Auth, userId: string, input: UpdateProfileInput) {
  const changes: Partial<typeof users.$inferInsert> = {
    firstName: input.firstName,
    lastName: input.lastName,
    name: formatDisplayName(input.firstName, input.lastName),
    updatedAt: new Date(),
  };

  if (input.replyInstruction !== undefined) {
    changes.replyInstruction = input.replyInstruction;
  }

  const { internalAdapter } = await auth.$context;
  const user = await internalAdapter.updateUser<typeof users.$inferSelect>(userId, changes);

  return user
    ? {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        replyInstruction: user.replyInstruction,
      }
    : null;
}

export type CreateAdminInput = {
  email: string;
  firstName?: string | undefined;
  lastName?: string | undefined;
};

export type AdminGrantResult = { userId: string; outcome: "created" | "promoted" | "unchanged" };

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Gives the existing user with `email` the admin role and lifts any ban, recording the promotion in
 * the admin audit log. Returns `null` when no user has that email. An active admin is left
 * unchanged and nothing is recorded.
 */
async function promoteToAdmin(tx: Transaction, email: string): Promise<AdminGrantResult | null> {
  const [existing] = await tx
    .select({ id: users.id, role: users.role, banned: users.banned, banExpires: users.banExpires })
    .from(users)
    .where(eq(users.email, email))
    .for("update");

  if (!existing) {
    return null;
  }

  if (existing.role === ADMIN_ROLE && !isBanInForce(existing)) {
    return { userId: existing.id, outcome: "unchanged" };
  }

  await tx
    .update(users)
    .set({
      role: ADMIN_ROLE,
      banned: false,
      banReason: null,
      banExpires: null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, existing.id));

  await tx
    .insert(adminAuditLog)
    .values({ action: "admin.granted_by_cli", targetUserId: existing.id, targetEmail: email });

  return { userId: existing.id, outcome: "promoted" };
}

/**
 * Makes `email` an admin who may sign in to the backoffice. A missing user is created with a
 * verified email, and an existing user is promoted as `grantAdmin` does. Every change is recorded
 * in the admin audit log.
 */
export async function createAdmin(db: Db, input: CreateAdminInput): Promise<AdminGrantResult> {
  const email = input.email.trim().toLowerCase();

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({
        email,
        emailVerified: true,
        firstName: input.firstName ?? null,
        lastName: input.lastName ?? null,
        name: formatDisplayName(input.firstName, input.lastName),
        role: ADMIN_ROLE,
      })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });

    if (created) {
      await tx
        .insert(adminAuditLog)
        .values({ action: "admin.created_by_cli", targetUserId: created.id, targetEmail: email });

      return { userId: created.id, outcome: "created" };
    }

    const promoted = await promoteToAdmin(tx, email);

    if (!promoted) {
      throw new Error(`Could not create the admin ${email}`);
    }

    return promoted;
  });
}

/**
 * Gives an existing user the admin role and lifts any ban. Returns `null` when no user has the
 * email, so a mistyped address never creates an account.
 */
export async function grantAdmin(db: Db, email: string): Promise<AdminGrantResult | null> {
  return db.transaction((tx) => promoteToAdmin(tx, email.trim().toLowerCase()));
}
