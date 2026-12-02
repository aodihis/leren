/** The wire protocols an OpenAI-compatible endpoint can speak. */
export type ModelApi = "responses" | "chat";

/** The reasoning effort levels a model can be asked to use, from the lowest to the highest. */
export const REASONING_EFFORTS = ["minimal", "low", "medium", "high", "max"] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/**
 * One model the harness can run an agent on. `apiKeyEnv` names the variable that holds the key, so
 * the config never contains a secret. `baseUrl` and `api` default to the provider's endpoint and
 * `"responses"`. A model with `reasoningEfforts` must name a `defaultReasoningEffort`, and a model
 * without them must not.
 */
export interface ModelDefinition {
  readonly provider: "openai";
  readonly modelId: string;
  readonly apiKeyEnv: string;
  readonly baseUrl?: string;
  readonly api?: ModelApi;
  readonly contextWindow: number;
  readonly maxOutputTokens: number;
  readonly reasoningEfforts: readonly ReasoningEffort[];
  readonly defaultReasoningEffort?: ReasoningEffort;
}

/**
 * One embedding model the harness can use. `baseUrl` is the endpoint root of an OpenAI-compatible
 * service, `apiKeyEnv` names the variable that holds its key, and `dimensions` is the length of
 * every vector the model returns.
 */
export interface EmbeddingModelDefinition {
  readonly provider: "openai";
  readonly modelId: string;
  readonly apiKeyEnv: string;
  readonly baseUrl: string;
  readonly dimensions: number;
}

/**
 * The agents of the harness: the assistant, the answering agent of the reply pipeline, and the
 * fixed stages of that pipeline.
 */
export type AgentName =
  | "assistant"
  | "reply"
  | "replyTriage"
  | "replyJudge"
  | "replyStyle"
  | "replyStyleJudge";

/**
 * One agent of the harness. `model` is a key of `models`, and `prompt` is the path of its system
 * prompt file. `reasoning` must be an effort that the model lists. `maxTokens` limits each model
 * call, reasoning included. Both default to the model's own values.
 */
export interface AgentDefinition {
  readonly model: string;
  readonly prompt: string;
  readonly reasoning?: ReasoningEffort;
  readonly maxTokens?: number;
}

/**
 * The single configuration file of the harness, `harness.config.ts` in the repository root. Paths
 * are relative to its directory. The `model` of every agent and `evalJudgeModel`, the model that
 * grades answers in evals, must be keys of `models`. `defaultEmbeddingModel` must be a key of
 * `embeddingModels`.
 */
export interface HarnessConfig {
  readonly agents: Readonly<Record<AgentName, AgentDefinition>>;
  readonly models: Readonly<Record<string, ModelDefinition>>;
  readonly evalJudgeModel: string;
  readonly embeddingModels: Readonly<Record<string, EmbeddingModelDefinition>>;
  readonly defaultEmbeddingModel: string;
  readonly pluginsDir: string;
}

/** A model chosen from the config, with the key it has there. */
export interface ResolvedModel {
  readonly key: string;
  readonly definition: ModelDefinition;
  readonly apiKey: string;
}

/**
 * Resolves a model of the config by its key, with its API key from `env`. Throws when the key is
 * not a model of the config, naming it as `label`, or when the model's API key is not set.
 */
export function resolveModel(
  config: HarnessConfig,
  key: string,
  env: NodeJS.ProcessEnv = process.env,
  label = `"${key}"`,
): ResolvedModel {
  const definition = config.models[key];

  if (!definition) {
    const available = Object.keys(config.models).join(", ");

    throw new Error(`${label} is not a model in the harness. Available: ${available}`);
  }

  const apiKey = env[definition.apiKeyEnv];

  if (!apiKey) {
    throw new Error(`${definition.apiKeyEnv} is not set, but model "${key}" needs it`);
  }

  return { key, definition, apiKey };
}

/** The environment variable that holds the key of the embedding model in `embeddingModels`. */
export const EMBEDDING_MODEL_ENV = "EMBEDDING_MODEL";

/** An embedding model chosen from the config, with the key it has there. */
export interface ResolvedEmbeddingModel {
  readonly key: string;
  readonly definition: EmbeddingModelDefinition;
  readonly apiKey: string;
}

/**
 * Finds the embedding model named by `EMBEDDING_MODEL` and reads its API key. An unset or empty
 * variable selects `defaultEmbeddingModel`. The errors are the same as those of `resolveModel`.
 */
export function resolveEmbeddingModel(
  config: HarnessConfig,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedEmbeddingModel {
  const key = env[EMBEDDING_MODEL_ENV] || config.defaultEmbeddingModel;
  const definition = config.embeddingModels[key];

  if (!definition) {
    const available = Object.keys(config.embeddingModels).join(", ");

    throw new Error(
      `${EMBEDDING_MODEL_ENV}="${key}" is not an embedding model in the harness. Available: ${available}`,
    );
  }

  const apiKey = env[definition.apiKeyEnv];

  if (!apiKey) {
    throw new Error(`${definition.apiKeyEnv} is not set, but model "${key}" needs it`);
  }

  return { key, definition, apiKey };
}

/** Returns the config unchanged, so that a config file gets full type checking. */
export function defineHarnessConfig(config: HarnessConfig): HarnessConfig {
  return config;
}
