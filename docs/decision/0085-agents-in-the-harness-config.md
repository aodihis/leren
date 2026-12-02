# 0085. Agents are configured in the harness config

- Status: Accepted
- Date: 2026-12-02
- Affects: harness.config.ts, packages/agents, packages/assistant-agent, packages/reply-agent, packages/evals, apps/api, apps/worker, .env.example

## Context

The settings of an agent were in three places. Its prompt file was in `prompts`, its model came from an environment variable per task (decision [0025](0025-model-per-task-from-environment.md)), and its reasoning effort and output token limit were constants in code (decisions [0069](0069-reasoning-effort-from-the-harness-config.md), [0070](0070-assistant-uses-minimal-reasoning-effort.md) and [0084](0084-reply-answer-and-style-reasoning-room.md)). Changing how an agent runs meant editing the config, the environment and the code.

## Decision

- `harness.config.ts` has an `agents` record, keyed by agent name: `assistant`, `reply`, `replyTriage`, `replyJudge`, `replyStyle` and `replyStyleJudge`. Each entry has a `model`, which is a key of `models`, a `prompt` file, and an optional `reasoning` effort and `maxTokens` limit.
- `prompts`, `defaultModel` and the task environment variables `ASSISTANT_MODEL`, `REPLY_MODEL`, `REPLY_TRIAGE_MODEL` and `REPLY_JUDGE_MODEL` are removed. `resolveTaskModel` and `harness.taskModel` are replaced by `harness.agent(name)`, which returns the model, its controls, the prompt text and the limit.
- The harness refuses a config in which an agent names a model that is not in `models`, or a reasoning effort that its model does not list. It reads every prompt file when it loads, so a missing file stops the process at startup.
- An agent without `reasoning` runs at the default effort of its model, and one without `maxTokens` at the model's own limit.
- The reply pipeline receives its agents from `loadReplyAgents(harness)`. The limits and efforts of the stages move from constants into the config: `replyTriage` has the limit 600, `reply` 4000 and `replyStyle` 3000.
- The model of an eval judge must differ from the models of the agents under evaluation, which `getJudgeModel` reads from the config.

## Consequences

- The model, prompt, reasoning effort and limit of an agent are changed in one place, and an eval measures the configuration that the product runs.
- The assistant runs on `deepseek-fast`, which needs `DEEPSEEK_API_KEY`. A deployment that has only the gateway key loses the assistant until the key is set.
- Triage runs on `gpt-6-luna-gateway` without a reasoning effort. On `deepseek-fast` its confidence for a clear question about an unnamed role varied between 0.35 and 0.8, and on `gpt-6-luna-gateway` it stayed between 0.78 and 0.94.
- A deployment can no longer select an agent's model with an environment variable. A different model for a run is a different config file, selected with `HARNESS_CONFIG`.
- The values of decisions 0070 and 0084 are now set in the config and no longer in code. The assistant uses `low`. The gateway ignores the reasoning level, so a gateway model needs no effort.
