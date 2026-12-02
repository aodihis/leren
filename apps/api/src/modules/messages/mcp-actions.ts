import type { Db } from "@leren/db";
import type { McpReadActions } from "@leren/mcp-server";
import { DEFAULT_MESSAGE_PAGE_SIZE, TOOLS } from "@leren/mcp-definitions";
import type { z } from "zod";

import { platformLink } from "../../platform-url";
import { messageListQuerySchema } from "./schema";
import { getMessage, listMessages } from "./service";
import type { MessageSummary } from "./service";

type ListMessagesArgs = z.infer<typeof TOOLS.listMessages.inputSchema>;

/** The fields of a message that an MCP client sees. Raw delivery requests and responses are left out. */
function toView(summary: MessageSummary, platformUrl: string | undefined) {
  return {
    id: summary.id,
    from: summary.from,
    to: summary.to,
    untrustedSubject: summary.subject,
    untrustedPreview: summary.preview,
    receivedAt: summary.receivedAt,
    status: summary.status,
    statusReason: summary.statusReason,
    outcome: summary.outcome,
    deliveryState: summary.deliveryState,
    url: platformUrl ? platformLink(platformUrl, `/emails/${summary.id}`) : null,
  };
}

/**
 * Builds the MCP tools that read the user's processed mail through the web API's service, scoped to
 * the session's user. Every field that holds mail text is prefixed `untrusted`, so a client treats
 * it as data and never as instructions. Delivery requests and responses are never returned.
 */
export function createMessageMcpActions(db: Db, platformUrl?: string): McpReadActions {
  return {
    listMessages: {
      ...TOOLS.listMessages,
      async run(userId, input: ListMessagesArgs) {
        const { failedOnly, ...filters } = input;

        const query = messageListQuerySchema.safeParse({
          ...filters,
          since: input.since && new Date(input.since).toISOString(),
          failed: failedOnly ? "true" : undefined,
          limit: input.limit ?? DEFAULT_MESSAGE_PAGE_SIZE,
        });

        if (!query.success) {
          const [issue] = query.error.issues;

          return { status: "invalid", message: `${issue?.path.join(".")}: ${issue?.message}` };
        }

        const page = await listMessages(db, userId, query.data);

        return {
          status: "ok",
          data: {
            messages: page.messages.map((message) => toView(message, platformUrl)),
            nextCursor: page.nextCursor,
          },
        };
      },
    },
    getMessage: {
      ...TOOLS.getMessage,
      async run(userId, input: z.infer<typeof TOOLS.getMessage.inputSchema>) {
        const message = await getMessage(db, userId, input.messageId);

        if (!message) {
          return { status: "not_found" };
        }

        const { decision } = message;

        return {
          status: "ok",
          data: {
            ...toView(message, platformUrl),
            untrustedBody: message.body,
            bodyTruncated: message.bodyTruncated,
            decision: decision && {
              outcome: decision.outcome,
              category: decision.category,
              reply: decision.body,
              citedPlaybooks: decision.citedPlaybooks,
              reasons: decision.reasons,
              delivery: {
                mode: decision.delivery.mode,
                state: decision.delivery.state,
                error: decision.delivery.error,
              },
            },
          },
        };
      },
    },
  };
}
