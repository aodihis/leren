import { McpClient, McpClientGroup } from "@anvia/mcp";
import type {
  McpClientOptions,
  McpConnectOptions,
  McpServer,
  McpStreamableHttpTransport,
} from "@anvia/mcp";

/** Connection details for the MCP server hosted by the API. */
export interface McpConnectionOptions {
  readonly url: McpStreamableHttpTransport["url"];
  readonly token: string;
  readonly allowedTools: readonly string[];
  readonly approvalTools?: readonly string[] | undefined;
  readonly abortSignal?: McpConnectOptions["abortSignal"];
  readonly ssrfProtection?: "strict" | "disabled" | undefined;
  readonly name?: string | undefined;
  readonly toolPrefix?: string | undefined;
  readonly negotiateVersion?: boolean | undefined;
}

/** The part of the connection that identifies the server and the user's session. */
export type McpOptions = Pick<McpConnectionOptions, "url" | "token">;

/** Connected MCP servers, restricted to one role's tools. The owner must call `close`. */
export interface McpConnection {
  readonly servers: readonly McpServer[];
  close(): Promise<void>;
}

/**
 * Keeps only the tools whose remote name is in `allowedTools`.
 *
 * The result never contains a tool outside the allow-list, whatever the server advertises. A tool
 * whose remote name is in `approvalTools` requires the user's approval for every call, so the
 * runtime pauses the run until the user decides.
 */
export function restrictTools(
  server: McpServer,
  allowedTools: readonly string[],
  approvalTools: readonly string[] = [],
): McpServer {
  return {
    ...server,
    tools: server.tools
      .filter((tool) => allowedTools.includes(tool.mcp.remoteName))
      .map((tool) =>
        approvalTools.includes(tool.mcp.remoteName) ? { ...tool, requiresApproval: true } : tool,
      ),
  };
}

/**
 * Connects to the MCP server with a user-bound session token and exposes only `allowedTools`.
 *
 * The token is minted by the API for one run and never appears in a tool argument or prompt. Only
 * Leren's own endpoint may set `ssrfProtection` to `disabled`; any other server stays `strict`.
 */
export async function connectMcp(options: McpConnectionOptions): Promise<McpConnection> {
  const clientOptions: McpClientOptions = {
    name: options.name ?? "leren",
    transport: {
      type: "streamableHttp",
      url: options.url,
      ssrfProtection: options.ssrfProtection ?? "strict",
      headers: { Authorization: `Bearer ${options.token}` },
    },
    versionNegotiation: options.negotiateVersion ? { mode: "auto" } : undefined,
    tools: options.toolPrefix ? { prefix: options.toolPrefix } : undefined,
  };

  const client = new McpClient(clientOptions);

  const group = await McpClientGroup.connect({
    clients: [client],
    abortSignal: options.abortSignal,
  });

  return {
    servers: group.servers.map((server) =>
      restrictTools(server, options.allowedTools, options.approvalTools),
    ),
    close: () => group.close(),
  };
}
