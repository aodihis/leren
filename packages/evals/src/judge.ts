import type { CompletionModel } from "@anvia/core";
import { createModel, loadHarness } from "@leren/agents";
import type { AgentName } from "@leren/agents";

/** Options of `getJudgeModel`. */
export interface JudgeModelOptions {
  /** The agents under evaluation. The judge differs from the models of all of them. */
  readonly agents: readonly AgentName[];
}

/**
 * Returns a model that never sends `temperature`. Reasoning models reject a fixed temperature with
 * a 400 error, and the library's extraction-based metrics, such as faithfulness, set one.
 */
function withoutTemperature(model: CompletionModel): CompletionModel {
  return {
    provider: model.provider,
    modelId: model.modelId,
    contextLimits: model.contextLimits,
    capabilities: model.capabilities,
    controls: model.controls,
    traceRequest: model.traceRequest?.bind(model),
    completion: (request, options) =>
      model.completion({ ...request, temperature: undefined }, options),
  };
}

/**
 * Builds the model that grades answers, which is `evalJudgeModel` in `harness.config.ts`. It must
 * differ from the models under evaluation, because a model is lenient toward its own mistakes.
 */
export async function getJudgeModel(options: JudgeModelOptions): Promise<CompletionModel> {
  const harness = await loadHarness();
  const key = harness.config.evalJudgeModel;
  const definition = harness.config.models[key];

  if (!definition) {
    throw new Error(`The eval judge model "${key}" is not in the models list.`);
  }

  if (options.agents.some((name) => harness.config.agents[name].model === key)) {
    throw new Error(
      `The judge model "${key}" is also a model under evaluation. Set evalJudgeModel to another model.`,
    );
  }

  const apiKey = process.env[definition.apiKeyEnv];

  if (!apiKey) {
    throw new Error(`The judge model "${key}" needs ${definition.apiKeyEnv} to be set.`);
  }

  return withoutTemperature(
    createModel({
      apiKey,
      modelId: definition.modelId,
      baseUrl: definition.baseUrl,
      api: definition.api,
    }),
  );
}
