# 0084. The answering agent and the style stage have larger output token limits

- Status: Superseded
- Date: 2026-12-02
- Affects: packages/reply-agent
- Superseded by: [0090](0090-reply-and-style-without-output-token-limit.md)

## Context

Decision [0066](0066-answer-agent-and-style-step.md) limits each turn of the answering agent to 1500 tokens and the style stage to 1200 tokens. A reasoning model counts its reasoning against the limit. The reply model, `deepseek-v4-flash-gateway`, wrote up to about 1100 tokens, reasoning included, for a short reply, so a reply to a simple email was cut off, which is treated as unreadable. The gateway does not change the amount of reasoning of this model with `reasoning_effort`, so the effort of the harness config cannot make room for the answer.

## Decision

- The output token limit of each turn of the answering agent is 4000 and that of the style stage is 3000. This replaces the limits of decision 0066 for those two stages. The limit of triage stays at 600.

## Consequences

- Answers are cut off less often, because the limit leaves room for the reasoning and the answer.
- The limit is a ceiling, so a call only pays for the tokens that it writes.
- A model that does not honour `reasoning_effort` needs a limit that leaves room for its reasoning, because the harness config cannot reduce it.
