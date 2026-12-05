# 0090. The answering agent and the style stage have no output token limit

- Status: Accepted
- Date: 2026-12-05
- Affects: harness.config.ts, packages/reply-agent

## Context

Decision [0084](0084-reply-answer-and-style-reasoning-room.md) limits each turn of the answering agent to 4000 output tokens and the style stage to 3000, and decision [0085](0085-agents-in-the-harness-config.md) moves those limits into `harness.config.ts`. A fixed limit cuts off an answer whenever a reasoning model needs more room than the limit allows, and the right limit for a model is not known before it has been tried.

## Decision

- The `reply` and `replyStyle` agents in `harness.config.ts` have no `maxTokens`, so they run at the output limit of their model. This replaces the limits of decision 0084 and the values for these two agents in decision 0085.
- `maxTokens` stays an optional setting of every agent, so a limit can be set again in the config without a change to code.
- The limit of `replyTriage` stays at 600.

## Consequences

- An answer or a styled reply is no longer cut off before the model's own limit.
- A model that reasons for a long time can write many more tokens per call, which raises the cost and the duration of a reply.
- Experiments with a different limit change only the config.
