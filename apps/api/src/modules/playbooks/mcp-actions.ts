import type { Db } from "@leren/db";
import type { McpWriteActions, McpWriteOutcome } from "@leren/mcp-server";
import {
  CHANNEL_DEFAULTS,
  PLAYBOOK_DEFAULTS,
  TOOL_DESCRIPTIONS,
  createPlaybookArgs,
  updatePlaybookArgs,
} from "@leren/mcp-definitions";
import type { z } from "zod";

import { NOTHING_TO_CHANGE, definedOnly, invalid } from "../../mcp-write";
import { platformLink } from "../../platform-url";
import { playbookSchema } from "./schema";
import type { ReplyConditionsInput } from "./schema";
import {
  ChannelAccountRequiredError,
  ChannelAccountUnavailableError,
  EmailTemplateUnavailableError,
  createPlaybook,
  getPlaybook,
  listActiveAccounts,
  updatePlaybook,
} from "./service";
import type { ActiveAccount } from "./service";

type ConditionsPatch = Partial<ReplyConditionsInput> & { channel: ReplyConditionsInput["channel"] };

/**
 * Applies the conditions that the caller names on top of `base`. A named channel starts from its
 * entry in `base`, or from the defaults of the channel when `base` has none, and the channels that
 * are not named stay as they are.
 */
function mergeConditions(
  base: readonly ReplyConditionsInput[],
  patches: readonly ConditionsPatch[],
): ReplyConditionsInput[] {
  const merged = new Map(base.map((entry) => [entry.channel, entry]));

  for (const patch of patches) {
    const current = merged.get(patch.channel) ?? CHANNEL_DEFAULTS[patch.channel];

    merged.set(patch.channel, { ...current, ...definedOnly(patch) } as ReplyConditionsInput);
  }

  return [...merged.values()];
}

/**
 * Tells the assistant why no account could be chosen for a playbook that is on (decision 0044): the
 * user has none, or has several and must say which one.
 */
function describeAccountProblem(
  channel: string,
  accounts: readonly ActiveAccount[],
  rejectedId?: string,
): string {
  const rejected = rejectedId
    ? `The account ${rejectedId} is not one of the user's active ${channel} accounts. `
    : "";

  if (accounts.length === 0) {
    return `conditions: ${rejected}The user has no connected ${channel} account. A playbook that is on needs one. Ask the user to connect one on the Channels page, and try again after that.`;
  }

  const choices = accounts.map((account) => `${account.label} (${account.id})`).join(", ");

  return `conditions: ${rejected}The user has ${accounts.length === 1 ? "one" : "several"} ${channel} ${accounts.length === 1 ? "account" : "accounts"}: ${choices}. Ask the user which one the playbook answers on, and pass its id as channelAccountId.`;
}

/**
 * Names the account for every entry of an enabled playbook that has none, using the user's only
 * active account on that channel. An inactive account is never replaced silently, except one the
 * playbook already names, in `kept`. Otherwise the result is a message that lists the active
 * accounts.
 */
async function resolveAccounts(
  db: Db,
  userId: string,
  conditions: readonly ReplyConditionsInput[],
  enabled: boolean,
  kept: ReadonlySet<string> = new Set(),
): Promise<{ conditions: ReplyConditionsInput[] } | { message: string }> {
  const resolved: ReplyConditionsInput[] = [];

  for (const entry of conditions) {
    if (!enabled) {
      resolved.push(entry);
      continue;
    }

    const accounts = await listActiveAccounts(db, userId, entry.channel);

    if (entry.channelAccountId) {
      const active = accounts.some((account) => account.id === entry.channelAccountId);

      if (!active && !kept.has(entry.channelAccountId)) {
        return { message: describeAccountProblem(entry.channel, accounts, entry.channelAccountId) };
      }

      resolved.push(entry);
      continue;
    }

    const [only] = accounts;

    if (accounts.length !== 1 || !only) {
      return { message: describeAccountProblem(entry.channel, accounts) };
    }

    resolved.push({ ...entry, channelAccountId: only.id });
  }

  return { conditions: resolved };
}

/**
 * Converts the error of a write whose account or email template was rejected into the outcome that
 * the assistant reads, or returns `undefined` for any other error, which the caller throws again.
 */
function describeReferenceError(error: unknown): McpWriteOutcome | undefined {
  if (error instanceof ChannelAccountRequiredError) {
    return invalidMessage("conditions: A playbook that is on must name a connected account");
  }

  if (error instanceof ChannelAccountUnavailableError) {
    return invalidMessage(
      "conditions: channelAccountId is not one of the user's active accounts. Use the id of a connected account.",
    );
  }

  if (error instanceof EmailTemplateUnavailableError) {
    return invalidMessage(
      "emailTemplateId: not one of the user's email templates. Use an id from list_email_templates.",
    );
  }

  return undefined;
}

function invalidMessage(message: string): McpWriteOutcome {
  return { status: "invalid", message };
}

/**
 * Converts the result of replacing a playbook.
 */
function fromUpdate(
  result: Awaited<ReturnType<typeof updatePlaybook>>,
  platformUrl: string | undefined,
): McpWriteOutcome {
  return result.status === "saved"
    ? {
        status: "saved",
        id: result.playbook.id,
        data: withUrl(result.playbook, platformUrl),
      }
    : { status: "not_found" };
}

/** Adds the link to the saved playbook, when the web application's address is known. */
function withUrl<T extends { id: string }>(playbook: T, platformUrl: string | undefined) {
  return platformUrl
    ? { ...playbook, url: platformLink(platformUrl, `/playbooks/${playbook.id}`) }
    : playbook;
}

/**
 * Builds the MCP tools that let the Assistant Agent create and change the user's playbooks. They
 * validate with the web API's schema and call its service, so both save the same playbook. The
 * confirmation the assistant asks for is not enforced in code (decision 0036).
 */
export function createPlaybookMcpActions(
  db: Db,
  requestIndex: (playbookId: string) => Promise<void>,
  platformUrl?: string,
): Pick<McpWriteActions, "createPlaybook" | "updatePlaybook"> {
  return {
    createPlaybook: {
      description: TOOL_DESCRIPTIONS.create_playbook,
      inputSchema: createPlaybookArgs,
      async run(userId, input: z.infer<typeof createPlaybookArgs>) {
        const { conditions, ...fields } = input;

        const accounts = await resolveAccounts(
          db,
          userId,
          mergeConditions([], conditions ?? [{ channel: "email" }]),
          fields.enabled ?? true,
        );

        if ("message" in accounts) {
          return invalidMessage(accounts.message);
        }

        const parsed = playbookSchema.safeParse({
          ...PLAYBOOK_DEFAULTS,
          ...definedOnly(fields),
          conditions: accounts.conditions,
        });

        if (!parsed.success) {
          return invalid(parsed.error);
        }

        try {
          const playbook = await createPlaybook(db, userId, parsed.data);

          await requestIndex(playbook.id);

          return { status: "saved", id: playbook.id, data: withUrl(playbook, platformUrl) };
        } catch (error) {
          const outcome = describeReferenceError(error);

          if (!outcome) {
            throw error;
          }

          return outcome;
        }
      },
    },
    updatePlaybook: {
      description: TOOL_DESCRIPTIONS.update_playbook,
      inputSchema: updatePlaybookArgs,
      async run(userId, input: z.infer<typeof updatePlaybookArgs>) {
        const { playbookId, ...changes } = input;

        if (Object.keys(definedOnly(changes)).length === 0) {
          return NOTHING_TO_CHANGE;
        }

        const existing = await getPlaybook(db, userId, playbookId);

        if (!existing) {
          return { status: "not_found" };
        }

        const { conditions, ...fields } = changes;

        const accounts = await resolveAccounts(
          db,
          userId,
          mergeConditions(existing.conditions, conditions ?? []),
          fields.enabled ?? existing.enabled,
          fields.enabled === true && !existing.enabled
            ? new Set()
            : new Set(existing.conditions.flatMap((entry) => entry.channelAccountId ?? [])),
        );

        if ("message" in accounts) {
          return invalidMessage(accounts.message);
        }

        const parsed = playbookSchema.safeParse({
          enabled: existing.enabled,
          topic: existing.topic,
          information: existing.information,
          instruction: existing.instruction,
          startsAt: existing.startsAt,
          endsAt: existing.endsAt,
          timezone: existing.timezone,
          ...definedOnly(fields),
          conditions: accounts.conditions,
        });

        if (!parsed.success) {
          return invalid(parsed.error);
        }

        try {
          const result = await updatePlaybook(db, userId, playbookId, parsed.data);

          if (result.status === "saved") {
            await requestIndex(result.playbook.id);
          }

          return fromUpdate(result, platformUrl);
        } catch (error) {
          const outcome = describeReferenceError(error);

          if (!outcome) {
            throw error;
          }

          return outcome;
        }
      },
    },
  };
}
