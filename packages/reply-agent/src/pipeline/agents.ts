import type { AgentName, Harness, HarnessAgent } from "@leren/agents";

/** The agents of the reply pipeline: the answering agent and the fixed stages around it. */
export type ReplyAgentName = Extract<
  AgentName,
  "reply" | "replyTriage" | "replyJudge" | "replyStyle" | "replyStyleJudge"
>;

/** The agents of the reply pipeline, ready to run. */
export type ReplyAgents = Readonly<Record<ReplyAgentName, HarnessAgent>>;

/** Builds the agents of the reply pipeline from the harness. */
export function loadReplyAgents(harness: Pick<Harness, "agent">): ReplyAgents {
  return {
    reply: harness.agent("reply"),
    replyTriage: harness.agent("replyTriage"),
    replyJudge: harness.agent("replyJudge"),
    replyStyle: harness.agent("replyStyle"),
    replyStyleJudge: harness.agent("replyStyleJudge"),
  };
}
