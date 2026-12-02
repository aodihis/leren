import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REASONING_EFFORT_CONTROL_ID } from "@anvia/core";
import type { CompletionModel } from "@anvia/core";
import { resolveModel } from "./config";
import type { AgentName, HarnessConfig, ReasoningEffort } from "./config";
import { createModel } from "./model";

const CONFIG_FILE = "harness.config.ts";

/**
 * A harness config that was loaded and validated, together with what is derived from it.
 *
 * Paths in the config are relative to `rootDir`, the directory that contains the config file.
 */
export interface Harness {
  readonly config: HarnessConfig;
  readonly rootDir: string;
  readonly pluginsDir: string;
  /** Builds an agent of the config: its model, the controls to call it with, and its prompt. */
  agent(name: AgentName): HarnessAgent;
}

/**
 * An agent of the harness, ready to run. `controls` holds the reasoning effort of the agent, and
 * is `undefined` for a model without reasoning efforts. `maxTokens` is `undefined` when the
 * config sets no limit.
 */
export interface HarnessAgent {
  readonly model: CompletionModel;
  readonly controls: { readonly [REASONING_EFFORT_CONTROL_ID]: ReasoningEffort } | undefined;
  readonly instructions: string;
  readonly maxTokens: number | undefined;
}

/** Where to look for the config file, and which environment holds the API keys. */
export interface LoadHarnessOptions {
  readonly configPath?: string | undefined;
  readonly startDir?: string | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}

/**
 * Finds `harness.config.ts` in `startDir` or in the nearest parent directory that has one.
 * Returns `undefined` when no directory up to the filesystem root has it.
 */
export function findHarnessConfig(startDir: string): string | undefined {
  let directory = resolve(startDir);

  for (;;) {
    const candidate = join(directory, CONFIG_FILE);

    if (existsSync(candidate)) {
      return candidate;
    }

    const parent = dirname(directory);

    if (parent === directory) {
      return undefined;
    }

    directory = parent;
  }
}

/**
 * Throws when the config contradicts itself, so a bad config fails at startup and not in the
 * middle of an agent run.
 */
export function validateHarnessConfig(config: HarnessConfig): void {
  for (const [name, model] of Object.entries(config.models)) {
    const effort = model.defaultReasoningEffort;

    if (effort !== undefined && !model.reasoningEfforts.includes(effort)) {
      throw new Error(`The default reasoning effort of "${name}" is not one of its efforts.`);
    }

    if (effort === undefined && model.reasoningEfforts.length > 0) {
      throw new Error(`"${name}" lists reasoning efforts but has no default reasoning effort.`);
    }
  }

  if (!config.models[config.evalJudgeModel]) {
    throw new Error(`The eval judge model "${config.evalJudgeModel}" is not in the models list.`);
  }

  for (const [name, agent] of Object.entries(config.agents)) {
    const model = config.models[agent.model];

    if (!model) {
      throw new Error(
        `The model "${agent.model}" of the agent "${name}" is not in the models list.`,
      );
    }

    if (agent.reasoning !== undefined && !model.reasoningEfforts.includes(agent.reasoning)) {
      throw new Error(
        `The reasoning effort "${agent.reasoning}" of the agent "${name}" is not one of the efforts of "${agent.model}".`,
      );
    }
  }
}

/**
 * Loads the harness config and returns a `Harness` for it.
 *
 * The config file is `options.configPath`, then `HARNESS_CONFIG`, then the nearest
 * `harness.config.ts` above `options.startDir`, which defaults to the working directory. The
 * process must be able to import TypeScript.
 */
export async function loadHarness(options: LoadHarnessOptions = {}): Promise<Harness> {
  const env = options.env ?? process.env;

  const path =
    options.configPath ??
    env.HARNESS_CONFIG ??
    findHarnessConfig(options.startDir ?? process.cwd());

  if (!path) {
    throw new Error(`Could not find ${CONFIG_FILE}.`);
  }

  const configPath = resolve(path);
  const module = (await import(pathToFileURL(configPath).href)) as { default?: HarnessConfig };

  if (!module.default) {
    throw new Error(`${configPath} must default-export the harness config.`);
  }

  const config = module.default;
  const rootDir = dirname(configPath);

  validateHarnessConfig(config);

  const prompts = Object.fromEntries(
    await Promise.all(
      Object.entries(config.agents).map(
        async ([name, agent]) =>
          [name, await readFile(resolve(rootDir, agent.prompt), "utf8")] as const,
      ),
    ),
  ) as Record<AgentName, string>;

  const agent = (name: AgentName): HarnessAgent => {
    const definition = config.agents[name];
    const { definition: model, apiKey } = resolveModel(config, definition.model, env);
    const efforts = model.reasoningEfforts;
    const effort = definition.reasoning ?? model.defaultReasoningEffort;

    return {
      model: createModel({
        apiKey,
        modelId: model.modelId,
        baseUrl: model.baseUrl,
        api: model.api,
        reasoningEfforts: efforts,
      }),
      controls: effort === undefined ? undefined : { [REASONING_EFFORT_CONTROL_ID]: effort },
      instructions: prompts[name],
      maxTokens: definition.maxTokens,
    };
  };

  return { config, rootDir, pluginsDir: resolve(rootDir, config.pluginsDir), agent };
}
