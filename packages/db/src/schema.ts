import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  name: text("name").notNull().default(""),
  firstName: text("first_name"),
  lastName: text("last_name"),
  image: text("image"),
  replyInstruction: text("reply_instruction").notNull().default(""),
  role: text("role").notNull().default("user"),
  banned: boolean("banned").notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires"),
  /** When the user last got a session. It outlives the session, which signing out deletes. */
  lastSignInAt: timestamp("last_sign_in_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    impersonatedBy: text("impersonated_by"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("accounts_user_id_idx").on(table.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("email_templates_user_id_idx").on(table.userId)],
);

export const playbooks = pgTable(
  "playbooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topic: text("topic").notNull(),
    information: text("information").notNull(),
    instruction: text("instruction").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    timezone: text("timezone").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** The email template that wraps the replies, null after it is deleted (decision 0072). */
    emailTemplateId: uuid("email_template_id").references(() => emailTemplates.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("playbooks_user_id_idx").on(table.userId),
    index("playbooks_email_template_id_idx").on(table.emailTemplateId),
  ],
);

export const channelAccountStatusEnum = pgEnum("channel_account_status", ["active", "revoked"]);

export const channelAccounts = pgTable(
  "channel_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    label: text("label").notNull(),
    credentials: text("credentials"),
    status: channelAccountStatusEnum("status").notNull().default("active"),
    syncCursor: text("sync_cursor"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("channel_accounts_provider_account_unique").on(
      table.channel,
      table.provider,
      table.providerAccountId,
    ),
    index("channel_accounts_user_id_idx").on(table.userId),
  ],
);

export const connectorStatusEnum = pgEnum("connector_status", ["active", "revoked"]);

export const connectors = pgTable(
  "connectors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connector: text("connector").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    label: text("label").notNull(),
    credentials: text("credentials"),
    status: connectorStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [unique("connectors_user_connector_unique").on(table.userId, table.connector)],
);

export const replyConditions = pgTable(
  "reply_conditions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playbookId: uuid("playbook_id")
      .notNull()
      .references(() => playbooks.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    channelAccountId: uuid("channel_account_id").references(() => channelAccounts.id, {
      onDelete: "set null",
    }),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("reply_conditions_playbook_channel_unique").on(table.playbookId, table.channel),
  ],
);

export const playbookSenderEntries = pgTable(
  "playbook_sender_entries",
  {
    playbookId: uuid("playbook_id")
      .notNull()
      .references(() => playbooks.id, { onDelete: "cascade" }),
    entry: text("entry").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.playbookId, table.entry] }),
    index("playbook_sender_entries_entry_idx").on(table.entry),
  ],
);

export const messageStatusEnum = pgEnum("message_status", [
  "received",
  "not_applicable",
  "queued",
  "processing",
  "drafted",
  "sent",
  "escalated",
  "failed",
]);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channelAccountId: uuid("channel_account_id").references(() => channelAccounts.id, {
      onDelete: "set null",
    }),
    channel: text("channel").notNull(),
    provider: text("provider").notNull(),
    providerMessageId: text("provider_message_id").notNull(),
    providerThreadId: text("provider_thread_id"),
    fromAddress: text("from_address").notNull(),
    toAddresses: text("to_addresses").array().notNull().default([]),
    ccAddresses: text("cc_addresses").array().notNull().default([]),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    bodyTruncated: boolean("body_truncated").notNull().default(false),
    isReply: boolean("is_reply").notNull().default(false),
    isBulk: boolean("is_bulk").notNull().default(false),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    status: messageStatusEnum("status").notNull().default("received"),
    statusReason: text("status_reason"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** When the cleaner sent the message to the gate again because it stayed `queued` (decision 0074). */
    requeuedAt: timestamp("requeued_at", { withTimezone: true }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("messages_provider_message_unique").on(
      table.userId,
      table.channel,
      table.provider,
      table.providerMessageId,
    ),
    index("messages_user_received_idx").on(table.userId, table.receivedAt),
    index("messages_user_status_received_idx").on(table.userId, table.status, table.receivedAt),
    index("messages_created_idx").on(table.createdAt),
    index("messages_status_changed_idx").on(table.status, table.statusChangedAt),
  ],
);

export const replyOutcomeEnum = pgEnum("reply_outcome", ["answer", "escalate", "ignore"]);

export const deliveryModeEnum = pgEnum("delivery_mode", ["draft", "send"]);

export const deliveryStateEnum = pgEnum("delivery_state", [
  "pending",
  "started",
  "completed",
  "failed",
]);

export const replyDecisions = pgTable(
  "reply_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id")
      .notNull()
      .unique()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    outcome: replyOutcomeEnum("outcome").notNull(),
    body: text("body"),
    /** The HTML form of `body`, set when an email template wrapped the reply (decision 0072). */
    bodyHtml: text("body_html"),
    category: text("category"),
    citations: text("citations").array().notNull().default([]),
    playbookIds: text("playbook_ids").array().notNull().default([]),
    reasons: text("reasons").array().notNull().default([]),
    revisions: integer("revisions").notNull().default(0),
    evaluations: jsonb("evaluations").notNull().default([]),
    deliveryMode: deliveryModeEnum("delivery_mode"),
    deliveryState: deliveryStateEnum("delivery_state"),
    deliveryRequest: jsonb("delivery_request"),
    deliveryResponse: jsonb("delivery_response"),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    deliveryStartedAt: timestamp("delivery_started_at", { withTimezone: true }),
    deliveryFinishedAt: timestamp("delivery_finished_at", { withTimezone: true }),
    mailboxDraftId: text("mailbox_draft_id"),
    sentMessageId: text("sent_message_id"),
    deliveryError: text("delivery_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    check(
      "reply_decisions_delivery_state_has_mode",
      sql`${table.deliveryState} IS NULL OR ${table.deliveryMode} IS NOT NULL`,
    ),
    check(
      "reply_decisions_delivery_started_has_request",
      sql`${table.deliveryState} IS NULL OR ${table.deliveryState} NOT IN ('started', 'completed') OR (${table.deliveryRequest} IS NOT NULL AND ${table.deliveryStartedAt} IS NOT NULL)`,
    ),
    check(
      "reply_decisions_delivery_completed_has_id",
      sql`${table.deliveryState} IS DISTINCT FROM 'completed' OR ${table.mailboxDraftId} IS NOT NULL OR ${table.sentMessageId} IS NOT NULL`,
    ),
    index("reply_decisions_user_id_idx").on(table.userId),
  ],
);

export const mcpClientRoleEnum = pgEnum("mcp_client_role", ["assistant", "reply"]);

export const mcpSessions = pgTable(
  "mcp_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: mcpClientRoleEnum("role").notNull(),
    scopes: text("scopes").array().notNull(),
    messageId: text("message_id"),
    playbookIds: uuid("playbook_ids").array(),
    name: text("name"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("mcp_sessions_user_id_idx").on(table.userId)],
);

export const mcpAuditLog = pgTable(
  "mcp_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    tool: text("tool").notNull(),
    outcome: text("outcome").notNull(),
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("mcp_audit_log_user_id_idx").on(table.userId)],
);

export const COMMAND_LINE_AUDIT_ACTIONS = ["admin.created_by_cli", "admin.granted_by_cli"] as const;

export const ADMIN_AUDIT_ACTIONS = [
  ...COMMAND_LINE_AUDIT_ACTIONS,
  "user.banned",
  "user.unbanned",
  "user.signed_out",
  "user.deleted",
] as const;

export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminUserId: uuid("admin_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").$type<AdminAuditAction>().notNull(),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "set null" }),
    targetEmail: text("target_email").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("admin_audit_log_created_idx").on(table.createdAt),
    index("admin_audit_log_admin_user_id_idx").on(table.adminUserId),
    index("admin_audit_log_target_user_id_idx").on(table.targetUserId),
  ],
);

/**
 * The tables of Anvia's Drizzle memory store, which holds the Assistant Agent's conversation
 * history. They are generated by `anvia-memory-drizzle init` and migrated with the rest.
 */
export {
  agentMemoryErrors,
  agentMemoryMessages,
  agentMemorySessions,
  agentMemoryWrites,
} from "@anvia/memory-drizzle";
