import type { ReplyResult } from "@leren/reply-agent";
import { afterEach, describe, expect, it, vi } from "vitest";

import { logger } from "../../logger";
import { createPipelineRunner } from "./pipeline";

const mocks = vi.hoisted(() => ({ runReplyPipeline: vi.fn() }));

vi.mock("@leren/reply-agent", () => ({ runReplyPipeline: mocks.runReplyPipeline }));

const escalated: ReplyResult = {
  outcome: "escalate",
  citations: [],
  reasons: ["The evaluator failed: the answer was cut off"],
  playbooks: [],
  evaluations: [],
  revisions: 0,
};

function run(result: ReplyResult) {
  mocks.runReplyPipeline.mockResolvedValue(result);

  const runner = createPipelineRunner({
    agents: {} as never,
    observer: {} as never,
    mcpUrl: "http://mcp.test",
  });

  return runner({
    input: { messageId: "message-1", email: { from: "a@b.test", subject: "Hi", body: "Hi" } },
    allowedPlaybookIds: new Set(),
    token: "token",
    signal: new AbortController().signal,
  });
}

describe("the pipeline runner", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("warns about a model that gave no usable answer, without the issue text", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});

    await run({
      ...escalated,
      evaluations: [
        { stage: "content", pass: false, issues: ["cut off"], modelFailure: "token-limit" },
      ],
    });

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "A model of the reply pipeline gave no usable answer",
      {
        messageId: "message-1",
        outcome: "escalate",
        failures: [{ stage: "content", modelFailure: "token-limit" }],
      },
    );
  });

  it("does not warn when every model answered", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});

    await run(escalated);

    expect(warn).not.toHaveBeenCalled();
  });
});
