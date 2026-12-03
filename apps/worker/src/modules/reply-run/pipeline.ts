import type { Observer } from "@leren/observability";
import { runReplyPipeline } from "@leren/reply-agent";
import type { ReplyPipelineDeps } from "@leren/reply-agent";

import { logger } from "../../logger";
import type { PipelineRunner } from "./service";

/** What the pipeline runner needs from the process. */
export type PipelineRunnerOptions = {
  agents: ReplyPipelineDeps["agents"];
  observer: Observer;
  mcpUrl: string;
};

/**
 * Builds the function that runs the reply pipeline for one message. The answering agent searches
 * the playbooks through the MCP server with the session token of the run. A run in which a model
 * gave no usable answer logs a warning without the issue text, which can quote the email.
 */
export function createPipelineRunner(options: PipelineRunnerOptions): PipelineRunner {
  return async ({ input, allowedPlaybookIds, token, signal }) => {
    const result = await runReplyPipeline(
      {
        agents: options.agents,
        observer: options.observer,
        allowedPlaybookIds,
        mcp: { url: options.mcpUrl, token },
        abortSignal: signal,
      },
      input,
    );

    const failures = result.evaluations.flatMap(({ stage, modelFailure }) =>
      modelFailure ? [{ stage, modelFailure }] : [],
    );

    if (failures.length > 0) {
      logger.warn("A model of the reply pipeline gave no usable answer", {
        messageId: input.messageId,
        outcome: result.outcome,
        failures,
      });
    }

    return result;
  };
}
