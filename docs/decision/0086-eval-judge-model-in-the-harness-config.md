# 0086. The eval judge model is set in the harness config

- Status: Accepted
- Date: 2026-12-02
- Affects: harness.config.ts, packages/agents, packages/evals

## Context

The model that grades answers in evals was chosen in code. `getJudgeModel` took the first model of a fixed list of candidates whose API key was set and that was not under evaluation, or the model named by `EVAL_JUDGE_MODEL`. Which model graded depended on the keys of the machine, and the config did not show it. Decision [0085](0085-agents-in-the-harness-config.md) moved the settings of the agents into the config, and the judge is the one model still chosen elsewhere.

## Decision

- `harness.config.ts` has an `evalJudgeModel`, a key of `models`. The harness refuses a config in which it is not a model.
- `getJudgeModel` builds that model. The candidate list and `EVAL_JUDGE_MODEL` are removed.
- The judge must differ from the models of the agents under evaluation. When it does not, `getJudgeModel` throws an error and does not choose another model.
- The judge is `glm-5.3-gateway`. It runs on the gateway key that the agents already need, and no agent uses it.
- `gpt-5` and `gpt-5-mini` are removed from `models`, because no agent or judge uses them.

## Consequences

- The model that grades is visible in the config, and it is the same on every machine.
- Changing an agent to the judge's model makes the evals of that agent fail until `evalJudgeModel` is changed.
- A different judge for one run is a different config file, selected with `HARNESS_CONFIG`.
