# 0084. The answering agent and the style stage reason at medium effort within larger token limits

- Status: Accepted
- Date: 2026-12-02
- Affects: packages/reply-agent, harness.config.ts

## Context

Decision [0069](0069-reasoning-effort-from-the-harness-config.md) runs the answering agent and the style stage at the default reasoning effort of their model, and decision [0066](0066-answer-agent-and-style-step.md) limits each turn of the answering agent to 1500 tokens and the style stage to 1200 tokens. The default effort of `deepseek-v4-flash-gateway`, the reply model, is `low`. Reasoning counts against the limit, so a reply to a simple email was cut off, which is treated as unreadable.

## Decision

- The default reasoning effort of `deepseek-v4-flash-gateway` is `medium`, so the answering agent and the style stage reason at `medium`. Triage still asks for `minimal`.
- The output token limit of each turn of the answering agent is 4000 and that of the style stage is 3000. This replaces the limits of decision 0066 for those two stages. The limit of triage stays at 600.

## Consequences

- Answers are cut off less often, because the limit leaves room for the reasoning and the answer.
- A reply costs more and takes longer, because the model reasons more. The limit is a ceiling, so a call only pays for the tokens that it writes.
- The effort of a model is still changed in the harness config, and a default must leave room for the answers within the limits.
