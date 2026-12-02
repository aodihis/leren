import type { CompletionModel } from "@anvia/core";
import { loadHarness } from "@leren/agents";
import type { HarnessAgent } from "@leren/agents";
import { getJudgeModel as selectJudgeModel } from "@leren/evals";

/**
 * Builds the Assistant Agent as the product runs it during an eval: its model, controls and system
 * prompt come from the harness config, so an eval measures the product's model, effort and prompt.
 */
export async function getAgent(): Promise<HarnessAgent> {
  const harness = await loadHarness();

  return harness.agent("assistant");
}

/** Builds the model that grades answers. It differs from the assistant's model. */
export async function getJudgeModel(): Promise<CompletionModel> {
  return selectJudgeModel({ agents: ["assistant"] });
}
